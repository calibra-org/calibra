"use client";

import { useLazyModule } from "@raayti/panel-kit/lazy-module";
import { useTranslations } from "next-intl";

import { Calendar, ChevronDown } from "#/icons";
import { cn } from "#/lib/utils";

import type { MediaDateSelection } from "./library-model";
import type { MediaDateMenuProps } from "./media-date-menu";

/** The trigger's look, shared by the placeholder and the loaded menu so nothing shifts when it arrives. */
export function dateTriggerClass(active: boolean, className?: string): string {
    return cn(
        "inline-flex h-7 min-w-0 items-center gap-2 rounded-md border border-input bg-field px-2.5 text-start text-ui outline-none transition-colors",
        "hover:border-border-strong focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid",
        active && "bg-selected",
        className,
    );
}

export function DateTriggerFace({ label }: { label: string }) {
    return (
        <>
            <Calendar className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate">{label}</span>
            <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
        </>
    );
}

const loadMenu = () => import("./media-date-menu").then((module) => module.MediaDateMenu);

interface MediaDateFilterProps {
    value: MediaDateSelection | null;
    onChange: (next: MediaDateSelection | null) => void;
    className?: string;
}

/**
 * «تاریخ بارگذاری»: the library's date menu. The menu and its calendar code (Jalali periods, the
 * shared date picker) load on first render instead of shipping with the page; until then the same
 * trigger renders inert, at the same size.
 */
export function MediaDateFilter(props: MediaDateFilterProps) {
    const t = useTranslations("Media.library.date");
    const Menu = useLazyModule<React.ComponentType<MediaDateMenuProps>>(loadMenu);
    if (Menu !== undefined) return <Menu {...props} />;
    return (
        <button
            type="button"
            disabled
            className={dateTriggerClass(props.value !== null, props.className)}
            aria-label={t("label")}
        >
            <DateTriggerFace label={props.value?.label ?? t("all")} />
        </button>
    );
}
