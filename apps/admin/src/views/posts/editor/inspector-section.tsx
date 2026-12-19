"use client";

import { Collapsible } from "@base-ui/react/collapsible";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale } from "next-intl";
import { type FocusEvent, type ReactNode, useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from "react";

import { REVEAL_EVENT } from "#/components/record/record-form";
import { HelperTooltip } from "#/components/ui/helper-tooltip";
import { Popover, PopoverContent, PopoverTrigger } from "#/components/ui/popover";
import { ChevronDown } from "#/icons";
import { formatNumber } from "#/lib/format";
import { cn } from "#/lib/utils";

/**
 * The post editor's sidebar frame: no box of its own (no border, no rounding, no card fill). The
 * sidebar is the editor frame's inspector pane, parted from the document by the frame's one
 * vertical hairline, and its groups ({@link InspectorGroup}) span it edge to edge, divided by
 * hairlines, every one on the same 20px inset.
 */
export const INSPECTOR_PANEL = "text-foreground";

/** Where the inspector remembers which collapsible groups the operator left open (a view preference, so global). */
export const INSPECTOR_GROUPS_STORAGE_KEY = "raayti:post-inspector:groups";

function readStoredGroups(): Record<string, boolean> {
    try {
        const raw = window.localStorage.getItem(INSPECTOR_GROUPS_STORAGE_KEY);
        const parsed: unknown = raw === null ? null : JSON.parse(raw);
        if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return {};
        return Object.fromEntries(
            Object.entries(parsed as Record<string, unknown>).filter(
                (entry): entry is [string, boolean] => typeof entry[1] === "boolean",
            ),
        );
    } catch {
        return {};
    }
}

/** Every mounted group re-reads its remembered state when one of them writes. */
const groupListeners = new Set<() => void>();

function writeStoredGroup(id: string, open: boolean): void {
    try {
        window.localStorage.setItem(INSPECTOR_GROUPS_STORAGE_KEY, JSON.stringify({ ...readStoredGroups(), [id]: open }));
    } catch {
        /** Storage blocked: the group still opens and closes, it just forgets. */
    }
    for (const listener of groupListeners) listener();
}

function subscribeGroups(listener: () => void): () => void {
    groupListeners.add(listener);
    window.addEventListener("storage", listener);
    return () => {
        groupListeners.delete(listener);
        window.removeEventListener("storage", listener);
    };
}

/**
 * A collapsible group's open state: `defaultOpen` on the server and the first paint, then what the
 * operator last chose for `id` (an external store, so the server and the client agree). A reveal
 * (a failed save, a readiness item) opens it without changing what is remembered.
 */
export function usePersistedOpen(id: string, defaultOpen: boolean): [boolean, (next: boolean, remember?: boolean) => void] {
    const stored = useSyncExternalStore(
        subscribeGroups,
        () => readStoredGroups()[id],
        () => undefined,
    );
    const [override, setOverride] = useState<boolean | undefined>(undefined);
    const change = useCallback(
        (next: boolean, remember = true) => {
            setOverride(next);
            if (remember) writeStoredGroup(id, next);
        },
        [id],
    );
    return [override ?? stored ?? defaultOpen, change];
}

/** A quiet sub-heading inside a group («برچسب‌ها», «ساختار نوشته»). */
export function SubLabel({ children, className, id }: { children: ReactNode; className?: string; id?: string }) {
    return (
        <span id={id} className={cn("font-medium text-meta text-muted-foreground", className)}>
            {children}
        </span>
    );
}

interface InspectorGroupBase {
    /** Stable id: the `data-group` hook and the key the open state is remembered under. */
    id: string;
    title: ReactNode;
    /** Explanation behind an ⓘ next to the title, never a permanent line. */
    hint?: ReactNode;
    className?: string;
    /** `data-testid` on the group. */
    testId?: string;
}

interface StaticGroupProps extends InspectorGroupBase {
    collapsible?: false;
    /** Shown at the header's inline end (a counter, a score chip, a small action). */
    action?: ReactNode;
    children?: ReactNode;
}

interface CollapsibleGroupProps extends InspectorGroupBase {
    collapsible: true;
    defaultOpen?: boolean;
    /** What the group holds, shown in its header while it is closed («۲ دسته، ۳ برچسب»). */
    summary?: ReactNode;
    /** A count shown in the header open or closed («محصولات این نوشته ۳»), in place of a summary. */
    count?: ReactNode;
    /** Tone of the closed summary (a hidden-from-Google summary reads as a warning). */
    summaryTone?: "muted" | "warning";
    /** A small amber dot at the header's end: something inside needs a look. */
    attention?: boolean;
    onOpenChange?: (open: boolean) => void;
    /** The body; a function gets the open state (a lazy group fetches only once opened). */
    children?: ReactNode | ((open: boolean) => ReactNode);
}

export type InspectorGroupProps = StaticGroupProps | CollapsibleGroupProps;

/**
 * One group of the post editor's sidebar, edge to edge with a hairline under it (none after the
 * last). Static: a quiet 13px title with an optional ⓘ and an end slot, then its fields 12px apart.
 * Collapsible: the whole header is the toggle (title, the closed summary, a chevron, an attention
 * dot); its body stays mounted while closed, so the form keeps its fields and a failed save can
 * reveal one (`record:reveal` opens the group). The open state is remembered per group.
 */
export function InspectorGroup(props: InspectorGroupProps) {
    if (props.collapsible === true) return <CollapsibleGroup {...props} />;
    const { id, title, hint, action, className, testId, children } = props;
    return (
        <StaticGroup id={id} title={title} hint={hint} action={action} className={className} testId={testId}>
            {children}
        </StaticGroup>
    );
}

function StaticGroup({ id, title, hint, action, className, testId, children }: Omit<StaticGroupProps, "collapsible">) {
    const titleId = useId();
    return (
        <section
            data-slot="inspector-group"
            data-group={id}
            data-testid={testId}
            aria-labelledby={titleId}
            className={cn("flex flex-col gap-3 border-sidebar-border border-b px-5 py-4 last:border-b-0", className)}
        >
            <header className="flex min-h-5 items-center gap-2">
                <h2 id={titleId} className="flex items-center font-medium text-foreground text-ui">
                    {title}
                    {hint === undefined ? null : <HelperTooltip>{hint}</HelperTooltip>}
                </h2>
                {action === undefined ? null : <div className="ms-auto flex min-w-0 items-center gap-1">{action}</div>}
            </header>
            {children}
        </section>
    );
}

function CollapsibleGroup({
    id,
    title,
    hint,
    summary,
    count,
    summaryTone = "muted",
    attention = false,
    defaultOpen = false,
    onOpenChange,
    className,
    testId,
    children,
}: Omit<CollapsibleGroupProps, "collapsible">) {
    const [open, setOpen] = usePersistedOpen(id, defaultOpen);
    const rootRef = useRef<HTMLDivElement>(null);
    const onOpenChangeRef = useRef(onOpenChange);
    useEffect(() => {
        onOpenChangeRef.current = onOpenChange;
    });
    useEffect(() => {
        onOpenChangeRef.current?.(open);
    }, [open]);
    useEffect(() => {
        const node = rootRef.current;
        if (node === null) return;
        const onReveal = () => setOpen(true, false);
        node.addEventListener(REVEAL_EVENT, onReveal);
        return () => node.removeEventListener(REVEAL_EVENT, onReveal);
    }, [setOpen]);

    return (
        <Collapsible.Root
            ref={rootRef}
            open={open}
            onOpenChange={(next) => setOpen(next)}
            data-slot="inspector-group"
            data-group={id}
            data-testid={testId}
            className={cn("flex flex-col border-sidebar-border border-b last:border-b-0", className)}
        >
            <Collapsible.Trigger
                data-slot="inspector-group-trigger"
                data-testid={testId === undefined ? undefined : `${testId}-trigger`}
                className={cn(
                    "flex h-11 w-full items-center gap-2 px-5 text-start outline-none",
                    "transition-colors duration-150 hover:bg-accent hover:duration-0 motion-reduce:transition-none",
                    "focus-visible:outline-2 focus-visible:outline-ring focus-visible:-outline-offset-2 focus-visible:outline-solid",
                )}
            >
                <span className="shrink-0 font-medium text-foreground text-ui">{title}</span>
                {count === undefined ? null : (
                    <span className="inline-flex h-4.5 min-w-5 shrink-0 items-center justify-center rounded-full bg-inset px-1.5 text-micro text-muted-foreground tabular-nums">
                        {count}
                    </span>
                )}
                {!open && summary !== undefined && summary !== null ? (
                    <span
                        className={cn(
                            "ms-auto min-w-0 max-w-[55%] truncate text-meta tabular-nums",
                            summaryTone === "warning" ? "text-warning" : "text-muted-foreground",
                        )}
                    >
                        {summary}
                    </span>
                ) : (
                    <span className="ms-auto" aria-hidden="true" />
                )}
                {attention ? <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-warning" /> : null}
                <ChevronDown
                    aria-hidden="true"
                    className={cn(
                        "size-3.5 shrink-0 text-muted-foreground transition-transform duration-150 motion-reduce:transition-none",
                        open && "rotate-180",
                    )}
                />
            </Collapsible.Trigger>
            {hint === undefined ? null : <span className="sr-only">{hint}</span>}
            <Collapsible.Panel keepMounted className="flex flex-col gap-3 px-5 pt-0 pb-4 data-[closed]:hidden">
                {typeof children === "function" ? children(open) : children}
            </Collapsible.Panel>
        </Collapsible.Root>
    );
}

export interface SummaryRowProps {
    label: ReactNode;
    /** An ⓘ after the label (what the setting does). */
    hint?: ReactNode;
    /** The current value: a ghost button that opens `popover` when there is one, else plain text. */
    value: ReactNode;
    /** The row's third column: an inline switch or icon buttons. */
    action?: ReactNode;
    /** The editor for the value; the value becomes its trigger. */
    popover?: ReactNode;
    /** The trigger's accessible name («تغییر نشانی»). */
    popoverLabel?: string;
    /** `wide`: an 8.5rem label column for a label that cannot fit 6rem with its ⓘ («موتورهای جست‌وجو»). */
    labelWidth?: "default" | "wide";
    /** Classes for the popover panel (a wider editor: `w-80`). */
    popoverClassName?: string;
    /** Show the value as text even when a popover is given (no permission, a trashed post). */
    readOnly?: boolean;
    /** `danger`: the value is invalid (a slug that is taken). */
    tone?: "default" | "danger";
    /** Controls the popover (a reveal opens it). */
    open?: boolean;
    onOpenChange?: (open: boolean) => void;
    /** `data-field` on the row, so a failed save can find and reveal it. */
    field?: string;
    /** `data-testid` on the value's trigger (or its text). */
    testId?: string;
    className?: string;
}

/**
 * One key / value line of the publish zone (WordPress's "summary" rows): a muted label in a fixed
 * 6rem column, the value as a ghost button that opens a small popover editor, and an optional
 * inline control at the end. A read-only value is plain text on the same start edge.
 */
export function SummaryRow({
    label,
    hint,
    value,
    action,
    popover,
    popoverLabel,
    popoverClassName,
    labelWidth = "default",
    readOnly = false,
    tone = "default",
    open,
    onOpenChange,
    field,
    testId,
    className,
}: SummaryRowProps) {
    const interactive = popover !== undefined && !readOnly;
    return (
        <div
            data-slot="summary-row"
            data-field={field}
            className={cn(
                "grid min-h-8 items-center gap-2",
                labelWidth === "wide" ? "grid-cols-[8.5rem_minmax(0,1fr)_auto]" : "grid-cols-[6rem_minmax(0,1fr)_auto]",
                className,
            )}
        >
            <span className="flex min-w-0 items-center text-muted-foreground text-ui">
                <span className="truncate">{label}</span>
                {hint === undefined ? null : <HelperTooltip>{hint}</HelperTooltip>}
            </span>
            {interactive ? (
                <Popover open={open} onOpenChange={onOpenChange}>
                    <PopoverTrigger
                        aria-label={popoverLabel}
                        data-testid={testId}
                        className={cn(
                            "-ms-2 flex h-8 min-w-0 max-w-full items-center gap-1 justify-self-start rounded-md px-2 text-start text-ui outline-none",
                            "transition-colors duration-150 hover:bg-accent hover:duration-0 data-[popup-open]:bg-accent motion-reduce:transition-none",
                            "focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid",
                            tone === "danger" ? "text-danger" : "text-foreground",
                        )}
                    >
                        <span className="flex min-w-0 items-center gap-1.5 truncate">{value}</span>
                        <ChevronDown className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />
                    </PopoverTrigger>
                    <PopoverContent side="bottom" align="end" className={cn("flex w-72 flex-col gap-3 p-3", popoverClassName)}>
                        {popover}
                    </PopoverContent>
                </Popover>
            ) : (
                <span
                    data-testid={testId}
                    className={cn(
                        "flex min-w-0 items-center gap-1.5 truncate text-ui",
                        tone === "danger" ? "text-danger" : "text-foreground",
                    )}
                >
                    {value}
                </span>
            )}
            {action === undefined ? <span /> : <div className="flex items-center gap-0.5">{action}</div>}
        </div>
    );
}

/** Past this share of the cap, a counter shows even while its field is not focused. */
const COUNTER_SHOW_RATIO = 0.8;

/**
 * Whether a field's counter shows: while the field (or anything in it) has focus, or once the text
 * passes 80% of the cap. Spread `handlers` on the field's wrapper.
 */
export function useCounterVisibility(length: number, max: number) {
    const [focused, setFocused] = useState(false);
    const handlers = {
        onFocus: () => setFocused(true),
        onBlur: (event: FocusEvent<HTMLElement>) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(false);
        },
    };
    return { visible: focused || length >= max * COUNTER_SHOW_RATIO, handlers };
}

/**
 * `{count} / {max}` at a label row's end (tabular figures): muted, amber past the soft limit (a meta
 * description past what search results show), red at the cap.
 */
export function FieldCounter({ length, max, soft, visible }: { length: number; max: number; soft?: number; visible: boolean }) {
    const locale = useLocale() as Locale;
    if (!visible) return null;
    const tone = length >= max ? "text-danger" : soft !== undefined && length > soft ? "text-warning" : "text-muted-foreground";
    return (
        <span className={cn("ms-auto text-meta tabular-nums", tone)} aria-live="polite">
            <bdi dir="ltr">
                {formatNumber(length, locale)}/{formatNumber(max, locale)}
            </bdi>
        </span>
    );
}
