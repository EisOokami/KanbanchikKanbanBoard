import crypto from "crypto";
import dotenv from "dotenv";
import type { Response } from "express";
import { pool } from "../db/pool.js";
import type {
    IGetUserRequest,
    Project,
    ProjectInvite,
    ProjectMember,
    User,
} from "../types/types.js";
import type { ResultSetHeader, RowDataPacket } from "mysql2";
import {
    memberInviteSchema,
    tokenSchema,
    validateIdSchema,
} from "../validation/validation.js";
import { ZodError } from "zod";
import { transporter } from "../utils/email.js";
import { emailTemplate } from "../utils/emailTemplate.js";
import {
    checkInviteQuota,
    escapeHtml,
    invitationFooter,
} from "../utils/invitations.js";
import {
    encryptEmail,
    normalizeEmail,
    timingSafeEqualHash,
} from "../services/emailCrypto.service.js";

dotenv.config({ quiet: true });

const frontendUrl = process.env.FRONTEND_URL;
const inviteTime = 7 * 24 * 60 * 60 * 1000;

export const generateInvite = async (
    req: IGetUserRequest,
    res: Response,
): Promise<void> => {
    try {
        validateIdSchema.parse(req.params);

        const { id } = req.params;
        const userId = req.user.id;

        if (!userId) {
            res.status(401).json({
                status: "error",
                message: "Unauthorized",
            });

            return;
        }

        if (!id) {
            res.status(400).json({
                status: "error",
                message: "Invalid project ID",
            });

            return;
        }

        const projectId = +id;

        const [members] = await pool.execute<(ProjectMember & RowDataPacket)[]>(
            `
                SELECT *
                FROM project_members
                WHERE project_id = ?
                AND user_id = ?
                AND role IN ("owner", "admin")
            `,
            [projectId, userId],
        );

        if (!members[0]) {
            req.log.warn(
                {
                    audit: true,
                    event: "security.authorization_failed",
                    operation: "generateInvite",
                },
                "Authorization denied",
            );

            res.status(403).json({
                status: "error",
                message: "Forbidden",
            });

            return;
        }

        const token = crypto.randomBytes(32).toString("hex");
        const expiresAt = new Date(Date.now() + inviteTime);

        const [rows] = await pool.execute<ResultSetHeader>(
            `
                INSERT INTO project_invites
                    (project_id, token, created_by, expires_at)
                VALUES (?, ?, ?, ?)
            `,
            [projectId, token, userId, expiresAt],
        );

        if (rows.affectedRows === 0) {
            res.status(400).json({
                status: "error",
                message: "Failed to generate invite",
            });

            return;
        }

        req.log.info(
            {
                event: "invite.created",
                audit: true,
                userId,
                projectId,
                inviteId: rows.insertId,
            },
            "Operation completed",
        );

        res.status(201).json({
            status: "success",
            message: "The invitation has been created",
            data: { inviteUrl: `${frontendUrl}/invite/${token}` },
        });
    } catch (error) {
        req.log.error(
            {
                err: error,
                event: "invite.generate_invite_failed",
                operation: "generateInvite",
            },
            "Operation failed",
        );

        res.status(500).json({ status: "error", message: "Database error" });
    }
};

