"use client";

import { useTranslations } from "next-intl";
import { createContext, type ReactNode, use, useState } from "react";
import { createPortal } from "react-dom";

import { PageHeader } from "#/components/PageHeader";
import { Skeleton } from "#/components/ui/skeleton";
import { usePathname } from "#/lib/i18n/navigation";
import { AiSectionTabs } from "#/views/ai/ai-section-tabs";

/** The AI section's four tab pages. The approval detail is a drill-in with its own header, outside the chrome. */
export type AiSection = "connections" | "activity" | "approvals" | "policy";

/** Which tab a pathname belongs to (`/<shop>/ai`, `/<shop>/ai/activity`, …). */
export function aiSectionFor(pathname: string): AiSection {
    if (/\/ai\/activity(\/|$)/.test(pathname)) return "activity";
    if (/\/ai\/approvals(\/|$)/.test(pathname)) return "approvals";
    if (/\/ai\/policy(\/|$)/.test(pathname)) return "policy";
    return "connections";
}

const HeaderSlot = createContext<HTMLElement | null>(null);

/**
 * The AI section's persistent chrome, rendered by the `(tabs)` layout: the section title, a subtitle
 * for the open tab, the link tabs, then the tab's content — the only part the section's
 * `loading.tsx` replaces, so a tab switch never blanks the header or the tabs (the analytics
 * section's pattern). Each tab puts its own header buttons in through {@link AiHeaderActions}.
 */
export function AiSectionChrome({ children }: { children: ReactNode }) {
    const t = useTranslations("ai.common.section");
    const section = aiSectionFor(usePathname());
    const [slot, setSlot] = useState<HTMLElement | null>(null);

    return (
        <div className="flex flex-col gap-6">
            <PageHeader
                title={t("title")}
                subtitle={t(`subtitles.${section}`)}
                primaryAction={<div ref={setSlot} className="flex items-center gap-2 empty:hidden" />}
            />
            <AiSectionTabs />
            <HeaderSlot value={slot}>{children}</HeaderSlot>
        </div>
    );
}

/**
 * A tab's header buttons (overflow menu, secondary actions, then the one primary, in that order),
 * placed in the section header's action row. Renders nothing until the header has mounted.
 */
export function AiHeaderActions({ children }: { children: ReactNode }) {
    const slot = use(HeaderSlot);
    return slot === null ? null : createPortal(children, slot);
}

const ROWS = ["1", "2", "3", "4", "5", "6", "7", "8"];

/** A tab's content while it loads: the shape of the tab being opened, below the header and tabs that stay. */
export function AiSectionBodySkeleton({ section }: { section: AiSection }) {
    if (section === "policy") {
        return (
            <div className="flex flex-col gap-4" aria-busy="true">
                {["a", "b", "c"].map((k) => (
                    <div key={k} className="flex flex-col gap-4 rounded-lg border border-border bg-card p-4">
                        <Skeleton className="h-4 w-32" />
                        <Skeleton className="h-3 w-64" />
                        <Skeleton className="h-24 w-full" />
                    </div>
                ))}
            </div>
        );
    }
    return (
        <div className="flex flex-col gap-4" aria-busy="true">
            <div className="flex h-8 items-center justify-between gap-2">
                <Skeleton className="h-8 w-48" />
                <Skeleton className="h-8 w-40" />
            </div>
            <div className="overflow-hidden rounded-lg border border-border bg-card">
                <div className="flex h-10 items-center gap-4 border-border-strong border-b bg-inset px-4">
                    {["a", "b", "c", "d", "e"].map((k) => (
                        <Skeleton key={k} className="h-3 flex-1" />
                    ))}
                </div>
                {ROWS.map((r) => (
                    <div key={r} className="flex h-14 items-center gap-4 border-border border-b px-4 last:border-0">
                        <Skeleton className="h-3.5 flex-[2]" />
                        <Skeleton className="h-3.5 flex-[2]" />
                        <Skeleton className="h-3.5 flex-1" />
                        <Skeleton className="h-3.5 flex-1" />
                    </div>
                ))}
            </div>
        </div>
    );
}
