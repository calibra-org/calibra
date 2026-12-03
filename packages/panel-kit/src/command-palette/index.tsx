"use client";

import { Autocomplete } from "@base-ui/react/autocomplete";
import { Dialog as BaseDialog } from "@base-ui/react/dialog";
import {
    type ComponentProps,
    type KeyboardEvent,
    memo,
    type ReactNode,
    useCallback,
    useEffect,
    useId,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
} from "react";

import { MODAL_BACKDROP_CLASS } from "../dialog/dialog.parts";
import { AlertTriangle, ChevronEnd, CornerDownLeft, Search, X } from "../icons";
import { cn } from "../lib/cn";
import { useContentAfterOpen } from "../lib/motion";
import { useFrozenChildren } from "../lib/overlay";
import { Skeleton } from "../skeleton";
import { Spinner } from "../spinner";

/** One selectable row: a page, a record, an action, a step of a flow. */
export interface CommandPaletteItem {
    id: string;
    title: string;
    /** Character positions in `title` the search matched; drawn emphasised. */
    marks?: readonly number[];
    /** Trailing secondary text: where it lives, a status, an identifier. */
    subtitle?: ReactNode;
    /** Leading icon or avatar. */
    icon?: ReactNode;
    /** Keys that run it from anywhere, one keycap each (`["G", "O"]`). */
    shortcut?: readonly string[];
    /** Why it cannot run right now; the row stays reachable and says so. */
    disabledReason?: string | null;
    /** Destructive: drawn in the danger tone. */
    danger?: boolean;
    /** The title is user content (a name): isolated so its own direction wins. */
    own?: boolean;
    /** Opens a further page of the palette (draws a chevron instead of the Enter hint). */
    leadsToPage?: boolean;
    /** Running now (draws a spinner and blocks re-runs). */
    busy?: boolean;
}

export interface CommandPaletteGroup {
    id: string;
    label: ReactNode;
    items: CommandPaletteItem[];
    /** Results still loading for this group: this many placeholders are drawn after its rows. */
    pending?: number;
}

export interface CommandPaletteLabels {
    /** The dialog's accessible name. */
    title: string;
    /** Accessible name of the breadcrumb trail. */
    trail: string;
    /** The mobile close button. */
    close: string;
    /** Screen-reader count of the results shown. */
    results: (count: number) => string;
    /** Screen-reader text while the first results load. */
    loading: string;
}

export interface CommandPaletteProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    labels: CommandPaletteLabels;
    /** Pages opened so far, root first; drawn as a trail once there is more than the root. */
    crumbs: readonly { id: string; label: string }[];
    /** A crumb was clicked: go back to that page. */
    onCrumb: (index: number) => void;
    query: string;
    onQueryChange: (query: string) => void;
    placeholder: string;
    /** Groups in display order. The caller ranks the rows — the palette never filters them. */
    groups: readonly CommandPaletteGroup[];
    /** Shown above the rows (e.g. what a confirmation step is about to do). */
    banner?: ReactNode;
    /** Shown when there are no rows and nothing is loading. */
    /** `art`: an optional decorative drawing above the title (the admin passes its empty-state spot illustration). */
    empty: { title: string; description?: string; art?: ReactNode };
    /** A failed search, with a retry. */
    error?: { title: string; retry: string; onRetry: () => void } | null;
    /** Bottom strip: key hints (compose with {@link CommandPaletteHint}). */
    footer?: ReactNode;
    /** Changes whenever another page shows: the highlight resets to the top and the rows fade in. */
    viewKey: string;
    onRun: (item: CommandPaletteItem) => void;
    /** Backspace in an empty field, or Escape below the root page. Return `false` when at the root. */
    onBack: () => boolean;
    onHighlight?: (item: CommandPaletteItem | undefined) => void;
}

