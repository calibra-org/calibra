"use client";

import { shownText, type TextLocale, type TranslatableText } from "@calibra/composer";
import { useLocale, useTranslations } from "next-intl";
import { useCallback } from "react";

import { formatNumber } from "#/lib/format";

import { useLabel } from "../a11y/labels";

/**
 * Names a translatable text the way the merchant reads the form: "Title", "Slide 2 · Alt text",
 * "Column «Help» · Link 3". Parent names are shown in the editor's content language (falling back
 * like the shop does), numbers in the interface's digits.
 */
export function useTextLabel(): (text: TranslatableText, contentLocale: TextLocale) => string {
    const t = useTranslations("composer.editor.i18n.parts");
    const label = useLabel();
    const uiLocale = useLocale();
    return useCallback(
        (text: TranslatableText, contentLocale: TextLocale) => {
            const n = (index: number | undefined) => formatNumber((index ?? 0) + 1, uiLocale);
            const column = () => {
                const name = shownText(text.parentName, contentLocale);
                return name ? t("columnNamed", { name }) : t("column", { n: n(text.index) });
            };
            switch (text.part) {
                case "text":
                    return label(text.fieldLabel);
                case "slide_alt":
                case "slide_title":
                case "slide_subtitle":
                case "slide_cta":
                    return t("item", { parent: t("slide", { n: n(text.index) }), part: t(text.part) });
                case "item_title":
                case "item_body":
                    return t("item", { parent: t("promise", { n: n(text.index) }), part: t(text.part) });
                case "column_title":
                    return t("item", { parent: column(), part: t("column_title") });
                case "link_label":
                    return t("item", { parent: column(), part: t("link", { n: n(text.linkIndex) }) });
                case "faq_question":
                case "faq_answer":
                    return t("item", { parent: t("question", { n: n(text.index) }), part: t(text.part) });
            }
        },
        [t, label, uiLocale],
    );
}
