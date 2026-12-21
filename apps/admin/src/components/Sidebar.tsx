"use client";

import { Collapsible } from "@base-ui/react/collapsible";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useEffect, useRef } from "react";

import { IntentLink } from "#/components/nav/intent-link";
import { useNavCollapse } from "#/components/nav/nav-collapse-provider";
import {
    activeNavId,
    type NavCountKey,
    type NavGroup,
    type NavLabelKey,
    type NavLink,
    type NavTopLink,
} from "#/components/nav/nav-config";
import { ShopSwitcher } from "#/components/nav/shop-switcher";
import { useGatedNav } from "#/components/nav/use-gated-nav";
import { navCountLabel, useNavCounts } from "#/components/nav/use-nav-counts";
import { ScrollArea } from "#/components/ui/scroll-area";
import { ChevronDown } from "#/icons";
import { formatNumber } from "#/lib/format";
import { useLinkStatus, usePathname } from "#/lib/i18n/navigation";
import { cn } from "#/lib/utils";

/**
 * The sidebar (spec §6.11): two links, four collapsible groups, and AI and Settings pinned in the footer.
 * Icons sit on level-1 rows only; sub-items hang off a 1px tree guide under their group's icon.
 * Exactly one link is active per route (`activeNavId`, the longest matching prefix). It wears a raised
 * neutral pill, and violet appears only on its icon (or, for a sub-item, its segment of the guide).
 */

type CountMap = Partial<Record<NavCountKey, number>>;

/** Shared row box: level-1 rows, sub-items and group triggers all keep one height, weight and focus ring. */
const ROW_BASE = cn(
    "group/row relative isolate flex h-7 w-full min-w-0 items-center gap-2 rounded-md font-medium text-ui outline-none pointer-coarse:h-9",
    "transition-colors duration-150 hover:duration-0 motion-reduce:transition-none",
    "focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-ring focus-visible:-outline-offset-2",
);
/** The neutral ink-wash pill (Calm Neutral): the active link, and a closed group that holds it. Only its icon is violet. */
const ROW_ACTIVE = "bg-sidebar-accent text-sidebar-accent-foreground shadow-xs";
/** Rest and hover for any row that is not active. */
const ROW_IDLE = "text-sidebar-foreground hover:bg-accent hover:text-foreground active:bg-pressed";
const ICON_BASE = "size-4 shrink-0 stroke-[1.75]";
const ICON_IDLE = "text-faint group-hover/row:text-muted-foreground";

/** Translator for the `Nav` namespace, typed loosely because the message catalogs are untyped JSON. */
type NavTranslator = (key: string, values?: Record<string, string | number>) => string;

function useNavT(): NavTranslator {
    return useTranslations("Nav") as unknown as NavTranslator;
}

function label(navT: NavTranslator, key: NavLabelKey): string {
    return navT(key);
}

interface SidebarNavProps {
    /** Fired after a link is activated: the mobile drawer closes itself through this. A group toggle never fires it. */
    onNavigate?: () => void;
    /** Scroll the active link into view on mount (the mobile drawer, which opens scrolled to the top). */
    revealActive?: boolean;
}

/**
 * The tree, shared by the desktop sidebar and the mobile drawer: the top links, then the four groups.
 * Settings is not here; it lives in the pinned {@link SidebarFooterNav}.
 */
export function SidebarNav({ onNavigate, revealActive = false }: SidebarNavProps) {
    const navT = useNavT();
    const { top, groups } = useGatedNav();
    const pathname = usePathname();
    const activeId = activeNavId(pathname);
    const counts = useNavCounts();
    const navRef = useRef<HTMLElement>(null);

    useEffect(() => {
        if (!revealActive) return;
        navRef.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest" });
    }, [revealActive]);

    return (
        <nav ref={navRef} aria-label={navT("main")} className="px-2 py-3">
            <ul className="flex flex-col">
                {top.map((link, index) => (
                    <li key={link.id} className={index > 0 ? "mt-px" : undefined}>
                        <TopLinkRow link={link} active={link.id === activeId} onNavigate={onNavigate} />
                    </li>
                ))}
                {groups.map((group) => (
                    <li key={group.id} className="mt-1.5">
                        <NavGroupBlock group={group} activeId={activeId} counts={counts} onNavigate={onNavigate} />
                    </li>
                ))}
            </ul>
        </nav>
    );
}