/**
 * Token-driven command palette shell: a dialog with a search field over grouped, keyboard-first rows.
 * Base UI `Autocomplete` rendered inline inside a Base UI `Dialog` supplies the combobox / listbox
 * roles, the active row via `aria-activedescendant`, and focus kept in the field (trapped, and
 * returned to the trigger on close).
 *
 * The palette only draws what it is given. The caller ranks rows, keeps the page stack, and runs what
 * is chosen; the palette handles the trail, Backspace / Escape stepping back a page before closing,
 * loading placeholders, empty and error states, and a polite results count for screen readers. The
 * panel keeps a fixed height so typing never makes it jump; below `sm` it fills the screen.
 */
export function CommandPalette(props: CommandPaletteProps) {
    const { open, onOpenChange, onQueryChange } = props;
    /** Freeze what was shown while the exit animation plays — callers often reset state on close. */
    const frozen = useFrozenChildren(open, props);
    const { labels, crumbs, onCrumb, query, placeholder, groups, banner, empty, error, footer, viewKey } = frozen;
    const { onRun, onBack, onHighlight } = frozen;
    const inputRef = useRef<HTMLInputElement>(null);
    const footerId = useId();
    /** The opening keystroke commits the dialog and field only; the rows follow in a transition. */
    const rowsReady = useContentAfterOpen(open);
    const visibleGroups = rowsReady ? groups : NO_GROUPS;
    const shown = useMemo(() => visibleGroups.filter((g) => g.items.length > 0), [visibleGroups]);
    const items = useMemo(() => shown.map((g) => ({ value: g.id, items: g.items })), [shown]);
    const count = shown.reduce((n, g) => n + g.items.length, 0);
    const pending = visibleGroups.some((g) => (g.pending ?? 0) > 0);
    const depth = crumbs.length - 1;

    /** Every new page starts with the field focused. */
    const focusedFor = useRef<string | null>(null);
    useEffect(() => {
        const key = open ? viewKey : null;
        if (key === focusedFor.current) return;
        focusedFor.current = key;
        if (key !== null) inputRef.current?.focus({ preventScroll: true });
    });

    const stableRun = useStableCallback((item: CommandPaletteItem) => {
        if (item.disabledReason || item.busy) return;
        onRun(item);
    });

    const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
        if (event.nativeEvent.isComposing) return;
        /**
         * Enter typed before the rows have committed (⌘K then Enter straight away to re-run the top
         * recent) runs the row `autoHighlight` will land on, exactly as if the rows were already there.
         */
        if (event.key === "Enter" && !rowsReady) {
            const first = groups.find((g) => g.items.length > 0)?.items[0];
            if (first) {
                event.preventDefault();
                stableRun(first);
            }
            return;
        }
        if (event.key === "Backspace" && event.currentTarget.value === "" && event.currentTarget.selectionStart === 0) {
            if (onBack()) event.preventDefault();
        }
    };

    return (
        <BaseDialog.Root
            open={open}
            onOpenChange={(next, details) => {
                /** Escape below the root steps back a page instead of closing. */
                if (!next && details.reason === "escape-key" && onBack()) {
                    details.cancel();
                    return;
                }
                onOpenChange(next);
            }}
        >
            <BaseDialog.Portal>
                <BaseDialog.Backdrop className={MODAL_BACKDROP_CLASS} />
                <BaseDialog.Viewport className="fixed inset-0 z-(--z-modal) flex items-start justify-center sm:px-4 sm:pt-[12vh] sm:pb-4">
                    <BaseDialog.Popup
                        aria-label={labels.title}
                        data-slot="command-palette"
                        className={cn(
                            "flex w-full origin-top flex-col overflow-hidden bg-dialog text-dialog-foreground outline-none",
                            "h-dvh sm:h-auto sm:max-h-[min(30rem,calc(100dvh-6rem))] sm:max-w-xl sm:rounded-xl sm:border sm:border-border sm:shadow-modal",
                            "transition-[opacity,scale,translate] duration-(--duration-overlay) ease-overlay motion-reduce:transition-opacity",
                            "data-[starting-style]:-translate-y-2 data-[starting-style]:scale-97 data-[starting-style]:opacity-0",
                            "data-[ending-style]:scale-98 data-[ending-style]:opacity-0 data-[ending-style]:duration-(--duration-quick)",
                        )}
                    >
                        <Autocomplete.Root
                            open
                            inline
                            items={items}
                            filter={null}
                            value={query}
                            onValueChange={(value) => onQueryChange(value)}
                            itemToStringValue={(item: CommandPaletteItem) => item.title}
                            autoHighlight="always"
                            keepHighlight
                            onItemHighlighted={(item: CommandPaletteItem | undefined) => onHighlight?.(item)}
                        >
                            {depth > 0 && (
                                <nav
                                    aria-label={labels.trail}
                                    className="flex min-h-9 items-center overflow-x-auto border-border border-b px-2 text-muted-foreground text-xs"
                                >
                                    <ol className="flex min-w-0 items-center gap-0.5">
                                        {crumbs.map((crumb, index) => (
                                            <li key={crumb.id} className="flex min-w-0 items-center gap-0.5">
                                                {index > 0 && <ChevronEnd aria-hidden="true" className="size-3 shrink-0" />}
                                                {index < depth ? (
                                                    <button
                                                        type="button"
                                                        tabIndex={-1}
                                                        onClick={() => onCrumb(index)}
                                                        className="max-w-40 truncate rounded-md px-1.5 py-0.5 hover:bg-accent hover:text-foreground"
                                                    >
                                                        <bdi>{crumb.label}</bdi>
                                                    </button>
                                                ) : (
                                                    <span
                                                        aria-current="page"
                                                        className="max-w-48 truncate px-1.5 py-0.5 font-medium text-foreground"
                                                    >
                                                        <bdi>{crumb.label}</bdi>
                                                    </span>
                                                )}
                                            </li>
                                        ))}
                                    </ol>
                                </nav>
                            )}
                            <div className="relative flex shrink-0 items-center gap-2 border-border border-b ps-3.5 pe-2">
                                <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                                <Autocomplete.Input
                                    ref={inputRef}
                                    aria-label={placeholder}
                                    aria-describedby={footer ? footerId : undefined}
                                    placeholder={placeholder}
                                    autoComplete="off"
                                    autoCorrect="off"
                                    spellCheck={false}
                                    /**
                                     * `dir="auto"` on an empty field falls back to LTR, which flips the Persian
                                     * placeholder (ellipsis on the wrong end). Inherit the page direction until
                                     * there is text, then let the typed query pick its own direction.
                                     */
                                    dir={query.length > 0 ? "auto" : undefined}
                                    onKeyDown={onKeyDown}
                                    className="h-12 min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-start placeholder:text-muted-foreground max-sm:h-14 max-sm:text-base"
                                />
                                <span className="grid size-4 shrink-0 place-items-center" aria-hidden="true">
                                    {pending && <Spinner className="text-muted-foreground" />}
                                </span>
                                <BaseDialog.Close
                                    aria-label={labels.close}
                                    className="inline-flex size-9 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground sm:hidden"
                                >
                                    <X className="size-5" aria-hidden="true" />
                                </BaseDialog.Close>
                            </div>
                            <div
                                key={viewKey}
                                className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-1.5 [scroll-padding-block:0.5rem]"
                            >
                                {banner}
                                <Autocomplete.List aria-busy={pending || undefined}>
                                    {(group: { value: string; items: CommandPaletteItem[] }) => {
                                        const meta = visibleGroups.find((g) => g.id === group.value);
                                        return (
                                            <Autocomplete.Group key={group.value} items={group.items} className="pb-1">
                                                <Autocomplete.GroupLabel className="px-3 pt-2 pb-1 font-medium text-muted-foreground text-xs">
                                                    {meta?.label}
                                                </Autocomplete.GroupLabel>
                                                <Autocomplete.Collection>
                                                    {(item: CommandPaletteItem) => (
                                                        <PaletteRow key={item.id} item={item} onRun={stableRun} />
                                                    )}
                                                </Autocomplete.Collection>
                                                <Placeholders count={meta?.pending ?? 0} />
                                            </Autocomplete.Group>
                                        );
                                    }}
                                </Autocomplete.List>
                                {/** Groups with nothing yet: heading + placeholders in their slot. */}
                                {visibleGroups
                                    .filter((g) => g.items.length === 0 && (g.pending ?? 0) > 0)
                                    .map((g) => (
                                        <div key={g.id} aria-hidden="true" className="pb-1">
                                            <div className="px-3 pt-2 pb-1 font-medium text-muted-foreground text-xs">
                                                {g.label}
                                            </div>
                                            <Placeholders count={g.pending ?? 0} />
                                        </div>
                                    ))}
                                {rowsReady && count === 0 && !pending && (
                                    <div className="flex flex-col items-center gap-1.5 px-6 py-12 text-center">
                                        {error ? (
                                            <>
                                                <AlertTriangle className="size-5 text-danger" aria-hidden="true" />
                                                <p className="font-medium text-sm">{error.title}</p>
                                                <button
                                                    type="button"
                                                    onClick={error.onRetry}
                                                    className="font-medium text-link text-xs hover:underline"
                                                >
                                                    {error.retry}
                                                </button>
                                            </>
                                        ) : (
                                            <>
                                                {empty.art}
                                                <p className="font-medium text-sm">{empty.title}</p>
                                                {empty.description && (
                                                    <p className="text-muted-foreground text-xs">{empty.description}</p>
                                                )}
                                            </>
                                        )}
                                    </div>
                                )}
                                {count > 0 && error && (
                                    <p role="alert" className="flex items-center gap-2 px-3 py-2 text-muted-foreground text-xs">
                                        <AlertTriangle className="size-3.5 text-danger" aria-hidden="true" />
                                        {error.title}
                                        <button
                                            type="button"
                                            onClick={error.onRetry}
                                            className="font-medium text-link hover:underline"
                                        >
                                            {error.retry}
                                        </button>
                                    </p>
                                )}
                            </div>
                            {rowsReady && <Announce text={pending && count === 0 ? labels.loading : labels.results(count)} />}
                            {footer && (
                                <div
                                    id={footerId}
                                    className="hidden shrink-0 flex-wrap items-center gap-x-4 gap-y-1 border-border border-t bg-inset px-3.5 py-2 text-muted-foreground text-xs sm:flex"
                                >
                                    {footer}
                                </div>
                            )}
                        </Autocomplete.Root>
                    </BaseDialog.Popup>
                </BaseDialog.Viewport>
            </BaseDialog.Portal>
        </BaseDialog.Root>
    );
}

