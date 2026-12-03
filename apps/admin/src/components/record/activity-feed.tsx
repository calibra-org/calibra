"use client";

import { OverlayTarget } from "@raayti/panel-kit/motion";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useEffect, useId, useMemo, useRef, useState } from "react";

import { EmptyState } from "#/components/empty-state";
import { ConfirmDialog } from "#/components/ui/alert-dialog";
import { Button, IconButton } from "#/components/ui/button";
import { Kbd } from "#/components/ui/kbd";
import { SegmentedControl, SegmentedControlItem } from "#/components/ui/segmented-control";
import { Skeleton } from "#/components/ui/skeleton";
import { Textarea } from "#/components/ui/textarea";
import { toast } from "#/components/ui/toast";
import { Trash2 } from "#/icons";
import { type ActivityItem, groupActivityByDay } from "#/lib/activity/activity";
import { formatDateTime, formatTime } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { cn } from "#/lib/utils";

export type { ActivityActor, ActivityItem } from "#/lib/activity/activity";

export interface ActivitySegment {
    value: string;
    label: string;
}

export interface ActivityComposerProps {
    /** «یادداشت داخلی | پیام به مشتری»: where the note goes. Leave out for a single kind. */
    segments?: ActivitySegment[];
    /** The textarea's label (visually hidden); «یادداشت» by default. */
    label?: string;
    placeholder?: string;
    /** Commit the note. Rejecting keeps the text and toasts «ثبت یادداشت انجام نشد». */
    onSubmit: (text: string, segment: string | undefined) => Promise<unknown>;
    /** A single key («n») that focuses the composer from anywhere outside a field. */
    focusKey?: string;
}

export interface ActivityFilter {
    value: string;
    label: string;
    match: (item: ActivityItem) => boolean;
}

export interface ActivityFeedProps {
    items: ActivityItem[];
    isLoading?: boolean;
    composer?: ActivityComposerProps;
    /** «همه | یادداشت‌ها | رویدادها»; the first one is selected at start. */
    filters?: ActivityFilter[];
    /** How many rows show before «نمایش همه (N)». */
    initialCount?: number;
    /** Delete a `deletable` row (after the confirm). */
    onDelete?: (item: ActivityItem) => Promise<unknown>;
    /** The empty sentence; «هنوز فعالیتی ثبت نشده» by default. */
    emptyText?: string;
}

const TONE_DOT: Record<NonNullable<ActivityItem["tone"]>, string> = {
    neutral: "bg-control",
    info: "bg-info-dot",
    success: "bg-success-dot",
    warning: "bg-warning-dot",
    danger: "bg-danger-dot",
};

/** Typing in a field (or a contenteditable) must never trigger a single-letter shortcut. */
function isTypingTarget(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    return target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
}

