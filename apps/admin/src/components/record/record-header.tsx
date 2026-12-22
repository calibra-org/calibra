"use client";

import { useTranslations } from "next-intl";
import { Fragment, type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { PageHeader, type PageHeaderProps } from "#/components/PageHeader";
import { IconButton } from "#/components/ui/button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuShortcut,
    DropdownMenuTrigger,
} from "#/components/ui/dropdown-menu";
import { MoreHorizontal } from "#/icons";
import { cn } from "#/lib/utils";

import { RecordDiscardButton, UnsavedNote, useRecordFormState } from "./record-form";

export interface RecordHeaderProps extends Omit<PageHeaderProps, "className"> {
    /** Stick to the top of the scroller (default). Compacts once content scrolls under it. */
    sticky?: boolean;
    className?: string;
}

/** The nearest scrolling ancestor: the shell's `<main>` in the admin, the document elsewhere. */
export function scrollParent(element: HTMLElement): HTMLElement | null {
    let node = element.parentElement;
    while (node !== null) {
        const { overflowY } = getComputedStyle(node);
        if (overflowY === "auto" || overflowY === "scroll") return node;
        node = node.parentElement;
    }
    return null;
}

/**
 * The record page header (`docs/detail-pages.md` §1.3): `PageHeader` made sticky.
 *
 * ```
 * [←] Title  [status] [attention?]                  […] [outline ≤2] [N تغییر] [انصراف] [primary]
 *     meta · meta · meta
 * ```
 *
 * - **Sticky.** It sticks to the top of `<main>`. A sentinel `IntersectionObserver` notices when
 *   content scrolls under it and switches to the compact mode: a hairline under it, the meta line
 *   hidden, the title at `text-heading`.
 * - **Unsaved changes.** Inside a `RecordFormScope` it doubles as the unsaved-changes bar: while the
 *   form is dirty, «N تغییر ذخیره‌نشده» and a ghost «انصراف» sit just before the primary.
 * - **One-line title.** The title truncates to one line at every width, badges beside it.
 * - **Phone.** Below `md` the outline `actions` hide; fold them
 *   into the overflow (`RecordOverflowMenu`'s `folded`) so they stay reachable. The primary stays.
 */
export function RecordHeader({ sticky = true, className, actions, primaryAction, subtitle, ...props }: RecordHeaderProps) {
    const sentinel = useRef<HTMLDivElement>(null);
    const [stuck, setStuck] = useState(false);
    const form = useRecordFormState();

    useEffect(() => {
        const node = sentinel.current;
        if (!sticky || node === null || typeof IntersectionObserver === "undefined") return;
        const observer = new IntersectionObserver(([entry]) => setStuck(entry !== undefined && !entry.isIntersecting), {
            root: scrollParent(node),
            threshold: 0,
        });
        observer.observe(node);
        return () => observer.disconnect();
    }, [sticky]);

    /**
     * Publish the header's height as `--record-header-height` on the record page, so whatever else
     * sticks under it (the rich-text toolbar) sits flush below it instead of behind it. Measured,
     * not a constant: the header compacts once stuck, wraps on phones and grows with the dirty note.
     */
    const bar = useRef<HTMLDivElement>(null);
    /**
     * Compacting must not move the page: the header's height while not stuck is remembered, and once
     * stuck the height it gave up is added back below it as margin (`lift`), so the content under it
     * stays exactly where it was (no jump on the way in or out, and no flicker at the threshold).
     */
    const stuckRef = useRef(false);
    const expandedHeight = useRef(0);
    const [lift, setLift] = useState(0);
    /** Reads only refs and sets state, so one stable function serves both effects. */
    const measureLift = useCallback(() => {
        const node = bar.current;
        if (node === null) return;
        const height = node.offsetHeight;
        if (!stuckRef.current) {
            expandedHeight.current = height;
            setLift(0);
        } else {
            setLift(Math.max(0, expandedHeight.current - height));
        }
    }, []);
    useLayoutEffect(() => {
        stuckRef.current = stuck;
        measureLift();
    }, [stuck, measureLift]);
    useLayoutEffect(() => {
        const node = bar.current;
        const host = node?.closest<HTMLElement>("[data-slot=record-page]") ?? null;
        if (!sticky || node === null || host === null || typeof ResizeObserver === "undefined") return;
        const publish = () => {
            host.style.setProperty("--record-header-height", `${node.getBoundingClientRect().height}px`);
            measureLift();
        };
        publish();
        const observer = new ResizeObserver(publish);
        observer.observe(node);
        return () => {
            observer.disconnect();
            host.style.removeProperty("--record-header-height");
        };
    }, [sticky, measureLift]);

    const dirty = form?.dirty === true;
    const hasActions = actions !== undefined;

    return (
        <>
            {sticky && <div ref={sentinel} aria-hidden="true" className="h-0" />}
            <div
                ref={bar}
                data-slot="record-header"
                data-stuck={stuck || undefined}
                /** `-my-2` pulls the bar into `<main>`'s padding; the lift keeps the compacted height's place. */
                style={lift > 0 ? { marginBottom: `calc(${lift}px - 0.5rem)` } : undefined}
                className={cn(
                    /** `<main>` pads its scrollport (`py-4` / `md:py-5`) and sticky offsets count from that padding, so pull back by it. */
                    sticky && "sticky -top-4 z-20 -my-2 bg-background py-2 md:-top-5",
                    "border-transparent border-b transition-[border-color] duration-150 motion-reduce:transition-none",
                    "data-[stuck]:border-border",
                    "data-[stuck]:[&_[data-slot=page-header-subtitle]]:hidden data-[stuck]:[&_[data-slot=page-header-title]]:text-heading",
                    className,
                )}
            >
                <PageHeader
                    {...props}
                    subtitle={subtitle}
                    className={cn(
                        /** A record's name stays on one line at every width (long product names truncate), badges beside it. */
                        "flex-nowrap [&_[data-slot=page-header-title-row]]:flex-nowrap [&_[data-slot=page-header-title]]:truncate [&_[data-slot=page-header-title-row]>*:not(h1)]:shrink-0",
                        "[&>div:first-child]:min-w-0 [&>div:first-child]:flex-1",
                        "[&_[data-slot=page-header-actions]]:shrink-0 [&_[data-slot=page-header-actions]]:flex-nowrap",
                    )}
                    actions={
                        hasActions || dirty ? (
                            <>
                                {hasActions && <div className="hidden items-center gap-2 md:flex">{actions}</div>}
                                {form !== null && (
                                    <>
                                        <span className="hidden sm:contents">
                                            <UnsavedNote />
                                        </span>
                                        <RecordDiscardButton />
                                    </>
                                )}
                            </>
                        ) : undefined
                    }
                    primaryAction={primaryAction}
                />
            </div>
        </>
    );
}

