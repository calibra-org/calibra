"use client";

import { useTranslations } from "next-intl";
import dynamic from "next/dynamic";
import { type ComponentProps, type ReactElement, useState } from "react";

import { Button, IconButton } from "#/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "#/components/ui/popover";
import { Spinner } from "#/components/ui/spinner";
import { ChevronDown, X } from "#/icons";
import { cn } from "#/lib/utils";

import { IconGlyph } from "./icon-glyph";
import type { IconPickerProps } from "./icon-picker";
import { ICON_PICKER_BOX_CLASS } from "./icon-picker-box";

/**
 * `IconPicker`, loaded on demand: the catalogue (categories, tags, search) is its own chunk, fetched
 * the first time a picker renders, never part of a page. Same props as `IconPicker`; a box of the
 * picker's size with a spinner holds the slot meanwhile.
 */
export const LazyIconPicker = dynamic(() => import("./icon-picker").then((m) => m.IconPicker), {
    ssr: false,
    loading: () => (
        <div className={cn(ICON_PICKER_BOX_CLASS, "grid place-items-center")}>
            <Spinner size="sm" />
        </div>
    ),
});

/** What a custom trigger gets: the props to spread on its button, and the field's state. */
export type IconFieldTriggerProps = ComponentProps<"button">;
export interface IconFieldTriggerState {
    value: string | null;
    open: boolean;
}

export interface IconFieldProps extends Omit<IconPickerProps, "autoFocus" | "className"> {
    disabled?: boolean;
    /** The default trigger's size (panel-kit button sizes). Default `sm`. */
    size?: "xs" | "sm" | "md";
    /** The default trigger's text with no pick. Defaults to «انتخاب آیکون». */
    placeholder?: string;
    /** Replace the default trigger (spread `props` on a button, it opens the picker). */
    renderTrigger?: (props: IconFieldTriggerProps, state: IconFieldTriggerState) => ReactElement;
    /** Popover alignment against the trigger. Default `start`. */
    align?: "start" | "center" | "end";
    "aria-labelledby"?: string;
    "aria-describedby"?: string;
    id?: string;
}

/**
 * An icon form field: a trigger (the picked glyph and its name, or the placeholder) opening
 * `IconPicker` in a popover, plus a clear (×) button when `allowClear` and something is picked.
 * Controlled (`value` / `onChange`); picking closes the popover. Every picker option
 * (`suggestions`, `categories`, `recentKey`, `labels`, `allowClear`) passes through. Hosts with
 * their own layout (the category inspector) pass `renderTrigger`.
 */
export function IconField({
    value,
    onChange,
    disabled = false,
    size = "sm",
    placeholder,
    renderTrigger,
    align = "start",
    allowClear = true,
    id,
    "aria-labelledby": labelledBy,
    "aria-describedby": describedBy,
    ...pickerProps
}: IconFieldProps) {
    const t = useTranslations("IconPicker");
    const [open, setOpen] = useState(false);

    return (
        <div className="inline-flex items-center gap-1">
            <Popover open={open} onOpenChange={setOpen}>
                <PopoverTrigger
                    disabled={disabled}
                    render={(props) => {
                        const triggerProps = {
                            ...(props as IconFieldTriggerProps),
                            id,
                            type: "button" as const,
                            "aria-labelledby": labelledBy,
                            "aria-describedby": describedBy,
                        };
                        if (renderTrigger) return renderTrigger(triggerProps, { value, open });
                        return (
                            <Button {...triggerProps} variant="outline" size={size} className="max-w-64 justify-start">
                                {value !== null ? <IconGlyph name={value} /> : null}
                                <span className={cn("min-w-0 truncate", value === null && "text-muted-foreground")}>
                                    {value !== null ? <bdi dir="ltr">{value}</bdi> : (placeholder ?? t("choose"))}
                                </span>
                                <ChevronDown aria-hidden="true" className="ms-auto text-muted-foreground" />
                            </Button>
                        );
                    }}
                />
                <PopoverContent align={align} className="overflow-hidden p-0">
                    <LazyIconPicker
                        value={value}
                        allowClear={allowClear}
                        onChange={(icon) => {
                            onChange(icon);
                            setOpen(false);
                        }}
                        {...pickerProps}
                    />
                </PopoverContent>
            </Popover>
            {allowClear && value !== null && !renderTrigger ? (
                <IconButton
                    type="button"
                    variant="ghost"
                    size={size === "md" ? "sm" : "xs"}
                    aria-label={t("clear")}
                    // oxlint-disable-next-line raayti/disabled-says-why -- part of a field that is disabled as a whole; its form says why
                    disabled={disabled}
                    onClick={() => onChange(null)}
                >
                    <X aria-hidden="true" />
                </IconButton>
            ) : null}
        </div>
    );
}