const NO_GROUPS: readonly CommandPaletteGroup[] = [];

/** A callback with a stable identity that always runs the latest closure (event handlers only). */
function useStableCallback<A extends unknown[]>(fn: (...args: A) => void): (...args: A) => void {
    const latest = useRef(fn);
    useLayoutEffect(() => {
        latest.current = fn;
    });
    return useCallback((...args: A) => latest.current(...args), []);
}

const PaletteRow = memo(function PaletteRow({
    item,
    onRun,
}: {
    item: CommandPaletteItem;
    onRun: (item: CommandPaletteItem) => void;
}) {
    const disabled = Boolean(item.disabledReason);
    const title = <CommandPaletteHighlight text={item.title} marks={item.marks ?? []} />;
    return (
        <Autocomplete.Item
            value={item}
            onClick={() => onRun(item)}
            aria-disabled={disabled || undefined}
            data-danger={item.danger ? "" : undefined}
            className={cn(
                "group/row relative flex min-h-10 cursor-default select-none items-center gap-3 rounded-md px-3 py-1.5 text-sm outline-none max-sm:min-h-12",
                "data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground",
                item.danger && "text-danger",
                disabled && "text-muted-foreground",
            )}
        >
            {item.icon && (
                <span
                    aria-hidden="true"
                    className="flex size-6 shrink-0 items-center justify-center text-muted-foreground [&>svg]:size-4"
                >
                    {item.icon}
                </span>
            )}
            <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate">{item.own ? <bdi>{title}</bdi> : title}</span>
                {item.disabledReason && <span className="truncate text-muted-foreground text-xs">{item.disabledReason}</span>}
            </span>
            {item.subtitle && !item.disabledReason && (
                <span className="max-w-[45%] shrink-0 truncate text-muted-foreground text-xs">{item.subtitle}</span>
            )}
            {item.busy && <Spinner />}
            {item.shortcut && item.shortcut.length > 0 && (
                <span className="hidden shrink-0 items-center gap-1 sm:flex" aria-hidden="true">
                    {item.shortcut.map((key) => (
                        <Kbd key={key}>{key}</Kbd>
                    ))}
                </span>
            )}
            {item.leadsToPage ? (
                <ChevronEnd aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
            ) : (
                !item.busy &&
                !item.shortcut?.length && (
                    <CornerDownLeft
                        aria-hidden="true"
                        className="hidden size-3.5 shrink-0 text-muted-foreground group-data-[highlighted]/row:block rtl:-scale-x-100"
                    />
                )
            )}
        </Autocomplete.Item>
    );
});

