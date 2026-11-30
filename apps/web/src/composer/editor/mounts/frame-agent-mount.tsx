"use client";

import dynamic from "next/dynamic";

/**
 * Loads the canvas frame agent lazily. Rendered by the bazaar root layout only when the API accepted
 * an editor session for this render (edit mode), so a shopper's page never references the agent's
 * chunk. This file carries no editor code itself, only the dynamic import.
 */
const FrameAgent = dynamic(() => import("../frame-agent"), { ssr: false });

export function FrameAgentMount({ page, locale }: { page: string; locale: string }) {
    return <FrameAgent page={page} locale={locale} />;
}