/** The note composer at the top of the feed: a textarea, the optional segments and a secondary «ثبت» (⌘Enter). */
export function ActivityComposer({ segments, label, placeholder, onSubmit, focusKey }: ActivityComposerProps) {
    const t = useTranslations("RecordPage.activity");
    const id = useId();
    const ref = useRef<HTMLTextAreaElement>(null);
    const [text, setText] = useState("");
    const [segment, setSegment] = useState<string | undefined>(segments?.[0]?.value);
    const [busy, setBusy] = useState(false);

    useEffect(() => {
        if (focusKey === undefined) return;
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key.toLowerCase() !== focusKey || event.metaKey || event.ctrlKey || event.altKey) return;
            if (isTypingTarget(event.target) || document.querySelector("[role=dialog],[role=alertdialog]") !== null) return;
            event.preventDefault();
            ref.current?.focus();
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [focusKey]);

    const submit = async () => {
        const value = text.trim();
        if (value === "" || busy) return;
        setBusy(true);
        try {
            await onSubmit(value, segment);
            setText("");
        } catch {
            toast.add({ title: t("submitFailed"), timeout: 5000, data: { tone: "error" } });
        } finally {
            setBusy(false);
        }
    };

    return (
        <div className="flex flex-col gap-2">
            <label htmlFor={id} className="sr-only">
                {label ?? t("composerLabel")}
            </label>
            <Textarea
                ref={ref}
                id={id}
                value={text}
                rows={2}
                placeholder={placeholder ?? t("composerPlaceholder")}
                onChange={(event) => setText(event.target.value)}
                onKeyDown={(event) => {
                    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
                        event.preventDefault();
                        void submit();
                    }
                }}
                className="min-h-16 resize-y"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
                {segments !== undefined && segments.length > 1 ? (
                    <SegmentedControl
                        aria-label={t("segmentLabel")}
                        value={segment ?? segments[0]?.value ?? ""}
                        onValueChange={setSegment}
                    >
                        {segments.map((option) => (
                            <SegmentedControlItem key={option.value} value={option.value}>
                                {option.label}
                            </SegmentedControlItem>
                        ))}
                    </SegmentedControl>
                ) : (
                    <span />
                )}
                <div className="flex items-center gap-2">
                    <Kbd keys="Mod+Enter" size="sm" className="hidden sm:inline-flex" />
                    <Button type="button" size="sm" onClick={() => void submit()} isLoading={busy} disabled={text.trim() === ""}>
                        {t("submit")}
                    </Button>
                </div>
            </div>
        </div>
    );
}

function ActorLine({ item }: { item: ActivityItem }) {
    const t = useTranslations("RecordPage.activity.actor");
    if (item.actor.kind === "system") return <>{t("system")}</>;
    if (item.actor.kind === "customer")
        return <>{item.actor.name ? t("customerNamed", { name: item.actor.name }) : t("customer")}</>;
    return <>{item.actor.name ? t("user", { name: item.actor.name }) : t("userUnknown")}</>;
}

/**
 * A record's history as one feed (`docs/detail-pages.md` §1.9), always the last card of the main
 * column: the composer on top, then rows newest first under day headers («امروز», «دیروز», «۹ آذر»),
 * each with its actor and an `HH:mm` time (the full date in a `title`). The 10 newest show first,
 * then «نمایش همه (N)». Deletable notes get a row action with a confirm.
 *
 * It renders the card body only: wrap it in `<RecordCard title={…}>`.
 */