export const acceptInvite = async (
    req: IGetUserRequest,
    res: Response,
): Promise<void> => {
    try {
        const validateData = tokenSchema.parse(req.body);

        const userId = req.user.id;

        if (!userId) {
            res.status(401).json({
                status: "error",
                message: "Unauthorized",
            });

            return;
        }

        const { token } = validateData;

        if (!token) {
            res.status(400).json({
                status: "error",
                message: "Token is required",
            });

            return;
        }

        const [invites] = await pool.execute<ProjectInvite[]>(
            `
                SELECT *
                FROM project_invites
                WHERE token = ?
            `,
            [token],
        );

        const invite = invites[0];

        if (!invite) {
            req.log.warn(
                {
                    audit: true,
                    event: "invite.rejected",
                    userId,
                    reason: "not_found",
                },
                "Invitation rejected",
            );

            res.status(404).json({
                status: "error",
                message: "Invite not found",
            });

            return;
        }

        if (invite.used) {
            req.log.warn(
                {
                    audit: true,
                    event: "invite.rejected",
                    userId,
                    reason: "already_used",
                },
                "Invitation rejected",
            );

            res.status(400).json({
                status: "error",
                message: "Invite already used",
            });

            return;
        }

        if (new Date(invite.expires_at) < new Date()) {
            req.log.warn(
                {
                    audit: true,
                    event: "invite.rejected",
                    userId,
                    reason: "expired",
                },
                "Invitation rejected",
            );

            res.status(400).json({
                status: "error",
                message: "Invite expired",
            });

            return;
        }

        if (invite.email_lookup_hash) {
            const [users] = await pool.execute<
                (Pick<User, "email_lookup_hash"> & RowDataPacket)[]
            >("SELECT email_lookup_hash FROM users WHERE id = ?", [userId]);

            const user = users[0];

            if (
                !user ||
                !timingSafeEqualHash(
                    user.email_lookup_hash,
                    invite.email_lookup_hash,
                )
            ) {
                req.log.warn(
                    {
                        audit: true,
                        event: "invite.rejected",
                        userId,
                        reason: "email_mismatch",
                    },
                    "Invitation rejected",
                );

                res.status(403).json({
                    status: "error",
                    message:
                        "This invitation was sent to a different email address",
                });

                return;
            }
        }

        const [existing] = await pool.execute<ProjectMember[]>(
            `
                SELECT *
                FROM project_members
                WHERE project_id = ?
                AND user_id = ?
            `,
            [invite.project_id, userId],
        );

        if (existing[0]) {
            res.status(409).json({
                status: "error",
                message: "Already a member",
            });

            return;
        }

        const connection = await pool.getConnection();
        let alreadyUsed = false;

        try {
            await connection.beginTransaction();

            const [usedResult] = await connection.execute<ResultSetHeader>(
                `
                    UPDATE project_invites
                    SET used = 1,
                        expires_at = LEAST(expires_at, NOW())
                    WHERE id = ? AND used = 0
                `,
                [invite.id],
            );

            if (usedResult.affectedRows === 0) {
                alreadyUsed = true;

                await connection.rollback();
            }

            if (usedResult.affectedRows !== 0) {
                await connection.execute(
                    `
                        INSERT INTO project_members
                            (project_id, user_id, role)
                        VALUES (?, ?, 'member')
                    `,
                    [invite.project_id, userId],
                );

                await connection.commit();
            }
        } catch (err) {
            await connection.rollback();
            throw err;
        } finally {
            connection.release();
        }

        if (alreadyUsed) {
            req.log.warn(
                {
                    audit: true,
                    event: "invite.rejected",
                    userId,
                    reason: "already_used",
                },
                "Invitation rejected",
            );

            res.status(400).json({
                status: "error",
                message: "Invite already used",
            });

            return;
        }

        req.log.info(
            {
                event: "invite.accepted",
                audit: true,
                userId,
                projectId: invite.project_id,
                inviteId: invite.id,
            },
            "Operation completed",
        );

        res.status(200).json({
            status: "success",
            message: "Successfully joined the project",
            data: { projectId: invite.project_id },
        });
    } catch (error) {
        req.log.error(
            {
                err: error,
                event: "invite.accept_invite_failed",
                operation: "acceptInvite",
            },
            "Operation failed",
        );

        res.status(500).json({ status: "error", message: "Database error" });
    }
};

