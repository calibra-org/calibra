"use client";

import type { Editor } from "@tiptap/react";
import { useLocale, useTranslations } from "next-intl";
import { type KeyboardEvent, useId, useState } from "react";

import { Popover, PopoverContent, PopoverTrigger } from "#/components/ui/popover";
import { Table } from "#/icons";
import { formatNumber } from "#/lib/format";
import { cn } from "#/lib/utils";

import { ToolButton } from "./tool-button";

const MAX_COLS = 8;
const MAX_ROWS = 8;

/** The size the grid opens on: a header row plus two rows, three columns. */
const START = { rows: 3, cols: 3 };

/**
 * Insert-table button: a popover grid that previews the size under the pointer (or the arrow keys)
 * and inserts that table, with a header row, on click / Enter. The grid follows the text direction,
 * so in Persian the first column is on the right and ← adds columns.
 */
export function TablePicker({
    editor,
    dir,
    disabled = false,
    disabledReason,
}: {
    editor: Editor | null;
    dir: "ltr" | "rtl";
    disabled?: boolean;
    /** Why the control is off, when the person can change that. */
    disabledReason?: string;
}) {
    const t = useTranslations("RichTextEditor");
    const locale = useLocale() as "fa" | "en";
    const sizeId = useId();
    const [open, setOpen] = useState(false);
    const [size, setSize] = useState(START);

    const insert = (rows: number, cols: number) => {
        editor?.chain().focus().insertTable({ rows, cols, withHeaderRow: true }).run();
        setOpen(false);
    };

    const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
        const forward = dir === "rtl" ? "ArrowLeft" : "ArrowRight";
        const back = dir === "rtl" ? "ArrowRight" : "ArrowLeft";
        const step: Record<string, { rows: number; cols: number }> = {
            [forward]: { rows: 0, cols: 1 },
            [back]: { rows: 0, cols: -1 },
            ArrowDown: { rows: 1, cols: 0 },
            ArrowUp: { rows: -1, cols: 0 },
        };
        if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            insert(size.rows, size.cols);
            return;
        }
        const delta = step[event.key];
        if (delta === undefined) return;
        event.preventDefault();
        setSize((current) => ({
            rows: Math.min(MAX_ROWS, Math.max(1, current.rows + delta.rows)),
            cols: Math.min(MAX_COLS, Math.max(1, current.cols + delta.cols)),
        }));
    };

    const label = t("tableSize", { rows: formatNumber(size.rows, locale), cols: formatNumber(size.cols, locale) });

    return (
        <Popover
            open={open}
            onOpenChange={(next) => {
                if (next) setSize(START);
                setOpen(next);
            }}
        >
            <PopoverTrigger
                disabled={editor === null || disabled}
                render={(props) => (
                    <ToolButton {...props} label={t("table")} disabledReason={disabledReason}>
                        <Table aria-hidden="true" />
                    </ToolButton>
                )}
            />
            <PopoverContent className="w-auto p-3">
                <div
                    role="grid"
                    tabIndex={0}
                    aria-label={t("tablePickerLabel")}
                    aria-describedby={sizeId}
                    onKeyDown={onKeyDown}
                    className="grid gap-1 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    style={{ gridTemplateColumns: `repeat(${MAX_COLS}, 1.25rem)` }}
                    dir={dir}
                >
                    {Array.from({ length: MAX_ROWS * MAX_COLS }, (_, index) => {
                        const row = Math.floor(index / MAX_COLS) + 1;
                        const col = (index % MAX_COLS) + 1;
                        const inside = row <= size.rows && col <= size.cols;
                        return (
                            <button
                                key={index}
                                type="button"
                                tabIndex={-1}
                                aria-label={t("tableSize", { rows: formatNumber(row, locale), cols: formatNumber(col, locale) })}
                                onPointerEnter={() => setSize({ rows: row, cols: col })}
                                onClick={() => insert(row, col)}
                                className={cn(
                                    "size-5 rounded-[3px] border transition-colors duration-75 motion-reduce:transition-none",
                                    inside ? "border-selected-edge bg-selected" : "border-border bg-card",
                                    row === 1 && inside && "bg-selected-hover",
                                )}
                            />
                        );
                    })}
                </div>
                <p id={sizeId} aria-live="polite" className="mt-2 text-center text-meta text-muted-foreground">
                    {label}
                </p>
            </PopoverContent>
        </Popover>
    );
}