/** Draws `text` with the characters at `marks` emphasised — the search's matched letters. */
export function CommandPaletteHighlight({ text, marks }: { text: string; marks: readonly number[] }) {
    if (marks.length === 0) return <>{text}</>;
    const set = new Set(marks);
    const parts: ReactNode[] = [];
    let run = "";
    let runMarked = set.has(0);
    for (let i = 0; i < text.length; i++) {
        const marked = set.has(i);
        if (marked !== runMarked && run.length > 0) {
            parts.push(
                runMarked ? (
                    <mark key={i} className="bg-transparent font-semibold text-inherit">
                        {run}
                    </mark>
                ) : (
                    run
                ),
            );
            run = "";
        }
        runMarked = marked;
        run += text[i];
    }
    if (run.length > 0) {
        parts.push(
            runMarked ? (
                <mark key="end" className="bg-transparent font-semibold text-inherit">
                    {run}
                </mark>
            ) : (
                run
            ),
        );
    }
    return <>{parts}</>;
}

/** A keycap. */
export function Kbd({ className, ...props }: ComponentProps<"kbd">) {
    return (
        <kbd
            data-slot="kbd"
            className={cn(
                "inline-flex h-5 min-w-5 items-center justify-center rounded border border-border bg-muted px-1 font-mono font-medium text-[10px] text-muted-foreground",
                className,
            )}
            {...props}
        />
    );
}

