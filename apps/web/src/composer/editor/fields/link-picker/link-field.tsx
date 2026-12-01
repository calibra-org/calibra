"use client";

import { Popover as BasePopover } from "@base-ui/react/popover";
import { coerceLink, type LinkTarget, type LinkValue } from "@calibra/links";
import { AlertTriangle, ChevronsUpDown, ExternalLink, Link2, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { lazy, type ReactNode, Suspense, useMemo, useRef, useState } from "react";

import { useMediaQuery } from "../../panels/use-media-query";
import { cn, FOCUS_RING, fieldClasses, Sheet, Skeleton } from "../../ui";

import { describeLink, KindIcon, readablePath } from "./describe";
import { rememberTargets, useLinkTarget } from "./use-link-data";

/**
 * The Composer's link field: one control that shows the chosen target as a rich chip (kind icon or
 * thumbnail, name, a small path preview) with "open in a new tab" and "remove", and opens the
 * picker to choose or change it — anchored below the field on desktop, a bottom sheet on phones.
 * The picker's code loads the first time it opens. The value is a structured link
 * (`@calibra/links`); a legacy string link is read into one and saved structured on the next pick.
 */
const LinkPickerPanel = lazy(() => import("./picker-panel"));

/** A popover needs this much room; a narrower editor opens the picker as a sheet. */
const POPOVER_QUERY = "(min-width: 48rem)";

export interface LinkFieldProps {
    id: string;
    value: unknown;
    onChange: (link: LinkValue | null) => void;
    disabled?: boolean;
    describedBy?: string;
    invalid?: boolean;
    /** Open the picker on mount (a link row just added, still pointing nowhere). */
    autoOpen?: boolean;
}

/** What a link points at, for a chip or a list row: the target (resolved or described), and its state. */
export interface LinkSummary {
    link: LinkValue | null;
    target: LinkTarget | null;
    missing: boolean;
    loading: boolean;
}

export function useLinkSummary(value: unknown): LinkSummary {
    const t = useTranslations("composer.links");
    const coerced = useMemo(() => coerceLink(value), [value]);
    const link = coerced.ok ? coerced.link : null;
    const resolved = useLinkTarget(link);
    const target: LinkTarget | null = useMemo(() => {
        if (!link) return null;
        if (resolved && resolved !== "missing") return resolved;
        return describeLink(link, t);
    }, [link, resolved, t]);
    const missing = resolved === "missing";
    return { link, target, missing, loading: link !== null && target === null && !missing };
}

function PanelFallback() {
    return (
        <div className="flex h-[min(32rem,70dvh)] w-[min(26rem,calc(100vw-2rem))] flex-col gap-2 p-3" aria-hidden="true">
            <Skeleton className="h-10 rounded-control" />
            <Skeleton className="h-7 w-3/4 rounded-pill" />
            {Array.from({ length: 5 }, (_, index) => (
                <Skeleton key={index} className="h-11 rounded-control" />
            ))}
        </div>
    );
}

export function LinkField({
    id,
    value,
    onChange,
    disabled = false,
    describedBy,
    invalid = false,
    autoOpen = false,
}: LinkFieldProps) {
    const t = useTranslations("composer.links");
    const wide = useMediaQuery(POPOVER_QUERY);
    const [open, setOpen] = useState(autoOpen && !disabled);
    const anchor = useRef<HTMLDivElement>(null);
    const { link, target, missing, loading } = useLinkSummary(value);

    const pick = (next: LinkValue, picked: LinkTarget | null) => {
        if (picked) rememberTargets([picked]);
        onChange(next);
        setOpen(false);
    };

    const panel = (
        <Suspense fallback={<PanelFallback />}>
            <LinkPickerPanel value={link} onPick={pick} onClose={() => setOpen(false)} fill={!wide} />
        </Suspense>
    );

    const trigger = (
        <button
            id={id}
            type="button"
            disabled={disabled}
            aria-haspopup="dialog"
            aria-expanded={open}
            aria-describedby={describedBy}
            data-invalid={invalid || missing || undefined}
            onClick={() => setOpen(true)}
            className={cn(
                "flex min-w-0 flex-1 items-center gap-2.5 rounded-control px-2 text-start outline-none",
                link ? "min-h-14 py-1.5" : "h-11",
                FOCUS_RING,
            )}
            data-testid="link-field-trigger"
        >
            {link ? <ChipBody link={link} target={target} loading={loading} missing={missing} /> : <EmptyBody />}
        </button>
    );

    const href = target?.path ?? null;
    return (
        <>
            <div
                ref={anchor}
                className={cn(
                    fieldClasses({ invalid: invalid || missing, className: "flex items-center gap-1 px-0 pe-1" }),
                    disabled && "bg-muted opacity-70",
                )}
                data-testid="link-field"
            >
                {wide ? (
                    <BasePopover.Root open={open} onOpenChange={(next) => setOpen(next)}>
                        <BasePopover.Trigger render={trigger} />
                        <BasePopover.Portal>
                            <BasePopover.Positioner
                                anchor={anchor}
                                side="bottom"
                                align="start"
                                sideOffset={6}
                                collisionPadding={12}
                                className="z-toast"
                            >
                                <BasePopover.Popup className="overflow-hidden rounded-tile border border-divider bg-surface text-foreground shadow-popover outline-none motion-popover">
                                    <BasePopover.Title className="sr-only">{t("dialogTitle")}</BasePopover.Title>
                                    {panel}
                                </BasePopover.Popup>
                            </BasePopover.Positioner>
                        </BasePopover.Portal>
                    </BasePopover.Root>
                ) : (
                    trigger
                )}
                {link && href ? (
                    <a
                        href={href}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={t("open")}
                        title={t("open")}
                        className={cn(
                            "grid size-8 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-muted",
                            FOCUS_RING,
                        )}
                        data-testid="link-field-open"
                    >
                        <ExternalLink aria-hidden="true" className="size-4" />
                    </a>
                ) : null}
                {link ? (
                    <button
                        type="button"
                        disabled={disabled}
                        aria-label={t("clear")}
                        title={t("clear")}
                        onClick={() => onChange(null)}
                        className={cn(
                            "grid size-8 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-muted",
                            FOCUS_RING,
                        )}
                        data-testid="link-field-clear"
                    >
                        <X aria-hidden="true" className="size-4" />
                    </button>
                ) : null}
            </div>
            {wide ? null : (
                <Sheet
                    open={open}
                    onOpenChange={setOpen}
                    title={t("dialogTitle")}
                    side="bottom"
                    detent="full"
                    bodyClassName="p-0"
                >
                    <div className="flex h-[70dvh] min-h-0 flex-col">{open ? panel : null}</div>
                </Sheet>
            )}
        </>
    );
}

function EmptyBody() {
    const t = useTranslations("composer.links");
    return (
        <>
            <Link2 aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1 truncate text-muted-foreground">{t("empty")}</span>
            <ChevronsUpDown aria-hidden="true" className="size-4 shrink-0 opacity-60" />
        </>
    );
}

function ChipBody({
    link,
    target,
    loading,
    missing,
}: {
    link: LinkValue;
    target: LinkTarget | null;
    loading: boolean;
    missing: boolean;
}) {
    const t = useTranslations("composer.links");
    const art: ReactNode = target?.thumbnail ? (
        <span className="relative size-10 shrink-0 overflow-hidden rounded-control border border-divider bg-muted">
            {/* oxlint-disable-next-line nextjs/no-img-element -- editor-only thumbnail of the shop's own media URL; next/image remote patterns are per shop */}
            <img src={target.thumbnail} alt="" decoding="async" className="absolute inset-0 size-full object-cover" />
        </span>
    ) : (
        <span
            className={cn(
                "grid size-10 shrink-0 place-items-center rounded-control",
                missing ? "bg-danger-soft text-danger-ink" : "bg-accent-soft text-accent-ink",
            )}
        >
            {missing ? <AlertTriangle aria-hidden="true" className="size-4" /> : <KindIcon kind={link.kind} className="size-4" />}
        </span>
    );
    const path = readablePath(target?.path ?? null);
    return (
        <>
            {art}
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                {loading ? (
                    <>
                        <Skeleton shape="line" className="w-1/2" />
                        <Skeleton shape="line" className="h-2 w-1/3" />
                    </>
                ) : (
                    <>
                        <span className="truncate text-body-sm font-bold text-foreground">
                            {missing ? t("missing") : <bdi>{target?.label}</bdi>}
                        </span>
                        <span className="flex min-w-0 items-center gap-1.5 text-caption text-muted-foreground">
                            <span className="shrink-0">{t(`kinds.${link.kind}`)}</span>
                            {path ? (
                                <>
                                    <span aria-hidden="true">·</span>
                                    <span className="truncate" dir="ltr">
                                        {path}
                                    </span>
                                </>
                            ) : null}
                            {target && !target.published ? (
                                <span className="shrink-0 rounded-pill bg-warning-soft px-1.5 text-warning-ink">
                                    {t("unpublished")}
                                </span>
                            ) : null}
                        </span>
                    </>
                )}
            </span>
        </>
    );
}
