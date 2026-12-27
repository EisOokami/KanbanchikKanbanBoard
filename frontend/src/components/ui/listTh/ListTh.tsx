"use client";

import { SortDirection, SortField } from "@/types/types";
import { Icon } from "@phosphor-icons/react";
import SortIcon from "../sortIcon/SortIcon";
import { cn } from "@/libs/utils";

export default function ListTh({
    label,
    field,
    className = "",
    sortField,
    sortDir,
    onSort,
    Icon,
}: Readonly<{
    label: string;
    field: SortField;
    className?: string;
    sortField: SortField;
    sortDir: SortDirection;
    onSort: (f: SortField) => void;
    Icon?: Icon;
}>) {
    const ariaSort =
        sortField !== field
            ? "none"
            : sortDir === "asc"
              ? "ascending"
              : "descending";

    return (
        <th
            aria-sort={ariaSort}
            className={cn(
                "select-none whitespace-nowrap py-2.5 pr-4 text-left text-sm font-normal tracking-wider",
                className,
            )}
        >
            <button
                type="button"
                onClick={() => onSort(field)}
                className="flex cursor-pointer items-center gap-1 rounded text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
                {Icon && (
                    <Icon
                        weight="duotone"
                        className="size-4"
                        aria-hidden="true"
                    />
                )}
                {label}
                <SortIcon
                    field={field}
                    sortField={sortField}
                    sortDir={sortDir}
                />
            </button>
        </th>
    );
}
