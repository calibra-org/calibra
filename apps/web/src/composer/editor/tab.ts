"use client";

import type { Locale } from "@raayti/shared/i18n";
import { createTabController, type TabController, titleValue } from "@raayti/shared/tab";
import { useTranslations } from "next-intl";
import { useEffect, useRef } from "react";

import { useEditor } from "./state/context";

const SOURCE = Symbol("editor");
/** Autosave takes a second or two; a step still unsaved after this long deserves the dot. */
const UNSAVED_AFTER_MS = 5_000;

/**
 * The editor's browser tab: the page being designed («طراحی: صفحهٔ اصلی · ولتا»), and a warning when
 * the work is not being kept (a save that fails, or someone else who took over).
 */
export function useEditorTab(contentLocale: Locale): void {
    const t = useTranslations("composer");
    const page = useEditor((s) => s.page);
    const contentTitle = useEditor((s) =>
        s.pageTarget ? s.pageTarget.meta.title[contentLocale]?.trim() || s.pageTarget.meta.title.fa : null,
    );
    const onContentPage = useEditor((s) => s.pageTarget !== null);
    const saveState = useEditor((s) => s.saveState);
    const lost = useEditor((s) => s.lock.lost);
    const tab = useRef<TabController | null>(null);

    useEffect(() => {
        const controller = createTabController();
        tab.current = controller;
        return () => controller.dispose();
    }, []);

    const fixed = t(`pages.${page}`);
    const open = onContentPage ? titleValue(contentTitle || t("pages.content"), contentLocale) : fixed;
    const title = t("shell.tab", { page: open });
    useEffect(() => tab.current?.setPage(SOURCE, title), [title]);

    let problem: string | null = null;
    if (lost) problem = t("shell.tabStopped");
    else if (saveState === "error") problem = t("shell.tabNotSaved");
    useEffect(() => tab.current?.setProblem(SOURCE, problem), [problem]);

    const unsaved = saveState !== "saved";
    useEffect(() => {
        if (!unsaved) {
            tab.current?.setUnsaved(SOURCE, false);
            return;
        }
        const timer = window.setTimeout(() => tab.current?.setUnsaved(SOURCE, true), UNSAVED_AFTER_MS);
        return () => window.clearTimeout(timer);
    }, [unsaved]);
}
