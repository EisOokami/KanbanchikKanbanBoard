"use client";

import { useEffect, useState } from "react";
import { MonitorIcon } from "@phosphor-icons/react";
import { Button } from "@/components/ui/shadcn/button";

const BYPASS_KEY = "kanbanchik:bypassMobileBlock";

export function MobileBlock({
    onContinue,
}: Readonly<{ onContinue?: () => void }>) {
    return (
        <div className="flex min-h-screen flex-col items-center justify-center bg-background px-6 text-center lg:hidden">
            <div className="mb-6 rounded-full border border-border bg-muted p-5">
                <MonitorIcon
                    weight="duotone"
                    className="size-10 text-muted-foreground"
                    aria-hidden="true"
                />
            </div>
            <h1 className="text-2xl font-bold tracking-tight">
                Desktop required
            </h1>
            <p className="mt-3 max-w-md text-sm text-muted-foreground">
                This Kanban application is optimized for desktop screens. Please
                open it on a device with a larger display for the best
                experience.
            </p>
            {onContinue && (
                <Button
                    type="button"
                    variant="outline"
                    className="mt-6"
                    onClick={onContinue}
                >
                    Continue anyway
                </Button>
            )}
        </div>
    );
}

export function ResponsiveWorkspace({
    children,
}: Readonly<{ children: React.ReactNode }>) {
    const [bypassed, setBypassed] = useState(false);

    useEffect(() => {
        try {
            if (window.sessionStorage.getItem(BYPASS_KEY) === "1") {
                // eslint-disable-next-line react-hooks/set-state-in-effect
                setBypassed(true);
            }
        } catch {
            return;
        }
    }, []);

    const handleContinue = () => {
        setBypassed(true);

        try {
            window.sessionStorage.setItem(BYPASS_KEY, "1");
        } catch {
            return;
        }
    };

    return (
        <>
            {!bypassed && (
                <div className="lg:hidden">
                    <MobileBlock onContinue={handleContinue} />
                </div>
            )}
            <div
                className={
                    bypassed
                        ? "block overflow-x-auto bg-background"
                        : "hidden overflow-hidden bg-background lg:block"
                }
            >
                {children}
            </div>
        </>
    );
}
