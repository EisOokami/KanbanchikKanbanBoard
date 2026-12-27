"use client";

import { PencilSimpleIcon } from "@phosphor-icons/react";
import { Textarea } from "../../shadcn/textarea";
import { useState } from "react";
import { ZodErrors } from "../../zodErrors/ZodErrors";
import { BaseAction } from "@/types/actions";

interface TitleSectionProps {
    formState: BaseAction | undefined;
    isPending: boolean;
    title: string;
    hasPermission: boolean;
    onTitleChange: (title: string) => void;
}

export default function TitleSection({
    formState,
    isPending,
    title,
    hasPermission,
    onTitleChange,
}: Readonly<TitleSectionProps>) {
    const [editingTitle, setEditingTitle] = useState<boolean>(false);

    return (
        <div>
            {editingTitle ? (
                <Textarea
                    name="title"
                    autoFocus
                    value={title}
                    defaultValue={
                        formState?.formData?.get("title")?.toString() ??
                        undefined
                    }
                    onChange={(e) => onTitleChange(e.target.value)}
                    onBlur={() => setEditingTitle(false)}
                    onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey) {
                            e.preventDefault();
                            setEditingTitle(false);
                        }
                    }}
                    rows={2}
                    className="max-w-[550px] resize-none rounded-none border-0 border-b bg-transparent px-0 !text-xl font-bold leading-tight transition-colors focus-visible:border-bright-blue focus-visible:ring-0"
                    disabled={isPending}
                />
            ) : (
                <>
                    <h1 className="-mx-2 max-w-[550px] text-xl font-bold leading-tight">
                        {hasPermission ? (
                            <button
                                type="button"
                                disabled={isPending}
                                onClick={() => setEditingTitle(true)}
                                className="group flex w-full cursor-text items-center gap-2 rounded-md px-2 py-1 text-left transition-colors hover:bg-background-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            >
                                <span className="max-w-[95%] flex-1 break-words">
                                    {title.trim() || (
                                        <span className="text-gray-300 dark:text-gray-700">
                                            Untitled task
                                        </span>
                                    )}
                                </span>
                                <PencilSimpleIcon
                                    weight="duotone"
                                    size={16}
                                    aria-hidden="true"
                                    className="text-gray-500 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
                                />
                            </button>
                        ) : (
                            <span className="flex items-center gap-2 px-2 py-1">
                                <span className="max-w-[95%] flex-1 break-words">
                                    {title.trim() || (
                                        <span className="text-gray-300 dark:text-gray-700">
                                            Untitled task
                                        </span>
                                    )}
                                </span>
                            </span>
                        )}
                    </h1>
                    <input type="hidden" name="title" value={title} />
                </>
            )}
            <ZodErrors error={formState?.zodErrors?.title} />
        </div>
    );
}
