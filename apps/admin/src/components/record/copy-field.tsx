"use client";

import { useTranslations } from "next-intl";
import { useId } from "react";

import { IconButton } from "#/components/ui/button";
import { useCopyToClipboard } from "#/components/ui/data-grid/cells/copy-button";
import { Copy } from "#/icons";
import { cn } from "#/lib/utils";

/** A ghost `icon-xs` copy button that confirms with the «کپی شد» toast. Always visible (not a row reveal). */
export function CopyButton({ value, label, className }: { value: string; label?: string; className?: string }) {
    const t = useTranslations("RecordPage");
    const copy = useCopyToClipboard();
    const name = label ?? t("copy");
    return (
        <IconButton
            type="button"
            size="xs"
            variant="ghost"
            tooltip={false}
            aria-label={name}
            title={name}
            className={cn("shrink-0", className)}
            onClick={(event) => {
                event.stopPropagation();
                copy(value);
            }}
        >
            <Copy aria-hidden="true" />
        </IconButton>
    );
}

export interface CopyFieldProps {
    value: string;
    label: string;
    /** `ltr` for codes, URLs and tracking numbers (rendered in `<bdi dir="ltr">`). */
    dir?: "ltr" | "rtl" | "auto";
    /** Accessible name of the copy button; defaults to «کپی {label}». */
    copyLabel?: string;
    className?: string;
}

/**
 * A read-only value people copy into another system: a callback URL, a code, a tracking number
 * (`docs/detail-pages.md` §1.6). The label, then the value on an inset well with a copy button.
 */
export function CopyField({ value, label, dir = "ltr", copyLabel, className }: CopyFieldProps) {
    const t = useTranslations("RecordPage");
    const id = useId();
    return (
        <div className={cn("flex min-w-0 flex-col gap-1.5", className)}>
            <span id={id} className="font-medium text-foreground text-ui">
                {label}
            </span>
            <div className="flex h-8 min-w-0 items-center gap-1 rounded-md bg-inset ps-2.5 pe-1">
                <bdi
                    id={`${id}-value`}
                    aria-labelledby={`${id} ${id}-value`}
                    dir={dir}
                    className="min-w-0 flex-1 truncate text-start text-ui"
                    title={value}
                >
                    {value}
                </bdi>
                <CopyButton value={value} label={copyLabel ?? t("copyNamed", { label })} />
            </div>
        </div>
    );
}
