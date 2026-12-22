"use client";

import type { Locale } from "@raayti/shared/i18n";
import type { TabJob } from "@raayti/shared/tab";
import { useLocale, useTranslations } from "next-intl";

import { formatPercent } from "#/lib/format";

export interface TabJobInput {
    running: boolean;
    /** 0 to 100. */
    percent: number;
    /** The run's final status once it ended, as the API names it. */
    status: string | null;
    /** What a good end is called: a file is «آماده», an import «انجام شد». */
    done: "done" | "ready";
}

/**
 * An import or export as the browser tab tells it: «۴۰٪» while it runs, in steps of ten so the title
 * does not tick, then how it ended. One the member cancelled has nothing to tell.
 */
export function useTabJobOf({ running, percent, status, done }: TabJobInput): TabJob | null {
    const t = useTranslations("Tab.live");
    const locale = useLocale() as Locale;
    if (running) {
        const step = Math.min(90, Math.floor(percent / 10) * 10);
        return { state: "running", label: step === 0 ? t("running") : formatPercent(step, locale, 0) };
    }
    if (status === "completed" || status === "completed_with_errors") return { state: "done", label: t(done) };
    if (status === "failed") return { state: "failed", label: t("failed") };
    return null;
}
