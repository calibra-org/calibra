"use client";

import { useTranslations } from "next-intl";
import { useCallback } from "react";

import { IconButton } from "#/components/ui/button";
import { toast } from "#/components/ui/toast";
import { Copy } from "#/icons";
import { cn } from "#/lib/utils";

/** The row-action reveal: hidden until the row is hovered or holds focus; always shown on touch. */
export const ROW_REVEAL_CLASS =
    "opacity-0 group-hover/row:opacity-100 group-focus-within/row:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100";

/** Write `value` to the clipboard; `false` when the browser refuses (insecure context, denied permission). */
export async function copyText(value: string): Promise<boolean> {
    try {
        if (navigator.clipboard === undefined) return false;
        await navigator.clipboard.writeText(value);
        return true;
    } catch {
        return false;
    }
}

/**
 * Copy a value and confirm it: the «کپی شد» toast, or the failure toast when the browser refuses.
 * Shared by the cell copy buttons and row-menu "Copy code" items so both confirm the same way.
 */
export function useCopyToClipboard(successTitle?: string): (value: string) => void {
    const t = useTranslations("DataGrid.cells");
    return useCallback(
        (value: string) => {
            void copyText(value).then((ok) => {
                toast.add({
                    title: ok ? (successTitle ?? t("copied")) : t("copyFailed"),
                    timeout: ok ? 2000 : 4000,
                    data: { tone: ok ? "success" : "error" },
                });
            });
        },
        [t, successTitle],
    );
}

export interface DataGridCopyButtonProps {
    /** The raw value written to the clipboard (Latin, unformatted). */
    value: string;
    /** Names what it copies («کپی کد»); the button's `aria-label` and native `title`. */
    label: string;
    className?: string;
}

/**
 * The ghost `icon-xs` copy button cells put after an identifier or a code. Hidden until the row is
 * hovered or focused, confirms with the «کپی شد» toast, and stops the click so it never opens the row.
 */
export function DataGridCopyButton({ value, label, className }: DataGridCopyButtonProps) {
    const copy = useCopyToClipboard();
    return (
        <IconButton
            type="button"
            size="xs"
            tooltip={false}
            aria-label={label}
            title={label}
            className={cn("shrink-0", ROW_REVEAL_CLASS, className)}
            onClick={(event) => {
                event.stopPropagation();
                event.preventDefault();
                copy(value);
            }}
        >
            <Copy aria-hidden="true" />
        </IconButton>
    );
}
