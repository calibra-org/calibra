"use client";

import { type ComponentType, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { type HeroPageId, isHeroPageId, type LazyHeroPageId } from "./nav";
import type { HeroNotification } from "./pages/notifications";
import { loadNotifications, loadPage } from "./pages/registry";

type Bell = {
    Popover: (typeof import("./pages/notifications"))["default"];
    items: readonly HeroNotification[];
    anchor: HTMLElement;
    closing: boolean;
};

/** The popover's exit (`stage.css` `.hx-popover`). */
const POPOVER_EXIT_MS = 150;

/** The story steps at which the order sheet is open (from 1024 up). */
const SHEET_STEPS = new Set(["s4", "s5", "s5b", "s5c", "s5d", "s6", "end"]);
/** The steps after #1048 has arrived (its toast, row and notification exist). */
const ORDER_STEPS = new Set(["s1", "s1b", "s2", "s3", "s3b", ...SHEET_STEPS]);

/**
 * The hero admin's page switcher, a client island the size of a few listeners. The sidebar is server
 * markup (`admin-sidebar.tsx`); this listens on the frame root:
 *
 * - a click on a row (`[data-nav]`) moves `aria-current` at once (the admin lights the clicked link
 *   before its route lands, too), fetches that page's chunk and, once it is in, sets `data-page` on
 *   the root (`stage.css` hides the dashboard) and renders the page into its slot. The previous view
 *   stays until then, so nothing flashes. «داشبورد» brings the server-rendered dashboard back.
 * - a click on a group trigger (`[data-nav-group]`) folds or opens the group.
 * - hovering or focusing a row prefetches its chunk, so the click usually finds it loaded.
 *
 * - the story's overlays behave like the admin's: the order sheet closes with its ✕, a click on the
 *   scrim or Escape (`data-sheet="closed"` on the root slides it out), and the #1048 row (or its
 *   toast, or its notification) opens it again (`data-sheet="open"`); the toast's ✕ dismisses it
 *   (`data-toast="closed"`); the bell opens the notifications popover (its own chunk), whose rows
 *   open what they name and whose «خواندن همه» clears the bell's dot (`data-bell-read`).
 *
 * Every page but the dashboard is its own chunk (`pages/registry.ts`): the landing's first load
 * carries this island only. The first page change tells the story to stop (`hero:explore`, heard by
 * `hero-control.tsx`) and marks the frame `data-explored`, which keeps the story's overlays away;
 * a replay (`hero:replay`, from the director) brings the dashboard back first.
 */
export function HeroNav() {
    const slot = useRef<HTMLDivElement>(null);
    const [view, setView] = useState<{ id: LazyHeroPageId; Page: ComponentType } | null>(null);
    const [bell, setBell] = useState<Bell | null>(null);
    const [unread, setUnread] = useState<ReadonlySet<string>>(new Set());
    const actions = useRef<{ pick: (item: HeroNotification) => void; markAll: () => void } | null>(null);

    useEffect(() => {
        const root = slot.current?.closest<HTMLElement>("[data-hero]");
        if (root === null || root === undefined) return;
        let wanted: HeroPageId = "dashboard";

        const mark = (id: HeroPageId) => {
            for (const row of root.querySelectorAll<HTMLElement>("[data-nav]")) {
                if (row.dataset.nav === id) row.setAttribute("aria-current", "page");
                else row.removeAttribute("aria-current");
            }
        };

        const go = (id: HeroPageId) => {
            wanted = id;
            mark(id);
            if (id === "dashboard") {
                delete root.dataset.page;
                setView(null);
                return;
            }
            if (root.dataset.explored === undefined) {
                root.dataset.explored = "";
                root.dispatchEvent(new Event("hero:explore"));
            }
            void loadPage(id).then(
                (Page) => {
                    if (wanted !== id) return;
                    root.dataset.page = id;
                    setView({ id, Page });
                },
                () => {
                    if (wanted === id)
                        mark(
                            root.dataset.page !== undefined && isHeroPageId(root.dataset.page) ? root.dataset.page : "dashboard",
                        );
                },
            );
        };

        const step = () => root.dataset.step ?? "";
        const sheetShown = () =>
            root.dataset.sheet === "open" ||
            (root.dataset.sheet !== "closed" &&
                root.dataset.explored === undefined &&
                SHEET_STEPS.has(step()) &&
                matchMedia("(width >= 1024px)").matches);
        const orderArrived = () => root.dataset.explored === undefined && ORDER_STEPS.has(step());
        const openSheet = () => {
            if (!orderArrived()) return;
            root.dataset.sheet = "open";
            root.dataset.toast = "closed";
        };
        const closeSheet = () => {
            root.dataset.sheet = "closed";
        };

        let bellOpen = false;
        let bellItems: readonly HeroNotification[] = [];
        let unreadNow = new Set<string>();
        const syncUnread = (next: Set<string>) => {
            unreadNow = next;
            setUnread(new Set(next));
            if (next.size === 0) root.dataset.bellRead = "";
        };
        let exitTimer: ReturnType<typeof setTimeout> | undefined;
        const closeBell = () => {
            if (!bellOpen) return;
            bellOpen = false;
            delete root.dataset.bellOpen;
            setBell((current) => (current === null ? null : { ...current, closing: true }));
            clearTimeout(exitTimer);
            exitTimer = setTimeout(() => setBell((current) => (current?.closing === true ? null : current)), POPOVER_EXIT_MS);
        };
        const openBell = () => {
            const anchor = root.querySelector<HTMLElement>("[data-bell]");
            if (anchor === null) return;
            bellOpen = true;
            clearTimeout(exitTimer);
            root.dataset.bellOpen = "";
            void loadNotifications().then(
                (module) => {
                    if (!bellOpen) return;
                    const items = module.NOTIFICATIONS.filter((item) => item.id !== "order-1048" || orderArrived());
                    if (root.dataset.bellRead === undefined && unreadNow.size === 0 && root.dataset.bellSeeded === undefined) {
                        root.dataset.bellSeeded = "";
                        syncUnread(new Set(module.INITIALLY_UNREAD.filter((id) => items.some((item) => item.id === id))));
                    }
                    bellItems = items;
                    setBell({ Popover: module.default, items, anchor, closing: false });
                },
                () => {
                    bellOpen = false;
                    delete root.dataset.bellOpen;
                },
            );
        };
        actions.current = {
            pick: (item) => {
                const next = new Set(unreadNow);
                next.delete(item.id);
                syncUnread(next);
                closeBell();
                if (item.opens === "sheet") openSheet();
                else go(item.opens);
            },
            markAll: () => syncUnread(new Set()),
        };

        const onKey = (event: KeyboardEvent) => {
            if (event.key !== "Escape") return;
            if (bellOpen) closeBell();
            else if (sheetShown()) closeSheet();
        };

        const onClick = (event: MouseEvent) => {
            const target = event.target as Element;
            if (bellOpen && target.closest("[data-bell-popover]") === null && target.closest("[data-bell]") === null) closeBell();
            if (target.closest("[data-bell-popover]") !== null) {
                const pick = target.closest<HTMLElement>("[data-bell-pick]")?.dataset.bellPick;
                const item = bellItems.find((entry) => entry.id === pick);
                if (item !== undefined) actions.current?.pick(item);
                else if (target.closest("[data-bell-mark-all]") !== null) actions.current?.markAll();
                return;
            }
            if (target.closest("[data-bell]") !== null) {
                if (bellOpen) closeBell();
                else openBell();
                return;
            }
            if (target.closest("[data-sheet-close]") !== null || target.closest(".hx-scrim") !== null) {
                closeSheet();
                return;
            }
            if (target.closest("[data-toast-close]") !== null) {
                root.dataset.toast = "closed";
                return;
            }
            if (target.closest("[data-toast-open]") !== null || target.closest("[data-sheet-open]") !== null) {
                openSheet();
                return;
            }
            const row = target.closest<HTMLElement>("[data-nav]");
            if (row !== null && root.contains(row)) {
                if (isHeroPageId(row.dataset.nav)) go(row.dataset.nav);
                return;
            }
            const trigger = target.closest<HTMLElement>("[data-nav-group]");
            const group = trigger?.parentElement;
            if (trigger === null || trigger === undefined || group === null || group === undefined) return;
            const open = group.dataset.open !== undefined;
            if (open) delete group.dataset.open;
            else group.dataset.open = "";
            trigger.setAttribute("aria-expanded", String(!open));
        };

        const onIntent = (event: Event) => {
            if ((event.target as Element).closest?.("[data-bell]")) void loadNotifications().catch(() => undefined);
            const id = (event.target as Element).closest?.<HTMLElement>("[data-nav]")?.dataset.nav;
            if (isHeroPageId(id) && id !== "dashboard") void loadPage(id).catch(() => undefined);
        };

        const onReplay = () => {
            delete root.dataset.explored;
            delete root.dataset.sheet;
            delete root.dataset.toast;
            delete root.dataset.bellRead;
            delete root.dataset.bellSeeded;
            syncUnread(new Set());
            delete root.dataset.bellRead;
            closeBell();
            go("dashboard");
        };

        root.addEventListener("click", onClick);
        root.addEventListener("pointerover", onIntent);
        root.addEventListener("focusin", onIntent);
        root.addEventListener("hero:replay", onReplay);
        document.addEventListener("keydown", onKey);
        return () => {
            document.removeEventListener("keydown", onKey);
            clearTimeout(exitTimer);
            root.removeEventListener("click", onClick);
            root.removeEventListener("pointerover", onIntent);
            root.removeEventListener("focusin", onIntent);
            root.removeEventListener("hero:replay", onReplay);
        };
    }, []);

    return (
        <div ref={slot} className="hx-page-slot relative min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background">
            {view === null ? null : <view.Page key={view.id} />}
            {bell === null
                ? null
                : createPortal(<bell.Popover items={bell.items} unread={unread} closing={bell.closing} />, bell.anchor)}
        </div>
    );
}