export function ActivityFeed({
    items,
    isLoading = false,
    composer,
    filters,
    initialCount = 10,
    onDelete,
    emptyText,
}: ActivityFeedProps) {
    const t = useTranslations("RecordPage.activity");
    const tShared = useTranslations("EmptyState");
    const locale = useLocale() as Locale;
    const [filter, setFilter] = useState(filters?.[0]?.value);
    const [expanded, setExpanded] = useState(false);
    const [deleting, setDeleting] = useState<ActivityItem | null>(null);

    const active = filters?.find((option) => option.value === filter);
    const visible = useMemo(() => (active === undefined ? items : items.filter(active.match)), [items, active]);
    const days = useMemo(() => groupActivityByDay(visible, locale), [visible, locale]);
    const shown = expanded ? Number.POSITIVE_INFINITY : initialCount;

    const limitedDays = limitDays(days, shown);

    return (
        <div data-slot="activity-feed" className="flex flex-col gap-4">
            {composer !== undefined && <ActivityComposer {...composer} />}
            {filters !== undefined && filters.length > 1 && (
                <SegmentedControl
                    aria-label={t("filterLabel")}
                    value={filter ?? filters[0]?.value ?? ""}
                    onValueChange={setFilter}
                >
                    {filters.map((option) => (
                        <SegmentedControlItem key={option.value} value={option.value}>
                            {option.label}
                        </SegmentedControlItem>
                    ))}
                </SegmentedControl>
            )}
            {isLoading ? (
                <div className="flex flex-col gap-3" aria-busy="true">
                    {["a", "b", "c"].map((k) => (
                        <div key={k} className="flex items-start gap-3">
                            <Skeleton className="mt-1.5 size-2 rounded-full" />
                            <div className="flex flex-1 flex-col gap-1.5">
                                <Skeleton className="h-3.5 w-2/3" />
                                <Skeleton className="h-3 w-1/3" />
                            </div>
                        </div>
                    ))}
                </div>
            ) : visible.length === 0 ? (
                items.length > 0 && filters !== undefined && filter !== filters[0]?.value ? (
                    <EmptyState
                        intent="no-results"
                        illustration="activity"
                        title={t("emptyFiltered")}
                        action={{ label: tShared("showAll"), onClick: () => setFilter(filters[0]?.value) }}
                    />
                ) : (
                    <EmptyState illustration="activity" title={emptyText ?? t("empty")} />
                )
            ) : (
                <ol className="flex flex-col gap-4">
                    {limitedDays.map((day) => (
                        <li key={day.key} className="flex flex-col gap-1">
                            <h3 className="font-medium text-meta text-muted-foreground">{day.label}</h3>
                            <ol className="relative flex flex-col">
                                {day.items.map((item) => (
                                    <ActivityRow
                                        key={item.id}
                                        item={item}
                                        locale={locale}
                                        onDelete={onDelete === undefined ? undefined : () => setDeleting(item)}
                                    />
                                ))}
                            </ol>
                        </li>
                    ))}
                </ol>
            )}
            {!expanded && visible.length > initialCount && (
                <Button type="button" variant="ghost" size="sm" className="self-start" onClick={() => setExpanded(true)}>
                    {t("showAll", { count: visible.length })}
                </Button>
            )}
            <OverlayTarget target={deleting} identity={(row) => String(row.id)}>
                {(row, { open }) => (
                    <ConfirmDialog
                        open={open}
                        onOpenChange={(next) => {
                            if (!next) setDeleting(null);
                        }}
                        title={t("deleteConfirm")}
                        confirmLabel={t("delete")}
                        cancelLabel={t("cancel")}
                        tone="danger"
                        onConfirm={async () => {
                            await onDelete?.(row);
                            setDeleting(null);
                        }}
                    />
                )}
            </OverlayTarget>
        </div>
    );
}

/** The first `count` rows across the day groups, dropping days left empty. */
function limitDays<T extends { items: unknown[] }>(days: T[], count: number): T[] {
    const out: T[] = [];
    let left = count;
    for (const day of days) {
        if (left <= 0) break;
        const items = day.items.slice(0, left);
        left -= items.length;
        out.push({ ...day, items });
    }
    return out;
}

function ActivityRow({ item, locale, onDelete }: { item: ActivityItem; locale: Locale; onDelete?: () => void }) {
    const t = useTranslations("RecordPage.activity");
    const title: ReactNode =
        item.href !== undefined ? (
            <Link href={item.href as never} className="hover:underline">
                {item.title}
            </Link>
        ) : (
            item.title
        );
    return (
        <li className="group/activity relative flex items-start gap-3 py-1.5">
            <span aria-hidden="true" className={cn("mt-[7px] size-2 shrink-0 rounded-full", TONE_DOT[item.tone ?? "neutral"])} />
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <div data-slot="activity-title" className="text-foreground text-ui">
                    {title}
                </div>
                {item.body !== undefined && item.body !== null && (
                    <div className="whitespace-pre-wrap break-words text-muted-foreground text-ui">{item.body}</div>
                )}
                <p className="text-meta text-muted-foreground">
                    <ActorLine item={item} />
                    <span aria-hidden="true"> · </span>
                    <time dateTime={item.at} title={formatDateTime(item.at, locale)} className="tabular-nums">
                        {formatTime(item.at, locale)}
                    </time>
                </p>
            </div>
            {item.deletable === true && onDelete !== undefined && (
                <IconButton
                    type="button"
                    size="xs"
                    variant="ghost"
                    aria-label={t("deleteNote")}
                    className="opacity-0 group-hover/activity:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100"
                    onClick={onDelete}
                >
                    <Trash2 aria-hidden="true" />
                </IconButton>
            )}
        </li>
    );
}
