"use client";

import { cn, formatDate, getInitials, isOverdue } from "@/libs/utils";
import { Tooltip, TooltipContent, TooltipTrigger } from "../shadcn/tooltip";
import { Avatar, AvatarFallback, AvatarImage } from "../shadcn/avatar";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from "../shadcn/dropdown-menu";
import { Button } from "../shadcn/button";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
    AlertDialogTrigger,
} from "../shadcn/alert-dialog";
import { Column, Task, User } from "@/types/types";
import { Progress } from "../shadcn/progress";
import { PRIORITY_CONFIG } from "@/constants/constants";
import {
    CalendarBlankIcon,
    ChatTeardropDotsIcon,
    DotsSixVerticalIcon,
    DotsThreeOutlineIcon,
    FireIcon,
    PaperclipIcon,
    TrashIcon,
    WarningIcon,
} from "@phosphor-icons/react";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";

interface TaskRowProps {
    task: Task;
    column: Column;
    isDragging?: boolean;
    showPriorityEmoji: boolean;
    userData: User;
    onDelete: (id: number) => void;
    onOpenDetails: (task: Task) => void;
}

export default function ProjectTaskRow({
    task,
    column,
    isDragging = false,
    showPriorityEmoji,
    userData,
    onDelete,
    onOpenDetails,
}: Readonly<TaskRowProps>) {
    const { attributes, listeners, setNodeRef, transform, transition } =
        useSortable({
            id: task.id,
            disabled:
                userData.role === "viewer" ||
                (userData.role === "member" &&
                    userData.id !== task.creator_id &&
                    !task.members.some((member) => member.id === userData.id)),
        });

    const style = {
        transform: CSS.Transform.toString(transform),
        transition,
    };

    const priority = PRIORITY_CONFIG[task.priority];
    const overdue = isOverdue(task.due_date ?? undefined, column.name);
    const progress = Math.round(
        ((task.subtasks_done ? task.subtasks_done : 0) * 100) /
            (task.subtasks_total ? task.subtasks_total : 1),
    );

    return (
        <tr
            ref={setNodeRef}
            style={style}
            className={cn(
                "group cursor-pointer transition-colors duration-100",
                isDragging && "opacity-30",
            )}
            onClick={() => onOpenDetails(task)}
        >
            <td className="w-24 py-3 pl-4 pr-2">
                <div className="flex items-center gap-2">
                    <button
                        {...attributes}
                        {...listeners}
                        type="button"
                        aria-label={`Reorder task ${task.title}`}
                        onClick={(e) => e.stopPropagation()}
                        className={cn(
                            "touch-none rounded opacity-0 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                            userData.role === "viewer" ||
                                (userData.role === "member" &&
                                    userData.id !== task.creator_id &&
                                    !task.members.some(
                                        (member) => member.id === userData.id,
                                    ))
                                ? ""
                                : "cursor-grab transition-opacity active:cursor-grabbing group-hover:opacity-100",
                        )}
                    >
                        <DotsSixVerticalIcon
                            weight="duotone"
                            className="size-4"
                        />
                    </button>
                    <span className="font-mono text-xs font-medium text-muted-foreground">
                        {task.id}
                    </span>
                </div>
            </td>
            <td className="min-w-[240px] py-3 pr-4">
                <button
                    type="button"
                    onClick={(e) => {
                        e.stopPropagation();
                        onOpenDetails(task);
                    }}
                    className="rounded text-left text-sm font-medium leading-snug focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                    {task.title}
                </button>
                {task.labels.length > 0 && (
                    <div className="mt-1 flex gap-1">
                        {task.labels.slice(0, 2).map((label) => (
                            <span
                                key={label.id}
                                className="rounded-md px-1.5 py-0.5 text-[10px] font-medium capitalize text-white"
                                style={{ backgroundColor: label.color }}
                            >
                                {label.name}
                            </span>
                        ))}
                        {task.labels.length > 2 && (
                            <span className="text-[10px] text-muted-foreground">
                                +{task.labels.length - 2}
                            </span>
                        )}
                    </div>
                )}
            </td>
            <td className="w-36 py-3 pr-4">
                <div className="flex flex-wrap gap-1">
                    {task.categories.map((category) => (
                        <span
                            key={category.id}
                            className="inline-flex truncate rounded-md px-2 py-1 text-xs font-medium capitalize text-white"
                            style={{ backgroundColor: category.color }}
                        >
                            {category.name}
                        </span>
                    ))}
                </div>
            </td>
            <td className="w-36 py-3 pr-4">
                <span className="inline-flex rounded-md border border-border px-2.5 py-1 text-xs font-medium">
                    {column.name}
                </span>
            </td>
            <td className="w-28 py-3 pr-4">
                <span
                    className="inline-flex rounded-md px-2.5 py-1 text-xs font-medium text-white"
                    style={{ backgroundColor: priority.color }}
                >
                    {showPriorityEmoji ? priority.emoji + " " : ""}
                    {priority.label}
                </span>
            </td>
            <td className="w-28 py-3 pr-4">
                {task.due_date && (
                    <div
                        className={cn(
                            "flex items-center gap-1 text-xs font-medium",
                            overdue ? "text-rose-500" : "text-gray-500",
                        )}
                    >
                        {overdue ? (
                            <FireIcon weight="duotone" className="size-3" />
                        ) : (
                            <CalendarBlankIcon
                                weight="duotone"
                                className="size-3"
                            />
                        )}
                        {formatDate(task.due_date)}
                    </div>
                )}
            </td>
            <td className="w-24 py-3 pr-4">
                {task.subtasks_total && task.subtasks_total > 0 ? (
                    <div className="flex items-center gap-2">
                        <Progress
                            value={progress}
                            aria-label={`Subtask progress: ${progress}%`}
                            className="h-1 w-12 [&>*]:bg-bright-blue"
                        />
                        <span className="text-[10px] text-gray-400">
                            {task.subtasks_done ? task.subtasks_done : 0}/
                            {task.subtasks_total ? task.subtasks_total : 0}
                        </span>
                    </div>
                ) : null}
            </td>
            <td className="w-28 py-3 pr-4">
                <div className="flex -space-x-1.5">
                    {task.members.slice(0, 3).map((member) => (
                        <Tooltip key={member.id}>
                            <TooltipTrigger asChild>
                                <Avatar className="size-6">
                                    <AvatarImage
                                        src={member.avatar_url}
                                        alt={member.name}
                                    />
                                    <AvatarFallback
                                        className="text-[9px] font-medium text-white"
                                        style={{
                                            backgroundColor: member.color,
                                        }}
                                    >
                                        {getInitials(
                                            member.name,
                                            member.surname,
                                        )}
                                    </AvatarFallback>
                                </Avatar>
                            </TooltipTrigger>
                            <TooltipContent>
                                {member.name} {member.surname}
                            </TooltipContent>
                        </Tooltip>
                    ))}
                    {task.members.length > 3 && (
                        <div className="z-10 flex size-6 items-center justify-center rounded-full bg-gray-200 text-[9px] font-bold text-gray-500 ring-2 ring-white">
                            +{task.members.length - 3}
                        </div>
                    )}
                </div>
            </td>
            <td className="w-24 py-3 pr-4">
                <div className="flex items-center gap-2.5 text-gray-400">
                    {task.comments.length > 0 && (
                        <span className="flex items-center gap-0.5 text-[10px]">
                            <ChatTeardropDotsIcon
                                weight="duotone"
                                className="size-3"
                            />{" "}
                            {task.comments.length}
                        </span>
                    )}
                    {task.attachments.length > 0 && (
                        <span className="flex items-center gap-0.5 text-[10px]">
                            <PaperclipIcon
                                weight="duotone"
                                className="size-3"
                            />{" "}
                            {task.attachments.length}
                        </span>
                    )}
                </div>
            </td>
            {userData.role === "viewer" ||
            (userData.role === "member" &&
                userData.id !== task.creator_id &&
                !task.members.some(
                    (member) => member.id === userData.id,
                )) ? null : (
                <td
                    className="w-10 py-3 pr-3"
                    onClick={(e) => e.stopPropagation()}
                >
                    <AlertDialog>
                        <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    aria-label={`Task actions for ${task.title}`}
                                    className="size-6 text-control-text opacity-0 transition-opacity hover:bg-control-active hover:!opacity-100 focus-visible:opacity-100 group-hover:opacity-50 [&_svg]:size-3.5"
                                >
                                    <DotsThreeOutlineIcon
                                        weight="duotone"
                                        aria-hidden="true"
                                    />
                                </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent
                                align="end"
                                className="w-44 border-border bg-control"
                            >
                                <AlertDialogTrigger asChild>
                                    <DropdownMenuItem
                                        className="cursor-pointer gap-2 text-xs text-red-500 hover:!bg-control-active focus:text-red-500 dark:text-red-400 dark:focus:text-red-400"
                                        onSelect={(e) => e.preventDefault()}
                                    >
                                        <TrashIcon
                                            weight="duotone"
                                            className="size-3.5"
                                        />{" "}
                                        Delete Task
                                    </DropdownMenuItem>
                                </AlertDialogTrigger>
                            </DropdownMenuContent>
                        </DropdownMenu>
                        <AlertDialogContent className="border-border">
                            <AlertDialogHeader>
                                <AlertDialogTitle className="flex items-center gap-2">
                                    <WarningIcon
                                        weight="duotone"
                                        className="size-5 text-red-500"
                                    />
                                    Delete task?
                                </AlertDialogTitle>
                                <AlertDialogDescription>
                                    &quot;{task.title}&quot; will be permanently
                                    deleted. This cannot be undone.
                                </AlertDialogDescription>
                            </AlertDialogHeader>
                            <AlertDialogFooter>
                                <AlertDialogCancel>Cancel</AlertDialogCancel>
                                <AlertDialogAction
                                    onClick={() => onDelete(task.id)}
                                    className="bg-red-600 font-semibold text-white hover:bg-red-700 dark:bg-red-700 dark:hover:bg-red-600"
                                >
                                    Delete
                                </AlertDialogAction>
                            </AlertDialogFooter>
                        </AlertDialogContent>
                    </AlertDialog>
                </td>
            )}
        </tr>
    );
}
