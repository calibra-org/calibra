"use client";

import { PRIMARY_TEXT_LOCALE, SHOP_LOCALES, type TextLocale } from "@raayti/composer";
import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from "react";

/**
 * The editor's multi-language state, kept out of the document store (none of it is undoable):
 *
 * - **Content language** (`useContentLocale`): the ONE language the editor edits and previews. With more
 *   than one shop language (`SHOP_LOCALES`) the top bar's switch sets it; the canvas loads that locale's page and every localized field
 *   binds to it, so the canvas and the forms always speak the same language. It starts in the shop's
 *   primary language (Persian), whatever language the editor's interface speaks.
 * - **Translations** (`useOpenTranslations`): opens the translations view for a section (or the
 *   whole page), optionally on one text. The view itself reads `useTranslationsTarget`.
 *
 * Three contexts so a field that only reads the content language never re-renders when the
 * translations view opens or closes.
 */
export interface ContentLocaleState {
    locale: TextLocale;
    setLocale(locale: TextLocale): void;
    /** The shop's main language (shoppers fall back to it). */
    primary: TextLocale;
    /** The languages the shop serves, primary first. */
    locales: readonly TextLocale[];
}

/** What the translations view shows: one section (`sectionId`) or the whole page (`null`). */
export interface TranslationsTarget {
    sectionId: string | null;
    /** A text to scroll to and focus (`TranslatableText.key`). */
    focus?: string;
    /** Bumped by each open, so asking twice focuses twice. */
    seq: number;
}

type OpenTranslations = (target: Omit<TranslationsTarget, "seq">) => void;

const LocaleContext = createContext<ContentLocaleState | null>(null);
const OpenContext = createContext<OpenTranslations | null>(null);
const TargetContext = createContext<{ target: TranslationsTarget | null; close(): void } | null>(null);

export function EditorI18nProvider({
    initialLocale = PRIMARY_TEXT_LOCALE,
    children,
}: {
    initialLocale?: TextLocale;
    children: ReactNode;
}) {
    const [locale, setLocale] = useState<TextLocale>(initialLocale);
    const [target, setTarget] = useState<TranslationsTarget | null>(null);
    const localeValue = useMemo<ContentLocaleState>(
        () => ({ locale, setLocale, primary: PRIMARY_TEXT_LOCALE, locales: SHOP_LOCALES }),
        [locale],
    );
    const open = useCallback<OpenTranslations>((next) => setTarget({ ...next, seq: Date.now() }), []);
    const targetValue = useMemo(() => ({ target, close: () => setTarget(null) }), [target]);
    return (
        <LocaleContext.Provider value={localeValue}>
            <OpenContext.Provider value={open}>
                <TargetContext.Provider value={targetValue}>{children}</TargetContext.Provider>
            </OpenContext.Provider>
        </LocaleContext.Provider>
    );
}

const FALLBACK_LOCALE: ContentLocaleState = {
    locale: PRIMARY_TEXT_LOCALE,
    setLocale: () => undefined,
    primary: PRIMARY_TEXT_LOCALE,
    locales: SHOP_LOCALES,
};

/** The editor's content language (outside the provider: the primary language, read-only). */
export function useContentLocale(): ContentLocaleState {
    return useContext(LocaleContext) ?? FALLBACK_LOCALE;
}

/** Opens the translations view (a no-op outside the provider). */
export function useOpenTranslations(): OpenTranslations {
    return useContext(OpenContext) ?? noop;
}

const noop: OpenTranslations = () => undefined;

export function useTranslationsTarget(): { target: TranslationsTarget | null; close(): void } {
    return useContext(TargetContext) ?? { target: null, close: () => undefined };
}

/** The languages other than `locale` the shop serves (what "translate into" offers). */
export function otherLocales(state: Pick<ContentLocaleState, "locales">, locale: TextLocale): TextLocale[] {
    return state.locales.filter((candidate) => candidate !== locale);
}
