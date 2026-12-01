"use client";

import {
    applyText,
    findSection,
    type LocalizedValue,
    missingLocales,
    pageView,
    type SectionInstance,
    type TextLocale,
    textIn,
    translatableTexts,
    type TranslatableText,
} from "@calibra/composer";
import { ArrowLeftRight, CheckCircle2, Languages } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { formatNumber } from "#/lib/format";

import { useSectionName } from "../a11y/labels";
import { useEditor, useEditorStore } from "../state/context";
import { useSectionCommands } from "../toolbar/use-section-commands";
import { cn, FOCUS_RING, Sheet } from "../ui";

import { otherLocales, type TranslationsTarget, useContentLocale, useOpenTranslations, useTranslationsTarget } from "./context";
import { useTextLabel } from "./describe";
import { type TranslationGroup, translationGroups, translationProgress } from "./groups";
import { LocalizedInput } from "./localized-input";
import { dirOf, type LocalizedRule, sameLocalized } from "./model";

/**
 * The translations view: every translatable text of a section (or of the whole page, footer
 * included) as one list, the source language beside the language being written, each column in its
 * own direction. The settings forms edit one language; this is where the others live.
 *
 * A bottom sheet on a phone-sized editor, a centred dialog from `md`. Source = the editor's
 * content language; "into" = another language the shop serves (a swap button flips them). Each row
 * writes through the same `setting` command the form uses (validated, undoable, autosaved), and
 * rows are memoized on their own text, so typing in one never re-renders the list.
 */
export function TranslationsView() {
    const t = useTranslations("composer.editor.i18n");
    const { target, close } = useTranslationsTarget();
    const [shown, setShown] = useState<TranslationsTarget | null>(target);
    if (target && target !== shown) setShown(target);
    return (
        <Sheet
            open={target !== null}
            onOpenChange={(open) => !open && close()}
            onOpenChangeComplete={(open) => !open && setShown(null)}
            title={t("title")}
            side="bottom"
            size="lg"
            detent="full"
            scrollArea
        >
            {shown ? <TranslationsBody key={`${shown.sectionId ?? "page"}`} target={shown} /> : null}
        </Sheet>
    );
}

/** The groups in scope: one section, or every section the page shows (its zones in order, the footer last). */
function useGroups(sectionId: string | null): TranslationGroup[] {
    const manifest = useEditor((s) => s.manifest);
    const section = useEditor((s) => (sectionId ? (findSection(s.doc, s.page, sectionId)?.section ?? null) : null));
    const view = useEditor((s) => (sectionId ? null : (pageView(s.doc, s.page) ?? null)));
    const page = useEditor((s) => s.page);
    return useMemo(() => {
        const sections: SectionInstance[] = [];
        if (section) sections.push(section);
        else if (view) {
            for (const zone of manifest.pages[page]?.zones ?? []) sections.push(...(view.zones[zone.key] ?? []));
        }
        return translationGroups(manifest, sections);
    }, [manifest, section, view, page]);
}

