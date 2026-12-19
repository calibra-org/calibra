"use client";

import { PAGE_SLUG_MAX, pageSlugProblem } from "@raayti/links";
import { useTranslations } from "next-intl";
import { type Ref, useEffect, useId, useState } from "react";

import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { Spinner } from "#/components/ui/spinner";
import { AlertTriangle, Check } from "#/icons";
import { slugState, type SlugState, typingSlug } from "#/lib/pages/page-helpers";
import { useSlugCheck } from "#/lib/queries/pages";
import { textDirection } from "#/lib/text-direction";
import { cn } from "#/lib/utils";

/** How long the slug must stay still before the server is asked about it. */
const CHECK_DEBOUNCE_MS = 350;

function useDebounced<T>(value: T, delay: number): T {
    const [settled, setSettled] = useState(value);
    useEffect(() => {
        const timer = setTimeout(() => setSettled(value), delay);
        return () => clearTimeout(timer);
    }, [value, delay]);
    return settled;
}

/**
 * The slug the field holds once typing stops: trailing separators trimmed, which is exactly what
 * `normalizePageSlug` would store.
 */
export function settledSlug(value: string): string {
    return value.replace(/-+$/, "");
}

/** The server's slug verdict, as the record's slug-check query returns it. */
export interface SlugCheckAnswer {
    slug: string;
    available: boolean;
    reason: "invalid" | "reserved" | "taken" | "history" | null;
}

/** A record kind's slug-check query: `(slug, recordId, enabled)` → the verdict once it lands. */
export type SlugCheckHook = (slug: string, recordId: number | undefined, enabled: boolean) => { data?: SlugCheckAnswer };

/**
 * The address field of a page (default) or a blog post: Latin or Persian, normalized as it is typed
 * (the same rules the API runs, from `@raayti/links`), with a live preview of the address and a
 * debounced slug check. The verdict is reported up through `onStateChange` so the form can hold
 * Save while the slug is taken. A post passes its own `prefix`, `useCheck`, `problemOf` and
 * message `namespace`.
 */
export function SlugField({
    value,
    onChange,
    onStateChange,
    pageId,
    current,
    serverError,
    disabled,
    onManualEdit,
    prefix = "/pages/",
    useCheck = useSlugCheck,
    problemOf = pageSlugProblem,
    namespace = "Pages.slug",
    variant = "default",
    inputRef,
}: {
    value: string;
    onChange: (next: string) => void;
    onStateChange?: (state: SlugState) => void;
    /** The page being edited: its own current and old slugs count as free. */
    pageId?: number;
    /** The saved slug (settings): leaving it unchanged needs no check. */
    current?: string;
    /** A 422 the last save got on `slug`, already localized by the API. */
    serverError?: string;
    disabled?: boolean;
    /** The operator typed in the field (the create form stops deriving the slug from the title). */
    onManualEdit?: () => void;
    /** The fixed path before the slug, shown in the field and the preview. */
    prefix?: string;
    /** Must be a stable hook (a module-level function): it is called on every render. */
    useCheck?: SlugCheckHook;
    problemOf?: (slug: string) => "invalid" | "reserved" | null;
    /** The message namespace holding `label`, `preview`, `empty` and `state.*`. */
    namespace?: "Pages.slug" | "Posts.slug";
    /**
     * `compact`: inside a popover that already names the field and shows the address (the post
     * editor's address row): no visible label (screen readers keep it) and no preview line.
     */
    variant?: "default" | "compact";
    inputRef?: Ref<HTMLInputElement>;
}) {
    const t = useTranslations(namespace);
    const id = useId();
    const slug = settledSlug(value);
    const debounced = useDebounced(slug, CHECK_DEBOUNCE_MS);
    const needsCheck = debounced.length > 0 && debounced !== current && problemOf(debounced) === null;
    const check = useCheck(debounced, pageId, needsCheck);
    const state = slugState(slug, debounced === slug ? check.data : undefined, current, problemOf);

    const kind = state.kind;
    useEffect(() => {
        onStateChange?.({ kind } as SlugState);
    }, [kind, onStateChange]);

    const message = serverError ?? slugMessage(state, t);
    const bad = serverError !== undefined || isProblem(state);
    const path = `${prefix}${slug || "…"}`;

    return (
        <div className="grid content-start gap-2">
            <Label htmlFor={id} className={variant === "compact" ? "sr-only" : undefined}>
                {t("label")}
            </Label>
            <div
                dir="ltr"
                className="flex items-stretch overflow-hidden rounded-md border border-input bg-field focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring"
            >
                <span
                    dir="ltr"
                    className="flex shrink-0 items-center border-input border-e bg-inset px-2.5 text-muted-foreground text-meta"
                >
                    {prefix}
                </span>
                <Input
                    ref={inputRef}
                    id={id}
                    dir={textDirection(value)}
                    value={value}
                    disabled={disabled}
                    maxLength={PAGE_SLUG_MAX + 1}
                    autoComplete="off"
                    spellCheck={false}
                    aria-invalid={bad || undefined}
                    aria-describedby={`${id}-hint`}
                    className={cn(
                        "rounded-none border-0 shadow-none focus-visible:ring-0",
                        /** A right-to-left slug still starts against the prefix: its end edge is the left. */
                        textDirection(value) === "rtl" && "text-end",
                    )}
                    onChange={(event) => {
                        onManualEdit?.();
                        onChange(typingSlug(event.target.value));
                    }}
                    onBlur={() => {
                        if (value !== slug) onChange(slug);
                    }}
                    data-testid="page-slug-input"
                />
            </div>
            <div id={`${id}-hint`} className="flex flex-col gap-1 text-meta empty:hidden">
                {variant === "compact" ? null : (
                    <span className="text-muted-foreground" data-testid="slug-preview">
                        {t("preview")}{" "}
                        <bdi dir="ltr" className="text-foreground">
                            {path}
                        </bdi>
                    </span>
                )}
                {message !== null ? (
                    <span
                        role={bad ? "alert" : "status"}
                        className={cn("inline-flex items-center gap-1", bad ? "text-danger" : "text-muted-foreground")}
                        data-testid="page-slug-state"
                        data-state={serverError !== undefined ? "server" : state.kind}
                    >
                        {state.kind === "checking" && serverError === undefined ? <Spinner className="size-3" /> : null}
                        {state.kind === "available" && serverError === undefined ? (
                            <Check className="size-3 text-success" aria-hidden="true" />
                        ) : null}
                        {bad ? <AlertTriangle className="size-3" aria-hidden="true" /> : null}
                        {message}
                    </span>
                ) : null}
            </div>
        </div>
    );
}

function isProblem(state: SlugState): boolean {
    return state.kind === "invalid" || state.kind === "reserved" || state.kind === "taken" || state.kind === "history";
}

function slugMessage(state: SlugState, t: (key: string) => string): string | null {
    switch (state.kind) {
        case "unchanged":
            return null;
        case "empty":
            return t("empty");
        default:
            return t(`state.${state.kind}`);
    }
}