export const memberInvite = async (
    req: IGetUserRequest,
    res: Response,
): Promise<void> => {
    try {
        const userId = req.user.id;

        if (!userId) {
            res.status(401).json({
                status: "error",
                message: "Unauthorized",
            });

            return;
        }

        const validatedData = memberInviteSchema.parse(req.body);

        const [projects] = await pool.execute<
            (Pick<Project, "id" | "name"> & RowDataPacket)[]
        >(`SELECT id, name FROM projects WHERE id = ?`, [
            validatedData.projectId,
        ]);

        if (!projects.length) {
            res.status(404).json({
                status: "error",
                message: "Project not found",
            });

            return;
        }

        const project = projects[0];

        if (!project) {
            res.status(404).json({
                status: "error",
                message: "Project not found",
            });

            return;
        }

        const [members] = await pool.execute<
            (Pick<ProjectMember, "role"> & RowDataPacket)[]
        >(
            `
                SELECT role
                FROM project_members
                WHERE project_id = ?
                AND user_id = ?
                AND role IN ("owner", "admin")
            `,
            [project.id, userId],
        );

        if (!members[0]) {
            req.log.warn(
                {
                    audit: true,
                    event: "security.authorization_failed",
                    operation: "memberInvite",
                },
                "Authorization denied",
            );

            res.status(403).json({
                status: "error",
                message: "Forbidden",
            });

            return;
        }

        if (
            !(await checkInviteQuota(
                res,
                userId,
                validatedData.members?.length ?? 0,
            ))
        ) {
            return;
        }

        if (validatedData.members && validatedData.members.length) {
            await Promise.all(
                validatedData.members.map(async (rawEmail) => {
                    const email = normalizeEmail(rawEmail);
                    const encryptedInviteEmail = encryptEmail(email, {
                        table: "project_invites",
                        column: "email",
                    });
                    const token = crypto.randomBytes(32).toString("hex");
                    const expiresAt = new Date(
                        Date.now() + 7 * 24 * 60 * 60 * 1000,
                    );

                    await pool.execute<ResultSetHeader>(
                        `
                            INSERT INTO project_invites
                                (project_id, token, email_ciphertext, email_nonce, email_auth_tag, email_key_version, email_lookup_hash, created_by, expires_at)
                            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                        `,
                        [
                            project.id,
                            token,
                            encryptedInviteEmail.ciphertext,
                            encryptedInviteEmail.nonce,
                            encryptedInviteEmail.authTag,
                            encryptedInviteEmail.keyVersion,
                            encryptedInviteEmail.lookupHash,
                            userId,
                            expiresAt,
                        ],
                    );

                    const inviteUrl = `${process.env.FRONTEND_URL}/invite/${token}`;
                    const [username] = email.split("@");

                    const mailOptions = {
                        from: process.env.EMAIL_USER,
                        to: email,
                        subject: `Invitation to join ${project.name}`,
                        html: emailTemplate({
                            logo: "cid:app-logo",
                            title: "Project Invitation",
                            heading: "You've been invited",
                            description: `
                                Hello <strong>${escapeHtml(username ?? "")}</strong>,
                                <br><br>
                                You've been invited to collaborate on
                                <strong>${escapeHtml(project.name)}</strong>.
                            `,
                            children: `
                                <div
                                    style="
                                        margin-top:28px;
                                        padding:20px;
                                        background:#fafafa;
                                        border:1px solid #e5e5e5;
                                        border-radius:10px;
                                    "
                                >
                                    <div
                                        style="
                                            font-size:13px;
                                            color:#71717a;
                                            margin-bottom:6px;
                                        "
                                    >
                                        Project
                                    </div>
                                    <div
                                        style="
                                            font-size:17px;
                                            font-weight:600;
                                            color:#0a0a0a;
                                        "
                                    >
                                        ${project.name}
                                    </div>
                                </div>
                            `,
                            buttonText: "Open Project",
                            buttonUrl: inviteUrl,
                            footer: await invitationFooter(
                                userId,
                                project.name,
                            ),
                        }),
                        attachments: [
                            {
                                filename: "logo.png",
                                path: "./assets/generallogo.png",
                                cid: "app-logo",
                            },
                        ],
                    };

                    transporter.sendMail(mailOptions, (error) => {
                        if (error) {
                            req.log.error(
                                {
                                    err: error,
                                    event: "email.delivery_failed",
                                    operation: "memberInvite",
                                },
                                "Operation failed",
                            );

                            if (!res.headersSent) {
                                res.status(500).send({
                                    status: "error",
                                    message: "Error sending email",
                                });
                            }
                        } else {
                            req.log.debug(
                                {
                                    event: "email.sent",
                                    operation: "memberInvite",
                                },
                                "Email accepted by transport",
                            );
                        }
                    });
                }),
            );
        }

        req.log.info(
            {
                event: "invite.created",
                audit: true,
                userId,
                projectId: project.id,
                count: validatedData.members?.length ?? 0,
            },
            "Operation completed",
        );

        res.status(200).json({
            status: "success",
            message: "Invitations have been sent",
        });
    } catch (error) {
        if (error instanceof ZodError) {
            const errorMessages = error.issues.map((issue: any) => ({
                field: issue.path[0],
                message: issue.message,
            }));

            res.status(400).json({
                status: "error",
                message: "Invalid data",
                details: errorMessages,
            });

            return;
        }

        req.log.error(
            {
                err: error,
                event: "invite.member_invite_failed",
                operation: "memberInvite",
            },
            "Operation failed",
        );

        res.status(500).json({ status: "error", message: "Database error" });
    }
};