function TranslationsBody({ target }: { target: TranslationsTarget }) {
    const t = useTranslations("composer.editor.i18n");
    const tHistory = useTranslations("composer.editor.history");
    const content = useContentLocale();
    const store = useEditorStore();
    const commands = useSectionCommands();
    const nameOf = useSectionName();
    const writable = useEditor((s) => s.lock.held && !s.lock.lost);
    const groups = useGroups(target.sectionId);
    const [into, setInto] = useState<TextLocale>(() => otherLocales(content, content.locale)[0] ?? content.locale);
    const source: TextLocale = into === content.locale ? (otherLocales(content, into)[0] ?? content.primary) : content.locale;
    const listRef = useRef<HTMLDivElement>(null);

    const write = useCallback(
        (sectionId: string, text: TranslatableText, locale: TextLocale, next: LocalizedValue | null) => {
            const found = findSection(store.getState().doc, store.getState().page, sectionId);
            if (!found) return;
            const value = applyText(found.section.settings, text, locale, textIn(next, locale));
            commands.setting(sectionId, text.field, value, tHistory("translate", { name: nameOf(found.section) }));
        },
        [store, commands, tHistory, nameOf],
    );

    /** Opened on one text: bring it into view and put the caret in it. */
    useEffect(() => {
        if (!target.focus) return;
        const frame = requestAnimationFrame(() => {
            const row = listRef.current?.querySelector<HTMLElement>(`[data-text-key="${CSS.escape(target.focus!)}"]`);
            row?.scrollIntoView({ block: "center" });
            row?.querySelector<HTMLElement>("input, textarea")?.focus();
        });
        return () => cancelAnimationFrame(frame);
    }, [target.focus, target.seq]);

    const all = groups.flatMap((group) => group.texts);
    const { done } = translationProgress(all, source, into);
    const languages = { source: t(`languages.${source}`), into: t(`languages.${into}`) };

    if (all.length === 0) {
        return (
            <div className="flex flex-col items-center gap-2 px-6 py-12 text-center text-body-sm text-muted-foreground">
                <Languages aria-hidden="true" className="size-6" />
                <p>{t("empty")}</p>
            </div>
        );
    }

    return (
        <div ref={listRef} className="flex flex-col pb-6" data-testid="composer-translations">
            <div className="sticky top-0 z-sticky-bar flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-divider bg-surface px-4 py-2.5 md:px-6">
                <div className="flex min-w-0 items-center gap-1.5 text-body-sm font-bold">
                    <span lang={source}>{languages.source}</span>
                    <button
                        type="button"
                        onClick={() => setInto(source)}
                        aria-label={t("swap", { source: languages.into, into: languages.source })}
                        title={t("swap", { source: languages.into, into: languages.source })}
                        className={cn(
                            "grid size-7 place-items-center rounded-full text-muted-foreground hover:bg-muted",
                            FOCUS_RING,
                        )}
                        data-testid="composer-translations-swap"
                    >
                        <ArrowLeftRight aria-hidden="true" className="size-3.5" />
                    </button>
                    <span lang={into}>{languages.into}</span>
                </div>
                <p className="ms-auto flex items-center gap-1 text-caption text-muted-foreground" aria-live="polite">
                    {done === all.length ? <CheckCircle2 aria-hidden="true" className="size-3.5 text-success-ink" /> : null}
                    {t("progress", { done, total: all.length })}
                </p>
            </div>
            {groups.map((group) => (
                <section key={group.section.id} className="flex flex-col" aria-label={nameOf(group.section)}>
                    {target.sectionId === null ? (
                        <h3 className="px-4 pt-4 pb-1 text-caption font-bold tracking-wide text-muted-foreground uppercase md:px-6">
                            {nameOf(group.section)}
                        </h3>
                    ) : null}
                    <ul className="flex flex-col divide-y divide-divider">
                        {group.texts.map((text) => (
                            <TranslationRow
                                key={text.key}
                                sectionId={group.section.id}
                                text={text}
                                source={source}
                                into={into}
                                disabled={!writable}
                                onWrite={write}
                            />
                        ))}
                    </ul>
                </section>
            ))}
        </div>
    );
}

