import {
    type SectionInstance,
    type TemplateManifest,
    type TextLocale,
    textIn,
    translatableTexts,
    type TranslatableText,
} from "@calibra/composer";

/**
 * The translations view's data (pure, tested in `groups.test.ts`): the translatable texts of each
 * section in scope, in page order, and how far a translation into one language has come.
 */
export interface TranslationGroup {
    section: SectionInstance;
    texts: TranslatableText[];
}

/** One group per section that has something to translate (sections without texts are left out). */
export function translationGroups(manifest: TemplateManifest, sections: readonly SectionInstance[]): TranslationGroup[] {
    return sections
        .map((section) => ({
            section,
            texts: translatableTexts(manifest.sections[section.type]?.settings ?? [], section.settings),
        }))
        .filter((group) => group.texts.length > 0);
}

/** The texts written in `source` but not yet in `into`. */
export function waitingTexts(texts: readonly TranslatableText[], source: TextLocale, into: TextLocale): TranslatableText[] {
    return texts.filter((text) => textIn(text.value, source) !== "" && textIn(text.value, into) === "");
}

/** "3 of 7 translated": every text counts; one with nothing to translate from counts as done. */
export function translationProgress(
    texts: readonly TranslatableText[],
    source: TextLocale,
    into: TextLocale,
): { done: number; total: number } {
    return { done: texts.length - waitingTexts(texts, source, into).length, total: texts.length };
}
