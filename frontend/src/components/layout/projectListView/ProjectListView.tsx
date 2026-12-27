"use client";

import { useState, useCallback, Dispatch, SetStateAction } from "react";
import { Column, SortDirection, SortField, Task, User } from "@/types/types";
import ProjectTaskRow from "@/components/ui/projectTaskRow/ProjectTaskRow";
import {
    CalendarBlankIcon,
    CaretDownIcon,
    CaretRightIcon,
    ChartLineIcon,
    FlagIcon,
    HashIcon,
    PulseIcon,
    SealIcon,
    TagIcon,
    TextTIcon,
    UsersIcon,
} from "@phosphor-icons/react";
import ListTh from "@/components/ui/listTh/ListTh";
import {
    SortableContext,
    verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import DroppableTbody from "@/components/ui/droppableTbody/DroppableTbody";
import { getSortedTasks } from "@/libs/project";

interface ProjectListViewProps {
    columns: Column[];
    activeTask: Task | null;
    showPriorityEmoji: boolean;
    userData: User;
    setColumns: Dispatch<SetStateAction<Column[]>>;
    onOpenDetails: (task: Task) => void;
}

export default function ProjectListView({
    columns,
    activeTask,
    showPriorityEmoji,
    userData,
    setColumns,
    onOpenDetails,
}: Readonly<ProjectListViewProps>) {
    const [sortField, setSortField] = useState<SortField>("priority");
    const [sortDir, setSortDir] = useState<SortDirection>("asc");
    const [selectedTaskId, setSelectedTaskId] = useState<number | null>(null);
    const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(
        new Set(),
    );

    const handleDeleteTask = useCallback(
        (taskId: number) => {
            setColumns((prevState) =>
                prevState.map((column) => ({
                    ...column,
                    tasks: column.tasks.filter((task) => task.id !== taskId),
                })),
            );

            if (selectedTaskId === taskId) {
                setSelectedTaskId(null);
            }
        },
        [selectedTaskId, setColumns],
    );

    const toggleSort = (field: SortField) => {
        if (sortField !== field) {
            setSortField(field);
            setSortDir("asc");

            return;
        }

        setSortDir((prevState) => (prevState === "asc" ? "desc" : "asc"));
    };

    return (
        <>
            <div className="flex h-full flex-col">
                <div className="flex-1 space-y-5 overflow-auto px-8">
                    {columns.map((column) => {
                        if (column.tasks.length === 0) {
                            return null;
                        }

                        const collapsed = collapsedGroups.has(column.name);
                        const sortedTasks = getSortedTasks(
                            column.tasks,
                            sortField,
                            sortDir,
                        );

                        return (
                            <div key={column.id}>
                                <button
                                    type="button"
                                    aria-expanded={!collapsed}
                                    className="mt-3 w-full cursor-pointer rounded-md bg-column text-left transition-colors hover:bg-column-is-over focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                    onClick={() =>
                                        setCollapsedGroups((prevState) => {
                                            const next = new Set(prevState);

                                            if (next.has(column.name)) {
                                                next.delete(column.name);
                                            } else {
                                                next.add(column.name);
                                            }

                                            return next;
                                        })
                                    }
                                >
                                    <div className="px-4 py-2">
                                        <div className="flex items-center gap-2.5">
                                            <span
                                                className="text-muted-foreground transition-transform"
                                                aria-hidden="true"
                                            >
                                                {collapsed ? (
                                                    <CaretRightIcon
                                                        weight="duotone"
                                                        className="size-3.5"
                                                    />
                                                ) : (
                                                    <CaretDownIcon
                                                        weight="duotone"
                                                        className="size-3.5"
                                                    />
                                                )}
                                            </span>
                                            <span className="text-xs font-semibold text-muted-foreground">
                                                {column.name}
                                            </span>
                                            <span className="flex h-5 min-w-[20px] items-center justify-center rounded-md bg-column-is-over px-1.5 text-[11px] text-muted-foreground">
                                                {column.tasks.length}
                                            </span>
                                        </div>
                                    </div>
                                </button>
                                {!collapsed && (
                                    <table className="w-full min-w-[960px]">
                                        <thead className="shadow-[inset_0_-1px_0_0_rgba(0,0,0,0.1)] dark:shadow-[inset_0_-1px_0_0_hsl(0_0%_14.9%)]">
                                            <tr>
                                                <th className="flex w-24 items-center gap-1 py-2.5 pl-4 pr-4 text-left text-sm font-normal tracking-wider text-muted-foreground">
                                                    <HashIcon
                                                        weight="duotone"
                                                        className="size-4"
                                                    />
                                                    ID
                                                </th>
                                                <ListTh
                                                    label="Title"
                                                    field="title"
                                                    className="min-w-[240px]"
                                                    sortField={sortField}
                                                    sortDir={sortDir}
                                                    onSort={toggleSort}
                                                    Icon={TextTIcon}
                                                />
                                                <ListTh
                                                    label="Category"
                                                    field="category"
                                                    className="w-36"
                                                    sortField={sortField}
                                                    sortDir={sortDir}
                                                    onSort={toggleSort}
                                                    Icon={TagIcon}
                                                />
                                                <ListTh
                                                    label="Status"
                                                    field="status"
                                                    className="w-36"
                                                    sortField={sortField}
                                                    sortDir={sortDir}
                                                    onSort={toggleSort}
                                                    Icon={SealIcon}
                                                />
                                                <ListTh
                                                    label="Priority"
                                                    field="priority"
                                                    className="w-28"
                                                    sortField={sortField}
                                                    sortDir={sortDir}
                                                    onSort={toggleSort}
                                                    Icon={FlagIcon}
                                                />
                                                <ListTh
                                                    label="Due"
                                                    field="dueDate"
                                                    className="w-28"
                                                    sortField={sortField}
                                                    sortDir={sortDir}
                                                    onSort={toggleSort}
                                                    Icon={CalendarBlankIcon}
                                                />
                                                <ListTh
                                                    label="Progress"
                                                    field="progress"
                                                    className="w-24"
                                                    sortField={sortField}
                                                    sortDir={sortDir}
                                                    onSort={toggleSort}
                                                    Icon={ChartLineIcon}
                                                />
                                                <ListTh
                                                    label="Members"
                                                    field="members"
                                                    className="w-28"
                                                    sortField={sortField}
                                                    sortDir={sortDir}
                                                    onSort={toggleSort}
                                                    Icon={UsersIcon}
                                                />
                                                <th className="flex w-24 items-center gap-1 py-2.5 pr-4 text-left text-sm font-medium tracking-wider text-muted-foreground">
                                                    <PulseIcon
                                                        weight="duotone"
                                                        className="size-4"
                                                    />
                                                    Activity
                                                </th>
                                            </tr>
                                        </thead>
                                        <SortableContext
                                            items={sortedTasks.map(
                                                (task) => task.id,
                                            )}
                                            strategy={
                                                verticalListSortingStrategy
                                            }
                                        >
                                            <DroppableTbody
                                                columnId={column.id}
                                            >
                                                {sortedTasks.map((task) => (
                                                    <ProjectTaskRow
                                                        key={task.id}
                                                        task={task}
                                                        column={column}
                                                        showPriorityEmoji={
                                                            showPriorityEmoji
                                                        }
                                                        userData={userData}
                                                        onDelete={
                                                            handleDeleteTask
                                                        }
                                                        onOpenDetails={
                                                            onOpenDetails
                                                        }
                                                        isDragging={
                                                            activeTask?.id ===
                                                            task.id
                                                        }
                                                    />
                                                ))}
                                            </DroppableTbody>
                                        </SortableContext>
                                    </table>
                                )}
                            </div>
                        );
                    })}
                </div>
                <div className="sticky bottom-0 flex shrink-0 items-center justify-between border-t border-border bg-background px-8 py-2">
                    <div className="flex items-center gap-1">
                        {columns.map((column) => {
                            if (column.tasks.length === 0) {
                                return null;
                            }

                            return (
                                <span
                                    key={column.id}
                                    className="flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs text-gray-500"
                                >
                                    {column.name}
                                    <span className="font-semibold text-foreground">
                                        {column.tasks.length}
                                    </span>
                                </span>
                            );
                        })}
                    </div>
                </div>
            </div>
        </>
    );
}