/** One text: its name, the source (read-only), the translation (editable in its own direction). */
const TranslationRow = memo(
    function TranslationRow({
        sectionId,
        text,
        source,
        into,
        disabled,
        onWrite,
    }: {
        sectionId: string;
        text: TranslatableText;
        source: TextLocale;
        into: TextLocale;
        disabled: boolean;
        onWrite: (sectionId: string, text: TranslatableText, locale: TextLocale, next: LocalizedValue | null) => void;
    }) {
        const t = useTranslations("composer.editor.i18n");
        const content = useContentLocale();
        const nameOf = useTextLabel();
        const id = `cmp-tr-${sectionId}-${text.key.replace(/[^A-Za-z0-9_-]/g, "-")}`;
        const from = textIn(text.value, source);
        const missing = from !== "" && textIn(text.value, into) === "";
        const rule = useMemo<LocalizedRule>(
            () => ({
                maxLength: text.maxLength,
                multiline: text.multiline,
                maxNewlines: text.maxNewlines,
                required: text.required,
                shape: text.shape,
            }),
            [text.maxLength, text.multiline, text.maxNewlines, text.required, text.shape],
        );
        const onChange = useCallback(
            (next: LocalizedValue | null) => onWrite(sectionId, text, into, next),
            [onWrite, sectionId, text, into],
        );
        return (
            <li
                className="grid grid-cols-1 gap-x-4 gap-y-1.5 px-4 py-3 md:grid-cols-2 md:px-6"
                data-text-key={text.key}
                data-missing={missing || undefined}
            >
                <label
                    htmlFor={id}
                    className="flex items-center gap-1.5 text-caption font-bold text-muted-foreground md:col-span-2"
                >
                    {missing ? <span aria-hidden="true" className="size-1.5 rounded-full bg-accent" /> : null}
                    <span>{nameOf(text, content.locale)}</span>
                    {missing ? <span className="sr-only">{t("rowMissing")}</span> : null}
                </label>
                <p
                    dir={dirOf(source)}
                    lang={source}
                    className={cn(
                        "min-h-10 rounded-control bg-muted/60 px-3 py-2 text-body-sm leading-6 break-words whitespace-pre-line text-foreground",
                        from === "" && "text-muted-foreground italic",
                    )}
                >
                    {from || t("sourceEmpty")}
                </p>
                <LocalizedInput
                    id={id}
                    value={text.value}
                    onChange={onChange}
                    rule={rule}
                    locale={into}
                    disabled={disabled}
                    hideTag
                    rows={text.multiline ? 3 : undefined}
                    placeholder={from ? t("placeholder", { language: t(`languages.${into}`) }) : null}
                    testId="composer-translation-input"
                />
            </li>
        );
    },
    (a, b) =>
        a.sectionId === b.sectionId &&
        a.text.key === b.text.key &&
        sameLocalized(a.text.value, b.text.value) &&
        a.source === b.source &&
        a.into === b.into &&
        a.disabled === b.disabled &&
        a.onWrite === b.onWrite,
);

/** The settings header's "Translations" button: the language glyph and, quietly, how many texts wait. */
export function TranslationsButton({ sectionId, className }: { sectionId: string; className?: string }) {
    const t = useTranslations("composer.editor.i18n");
    const content = useContentLocale();
    const open = useOpenTranslations();
    const uiLocale = useLocale();
    const counts = useEditor((s) => {
        const found = findSection(s.doc, s.page, sectionId);
        if (!found) return "0:0";
        const texts = translatableTexts(s.manifest.sections[found.section.type]?.settings ?? [], found.section.settings);
        const waiting = texts.filter((text) => missingLocales(text.value, content.locales).length > 0).length;
        return `${texts.length}:${waiting}`;
    });
    const [total, waiting] = counts.split(":").map(Number) as [number, number];
    if (total === 0) return null;
    const label = waiting > 0 ? t("openWaiting", { count: waiting }) : t("open");
    return (
        <button
            type="button"
            aria-label={label}
            title={label}
            onClick={() => open({ sectionId })}
            className={cn(
                "relative inline-flex h-8 shrink-0 items-center gap-1 rounded-pill px-2 text-caption font-bold text-muted-foreground hover:bg-muted hover:text-foreground",
                FOCUS_RING,
                className,
            )}
            data-testid="composer-translations-open"
        >
            <Languages aria-hidden="true" className="size-4" />
            {waiting > 0 ? (
                <span className="grid min-w-4 place-items-center rounded-full bg-accent-soft px-1 text-accent-ink tabular-nums">
                    {formatNumber(waiting, uiLocale)}
                </span>
            ) : null}
        </button>
    );
}
