import type { ReactNode } from "react";

import { adminString } from "#/mocks/admin-strings";
import { num } from "#/mocks/dashboard-format";
import { processingChip, returnsRequested, reviewsPending, shop } from "#/mocks/demo-shop";

import { HeroIcon } from "./hero-icon";
import { type HeroPageId, NAV_GROUPS, NAV_TOP } from "./nav";
import { RollingNumber } from "./rolling-number";

/**
 * The admin sidebar (`apps/admin/src/components/Sidebar.tsx`) for the demo shop: 240px, white,
 * `border-e`; the brand cell; «داشبورد» and «تحلیل و گزارش»; the four groups, every one open with
 * its tree guide and count chips (the admin opens them by default); «تنظیمات» pinned under the shell
 * line. Under 768 it is not drawn: the phone admin folds it into the top bar's menu trigger.
 *
 * Every row is a real button: `hero-nav.tsx` (the client island) switches the frame's page on a
 * click and folds a group on its trigger. The rows' look lives in `stage.css` (`.hx-nav*`), so the
 * active pill follows `aria-current` and each row carries one class instead of the admin's long
 * class string (the hero's DOM and HTML budgets). Without JavaScript the buttons do nothing and the
 * dashboard stays.
 */

/** The sub-item's count chip, a 18px pill in tabular micro figures (`CountChip`). */
function CountChip({ children }: { children: ReactNode }) {
    return (
        <span className="ms-auto inline-flex h-4.5 min-w-5 shrink-0 items-center justify-center rounded-full bg-sidebar-chip px-1.5 font-semibold text-micro text-muted-foreground tabular-nums">
            {children}
        </span>
    );
}

interface AdminSidebarProps {
    /**
     * `demo` is the hero's busy «ولتا»; `empty` is the final CTA's day-one shop (PLAN §3.1 row 13): the
     * brand cell names the visitor's shop and nothing is counted yet, so no chip.
     */
    variant?: "demo" | "empty";
    /** The brand cell's name; the demo shop's by default. A node, so the signup's building screen can type into it. */
    shopName?: ReactNode;
    /** The menu's accessible name; the hero names the whole mock here, since the menu is its only control. */
    navLabel?: string;
}

export function AdminSidebar({
    variant = "demo",
    shopName = shop.name,
    navLabel = adminString("Nav.main"),
}: AdminSidebarProps = {}) {
    const empty = variant === "empty";
    const chips: Partial<Record<HeroPageId, ReactNode>> = empty
        ? {}
        : {
              orders: <RollingNumber beat="s1b-s6" before={num(processingChip.before)} after={num(processingChip.peak)} />,
              returns: num(returnsRequested),
              reviews: num(reviewsPending),
          };
    return (
        <div className="flex h-full w-60 shrink-0 select-none flex-col border-sidebar-border border-e bg-sidebar text-sidebar-foreground max-md:hidden">
            <div className="flex h-13 shrink-0 items-center border-sidebar-border border-b px-4">
                <div className="flex min-w-0 items-center gap-2">
                    <div
                        aria-hidden="true"
                        className="grid size-6 shrink-0 place-items-center rounded-md bg-sidebar-primary font-semibold text-micro text-sidebar-primary-foreground"
                    >
                        {empty ? <HeroIcon name="store" className="size-3.5" /> : [...shop.name][0]}
                    </div>
                    <span className="truncate font-semibold text-foreground text-ui">{shopName}</span>
                </div>
            </div>

            <nav aria-label={navLabel} className="hx-nav-scroll min-h-0 flex-1 px-2 py-3">
                <ul className="flex flex-col">
                    {NAV_TOP.map((link, index) => (
                        <li key={link.id} className={index > 0 ? "mt-px" : undefined}>
                            <button
                                type="button"
                                data-nav={link.id}
                                aria-current={link.id === "dashboard" ? "page" : undefined}
                                className="hx-nav px-2"
                            >
                                <HeroIcon name={link.icon} className="hx-nav-icon" />
                                <span className="truncate">{adminString(`Nav.${link.id}`)}</span>
                            </button>
                        </li>
                    ))}
                    {NAV_GROUPS.map((group) => (
                        <li key={group.id} className="hx-nav-group mt-1.5" data-open="">
                            <button type="button" data-nav-group={group.id} aria-expanded="true" className="hx-nav px-2">
                                <HeroIcon name={group.icon} className="hx-nav-icon" />
                                <span className="min-w-0 flex-1 truncate">{adminString(`Nav.${group.id}`)}</span>
                                <HeroIcon name="chevronDown" className="hx-nav-chevron" />
                            </button>
                            <ul className="hx-nav-panel">
                                {group.children.map((id) => (
                                    <li key={id}>
                                        <button type="button" data-nav={id} className="hx-nav hx-nav-sub">
                                            <span className="min-w-0 flex-1 truncate">{adminString(`Nav.${id}`)}</span>
                                            {chips[id] !== undefined && <CountChip>{chips[id]}</CountChip>}
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        </li>
                    ))}
                </ul>
            </nav>

            <div className="shrink-0 border-sidebar-border border-t px-2 py-2">
                <button type="button" data-nav="settings" className="hx-nav px-2">
                    <HeroIcon name="settings" className="hx-nav-icon" />
                    <span className="truncate">{adminString("Nav.settings")}</span>
                </button>
            </div>
        </div>
    );
}