/** The pinned footer: AI, Support (with its «منتظر پاسخ شما» chip) and Settings in level-1 anatomy, under the shell line. */
export function SidebarFooterNav({ onNavigate }: Pick<SidebarNavProps, "onNavigate">) {
    const pathname = usePathname();
    const { footer } = useGatedNav();
    const activeId = activeNavId(pathname);
    const counts = useNavCounts();
    return (
        <div className="shrink-0 border-sidebar-border border-t px-2 py-2">
            <ul className="flex flex-col gap-px">
                {footer.map((link) => (
                    <li key={link.id}>
                        <TopLinkRow
                            link={link}
                            active={link.id === activeId}
                            onNavigate={onNavigate}
                            count={link.count === undefined ? undefined : counts[link.count]}
                        />
                    </li>
                ))}
            </ul>
        </div>
    );
}

function TopLinkRow({
    link,
    active,
    onNavigate,
    count,
}: {
    link: NavTopLink;
    active: boolean;
    onNavigate?: () => void;
    count?: number;
}) {
    const navT = useNavT();
    const locale = useLocale() as Locale;
    const Icon = link.icon;
    const chip = navCountLabel(count, (value) => formatNumber(value, locale));
    return (
        <IntentLink
            href={link.href as never}
            onClick={onNavigate}
            aria-current={active ? "page" : undefined}
            className={cn(ROW_BASE, "px-2", active ? ROW_ACTIVE : ROW_IDLE)}
        >
            {!active && <PendingHighlight />}
            <Icon className={cn(ICON_BASE, active ? "text-sidebar-accent-icon" : ICON_IDLE)} aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate">{label(navT, link.labelKey)}</span>
            {chip !== null && link.count !== undefined ? (
                <CountChip text={chip} srText={navT(`counts.${link.count}`, { count: chip })} />
            ) : null}
        </IntentLink>
    );
}

/**
 * One group (spec §6.11.3): a Base UI Collapsible whose whole level-1 row is the trigger. Every group
 * behaves the same: open by default, auto-opened by a route inside it, the user's toggles saved. A
 * closed group that holds the active page wears the active pill; one hiding a pending count shows a
 * dot. The panel stays in the DOM (`hiddenUntilFound`) so find-in-page opens it, and its height eases
 * over 150ms (instant under reduced motion).
 */
function NavGroupBlock({
    group,
    activeId,
    counts,
    onNavigate,
}: {
    group: NavGroup;
    activeId: string | undefined;
    counts: CountMap;
    onNavigate?: () => void;
}) {
    const navT = useNavT();
    const { isOpen, setOpen } = useNavCollapse();
    const open = isOpen(group.id);
    const holdsActive = group.children.some((child) => child.id === activeId);
    const pending = group.children.some((child) => child.count !== undefined && (counts[child.count] ?? 0) > 0);
    const Icon = group.icon;

    return (
        <Collapsible.Root open={open} onOpenChange={(next) => setOpen(group.id, next)}>
            <Collapsible.Trigger
                data-nav-group={group.id}
                data-active={!open && holdsActive ? "" : undefined}
                className={cn(
                    ROW_BASE,
                    "cursor-pointer px-2 text-start",
                    !open && holdsActive ? ROW_ACTIVE : ROW_IDLE,
                    open && holdsActive && "text-foreground",
                )}
            >
                <Icon
                    className={cn(
                        ICON_BASE,
                        !open && holdsActive
                            ? "text-sidebar-accent-icon"
                            : open && holdsActive
                              ? "text-muted-foreground"
                              : ICON_IDLE,
                    )}
                    aria-hidden="true"
                />
                <span className="min-w-0 flex-1 truncate">{label(navT, group.labelKey)}</span>
                {!open && pending ? (
                    <>
                        <span
                            aria-hidden="true"
                            data-nav-pending-dot=""
                            className="size-1.5 shrink-0 rounded-full bg-muted-foreground"
                        />
                        <span className="sr-only">{navT("pendingInGroup")}</span>
                    </>
                ) : null}
                <ChevronDown
                    aria-hidden="true"
                    className={cn(
                        "size-3.5 shrink-0 text-faint transition-transform duration-150 group-hover/row:text-muted-foreground motion-reduce:transition-none",
                        !open && "-rotate-90 rtl:rotate-90",
                    )}
                />
            </Collapsible.Trigger>
            <Collapsible.Panel
                hiddenUntilFound
                className={cn(
                    "relative h-(--collapsible-panel-height) overflow-hidden transition-[height] duration-150 ease-out motion-reduce:transition-none",
                    "data-[ending-style]:h-0 data-[starting-style]:h-0 [&[hidden]]:transition-none",
                    "before:pointer-events-none before:absolute before:inset-y-1 before:start-[15px] before:w-px before:bg-sidebar-guide",
                )}
            >
                <ul className="flex flex-col gap-px pt-px">
                    {group.children.map((child) => (
                        <li key={child.id} className="relative">
                            <SubItemRow
                                link={child}
                                active={child.id === activeId}
                                count={child.count === undefined ? undefined : counts[child.count]}
                                onNavigate={onNavigate}
                            />
                        </li>
                    ))}
                </ul>
            </Collapsible.Panel>
        </Collapsible.Root>
    );
}

