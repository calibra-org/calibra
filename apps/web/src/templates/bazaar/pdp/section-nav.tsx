"use client";

import { type MouseEvent, useEffect, useState } from "react";

import { type SectionNavItem, SectionTabs } from "./section-tabs";

/**
 * The sticky section bar under the header (Introduction · Specifications · Reviews): each item
 * scrolls to its section, and the item of the section in view is underlined (scroll-spy through one
 * IntersectionObserver). Re-tapping the current item scrolls back to its section's start, like a
 * re-tapped tab. Sections need `id` + `scroll-mt-*` so they land below the bar.
 */
export function SectionNav({ items, className }: { items: SectionNavItem[]; className?: string }) {
    const [active, setActive] = useState(items[0]?.id ?? "");

    useEffect(() => {
        const sections = items.map((item) => document.getElementById(item.id)).filter((el): el is HTMLElement => el !== null);
        if (sections.length === 0) return;
        const visible = new Map<string, boolean>();
        const observer = new IntersectionObserver(
            (entries) => {
                for (const entry of entries) visible.set(entry.target.id, entry.isIntersecting);
                const first = items.find((item) => visible.get(item.id));
                if (first) setActive(first.id);
            },
            { rootMargin: "-120px 0px -55% 0px" },
        );
        for (const section of sections) observer.observe(section);
        return () => observer.disconnect();
    }, [items]);

    const onSelect = (event: MouseEvent<HTMLAnchorElement>, id: string) => {
        event.preventDefault();
        setActive(id);
        const target = document.getElementById(id);
        if (target) {
            const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
            target.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
            /** Move keyboard focus with the scroll, so the next Tab continues inside the section. */
            if (!target.hasAttribute("tabindex")) target.tabIndex = -1;
            target.focus({ preventScroll: true });
        }
        window.history.replaceState(null, "", `#${id}`);
    };
    return <SectionTabs items={items} active={active} onSelect={onSelect} className={className} />;
}