/** One footer hint: keycaps plus what they do. */
export function CommandPaletteHint({ keys, label }: { keys: readonly string[]; label: ReactNode }) {
    return (
        <span className="flex items-center gap-1.5">
            {/** A chord reads left to right in every locale; under RTL the keys would otherwise flip (`K Ctrl`). */}
            <span dir="ltr" className="flex items-center gap-0.5">
                {keys.map((key) => (
                    <Kbd key={key}>{key}</Kbd>
                ))}
            </span>
            {label}
        </span>
    );
}

/** Rows on their way: row-shaped, so nothing shifts when they land. Memoised: a keystroke re-renders only a changed count. */
const Placeholders = memo(function Placeholders({ count }: { count: number }) {
    if (count === 0) return null;
    return (
        <div aria-hidden="true">
            {Array.from({ length: count }, (_, i) => (
                <div key={i} className="flex min-h-10 items-center gap-3 px-3 max-sm:min-h-12">
                    <Skeleton className="size-6 shrink-0 rounded-full" />
                    <Skeleton className="h-3.5" style={{ width: `${48 - i * 9}%` }} />
                </div>
            ))}
        </div>
    );
});

/** Tells screen readers how many results show, once typing settles. */
function Announce({ text }: { text: string }) {
    const [said, setSaid] = useState(text);
    useEffect(() => {
        const timer = setTimeout(() => setSaid(text), 400);
        return () => clearTimeout(timer);
    }, [text]);
    return (
        <output aria-live="polite" className="sr-only">
            {said}
        </output>
    );
}
