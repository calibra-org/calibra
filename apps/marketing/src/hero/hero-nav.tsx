"use client";

import { type ComponentType, useEffect, useRef, useState } from "react";

import { type HeroPageId, isHeroPageId, type LazyHeroPageId } from "./nav";
import { loadPage } from "./pages/registry";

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
 * Every page but the dashboard is its own chunk (`pages/registry.ts`): the landing's first load
 * carries this island only. The first page change tells the story to stop (`hero:explore`, heard by
 * `hero-control.tsx`) and marks the frame `data-explored`, which keeps the story's overlays away;
 * a replay (`hero:replay`, from the director) brings the dashboard back first.
 */
export function HeroNav() {
    const slot = useRef<HTMLDivElement>(null);
    const [view, setView] = useState<{ id: LazyHeroPageId; Page: ComponentType } | null>(null);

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

        const onClick = (event: MouseEvent) => {
            const target = event.target as Element;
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
            const id = (event.target as Element).closest?.<HTMLElement>("[data-nav]")?.dataset.nav;
            if (isHeroPageId(id) && id !== "dashboard") void loadPage(id).catch(() => undefined);
        };

        const onReplay = () => {
            delete root.dataset.explored;
            go("dashboard");
        };

        root.addEventListener("click", onClick);
        root.addEventListener("pointerover", onIntent);
        root.addEventListener("focusin", onIntent);
        root.addEventListener("hero:replay", onReplay);
        return () => {
            root.removeEventListener("click", onClick);
            root.removeEventListener("pointerover", onIntent);
            root.removeEventListener("focusin", onIntent);
            root.removeEventListener("hero:replay", onReplay);
        };
    }, []);

    return (
        <div ref={slot} className="hx-page-slot relative min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background">
            {view === null ? null : <view.Page key={view.id} />}
        </div>
    );
}
