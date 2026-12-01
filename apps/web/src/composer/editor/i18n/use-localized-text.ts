"use client";

import type { LocalizedValue, TextLocale } from "@calibra/composer";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { useContentLocale } from "./context";
import { dirOf, judgeDraft, type LocalizedProblem, type LocalizedRule, localizedStatus, type LocalizedStatus } from "./model";

/**
 * Binds one localized value to an input in ONE language: the editor's content language, or
 * `locale` (the translations view's target). The input keeps its own draft while it is focused (so
 * a value echoed back by the store never moves the caret), adopts outside changes (undo, the
 * canvas, the other view) when it is not, and resets when the language changes. Every keystroke
 * is judged with the package's rules; only an acceptable value that differs is passed to
 * `onChange` (so an invalid draft is shown with its reason and never sent).
 */
export interface LocalizedTextBinding extends LocalizedStatus {
    locale: TextLocale;
    dir: "rtl" | "ltr";
    draft: string;
    /** The draft's problem (already worded), or `null`. */
    error: string | null;
    problem: LocalizedProblem | null;
    setDraft(next: string): void;
    onFocus(): void;
    onBlur(): void;
}

export function useLocalizedText({
    value,
    onChange,
    rule,
    locale: forced,
}: {
    value: LocalizedValue | null | undefined;
    onChange: (next: LocalizedValue | null) => void;
    rule: LocalizedRule;
    /** Edit this language instead of the content language. */
    locale?: TextLocale;
}): LocalizedTextBinding {
    const t = useTranslations("composer.editor");
    const content = useContentLocale();
    const locale = forced ?? content.locale;
    const status = localizedStatus(value, locale, content.locales, rule);
    const [focused, setFocused] = useState(false);
    const [state, setState] = useState({ draft: status.own, base: status.own, locale, touched: false });
    let current = state;
    if (state.locale !== locale || (state.base !== status.own && !focused)) {
        current = { draft: status.own, base: status.own, locale, touched: false };
        setState(current);
    }
    const judged = judgeDraft(value, locale, current.draft, rule);
    /** "Required" waits for the first keystroke: a new, empty column is not an error yet. */
    const problem = judged.ok || (judged.problem.code === "text_required" && !current.touched) ? null : judged.problem;

    return {
        ...status,
        locale,
        dir: dirOf(locale),
        draft: current.draft,
        problem,
        error: problem ? t(`issues.${problem.code}`, { max: rule.maxLength, min: 0, ...problem.params }) : null,
        setDraft(next) {
            const result = judgeDraft(value, locale, next, rule);
            const base = result.ok ? localizedStatus(result.value, locale, content.locales, rule).own : current.base;
            setState({ draft: next, base, locale, touched: true });
            if (result.ok && result.changed) onChange(result.value);
        },
        onFocus() {
            setFocused(true);
        },
        onBlur() {
            setFocused(false);
        },
    };
}