function SubItemRow({
    link,
    active,
    count,
    onNavigate,
}: {
    link: NavLink;
    active: boolean;
    count: number | undefined;
    onNavigate?: () => void;
}) {
    const navT = useNavT();
    const locale = useLocale() as Locale;
    const chip = navCountLabel(count, (value) => formatNumber(value, locale));
    return (
        <>
            <IntentLink
                href={link.href as never}
                onClick={onNavigate}
                aria-current={active ? "page" : undefined}
                className={cn(ROW_BASE, "ms-6 w-auto ps-2 pe-2", active ? ROW_ACTIVE : ROW_IDLE)}
            >
                {!active && <PendingHighlight />}
                <span className="min-w-0 flex-1 truncate">{label(navT, link.labelKey)}</span>
                {chip !== null && link.count !== undefined ? (
                    <CountChip text={chip} srText={navT(`counts.${link.count}`, { count: chip })} />
                ) : null}
            </IntentLink>
        </>
    );
}

function CountChip({ text, srText }: { text: string; srText: ReactNode }) {
    return (
        <>
            <span
                aria-hidden="true"
                className="ms-auto inline-flex h-4.5 min-w-5 shrink-0 items-center justify-center rounded-full bg-sidebar-chip px-1.5 font-semibold text-micro text-muted-foreground tabular-nums"
            >
                {text}
            </span>
            <span className="sr-only">{srText}</span>
        </>
    );
}

/**
 * Lights the clicked link the moment it is clicked. Every admin route is dynamic, so the App Router
 * only commits the new URL (and with it `aria-current`) once the destination has rendered — several
 * hundred ms on the grid pages — and until then the click looked ignored. A fixed, always-rendered
 * layer behind the label whose opacity follows the link's pending state, so nothing shifts.
 */
function PendingHighlight() {
    const { pending } = useLinkStatus();
    return (
        <span
            aria-hidden="true"
            data-pending={pending ? "" : undefined}
            className="pointer-events-none absolute inset-0 -z-10 rounded-md bg-sidebar-accent opacity-0 data-[pending]:opacity-100"
        />
    );
}

export function Sidebar() {
    return (
        <aside
            data-slot="app-sidebar"
            className="hidden h-full select-none w-60 shrink-0 flex-col border-sidebar-border border-e bg-sidebar text-sidebar-foreground md:flex"
        >
            <div className="flex h-13 shrink-0 items-center border-sidebar-border border-b px-4">
                <ShopSwitcher />
            </div>

            {/**
             * `min-h-0` lets this flex child shrink below its content height so a short viewport scrolls
             * the nav instead of pushing the shell taller. Settings stays pinned below it.
             */}
            <ScrollArea className="min-h-0 flex-1">
                <SidebarNav />
            </ScrollArea>
            <SidebarFooterNav />
        </aside>
    );
}