/** One row of the overflow `…` menu. */
export interface RecordMenuItem {
    id: string;
    label: ReactNode;
    icon?: ReactNode;
    onSelect?: () => void;
    /** The pointer or focus reached the row: start what choosing it will need. */
    onIntent?: () => void;
    /** Renders the row as a link (`render={<a>}`); external links open in a new tab. */
    href?: string;
    external?: boolean;
    disabled?: boolean;
    /** Destructive rows are `text-danger` (and must confirm in their handler). */
    tone?: "danger";
    /** Draw a separator above this row. */
    separatorBefore?: boolean;
    /** A shortcut hint at the inline end, in the `Kbd` grammar (`"Mod+P"`, `"?"`). */
    shortcut?: string;
    /** A muted line under the label, e.g. why a disabled row is off; the row grows to fit it. */
    description?: string;
}

/**
 * The header's overflow `…` (ghost `icon-sm`): rare and destructive actions. `folded` are the header's
 * outline actions, repeated here only below `md`, where the header hides them (§1.3 phone rule).
 */
export function RecordOverflowMenu({
    items,
    folded = [],
    label,
}: {
    items: RecordMenuItem[];
    folded?: RecordMenuItem[];
    label?: string;
}) {
    const t = useTranslations("RecordPage");
    if (items.length === 0 && folded.length === 0) return null;
    const row = (item: RecordMenuItem, className?: string) => {
        const content = (
            <>
                {item.icon}
                {item.description === undefined ? (
                    <span className="min-w-0 flex-1 truncate">{item.label}</span>
                ) : (
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span className="truncate">{item.label}</span>
                        <span className="whitespace-normal text-meta text-muted-foreground">{item.description}</span>
                    </span>
                )}
                {item.shortcut !== undefined && <DropdownMenuShortcut keys={item.shortcut} />}
            </>
        );
        return (
            <Fragment key={item.id}>
                {item.separatorBefore === true && <DropdownMenuSeparator className={className} />}
                <DropdownMenuItem
                    className={cn(
                        className,
                        item.description !== undefined &&
                            "h-auto max-w-72 items-start py-1.5 pointer-coarse:h-auto [&>svg]:mt-0.5",
                    )}
                    variant={item.tone === "danger" ? "danger" : "default"}
                    disabled={item.disabled}
                    onClick={item.onSelect}
                    onPointerEnter={item.onIntent}
                    onFocus={item.onIntent}
                    render={
                        item.href === undefined
                            ? undefined
                            : (props) => (
                                  <a
                                      {...props}
                                      href={item.href}
                                      target={item.external ? "_blank" : undefined}
                                      rel={item.external ? "noreferrer" : undefined}
                                  >
                                      {props.children}
                                  </a>
                              )
                    }
                >
                    {content}
                </DropdownMenuItem>
            </Fragment>
        );
    };
    return (
        <DropdownMenu>
            <DropdownMenuTrigger
                render={(props) => (
                    <IconButton {...props} type="button" size="sm" variant="ghost" aria-label={label ?? t("moreActions")}>
                        <MoreHorizontal aria-hidden="true" />
                    </IconButton>
                )}
            />
            <DropdownMenuContent align="end" className="w-56">
                {folded.map((item) => row(item, "md:hidden"))}
                {folded.length > 0 && items.length > 0 && <DropdownMenuSeparator className="md:hidden" />}
                {items.map((item) => row(item))}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
