"use client";

import { createContext, type ReactNode, useContext, useMemo } from "react";

import { type ContentLocale, contentDirection, DEFAULT_MAIN_LOCALE } from "./content-locale";

export interface EditingLocaleValue {
    /** The language every localized field on screen reads and writes. */
    editingLocale: ContentLocale;
    /** The shop's main language: required fields live in it, every other language falls back to it. */
    mainLocale: ContentLocale;
    /** Whether the form edits the main language (required checks apply only then). */
    isMainLocale: boolean;
    /** `rtl` / `ltr` for the editing language, for fields and previews of its text. */
    direction: "rtl" | "ltr";
}

function valueFor(mainLocale: ContentLocale, editingLocale: ContentLocale): EditingLocaleValue {
    return {
        editingLocale,
        mainLocale,
        isMainLocale: editingLocale === mainLocale,
        direction: contentDirection(editingLocale),
    };
}

/**
 * The default is the shop's main language, so a form works with no provider above it. Today
 * nothing mounts a provider: every form edits the main language (`fa`).
 */
const EditingLocaleContext = createContext<EditingLocaleValue>(valueFor(DEFAULT_MAIN_LOCALE, DEFAULT_MAIN_LOCALE));

/**
 * Sets the language the localized fields below it edit. The future «زبان ویرایش» switcher in a
 * record header mounts this around the record's form with the chosen language; the Translations
 * page mounts one per language column. `mainLocale` comes from the shop when the API exposes it.
 */
export function EditingLocaleProvider({
    mainLocale = DEFAULT_MAIN_LOCALE,
    editingLocale = mainLocale,
    children,
}: {
    mainLocale?: ContentLocale;
    editingLocale?: ContentLocale;
    children: ReactNode;
}) {
    const value = useMemo(() => valueFor(mainLocale, editingLocale), [mainLocale, editingLocale]);
    return <EditingLocaleContext.Provider value={value}>{children}</EditingLocaleContext.Provider>;
}

/** The language localized fields edit, and the shop's main language. */
export function useEditingLocale(): EditingLocaleValue {
    return useContext(EditingLocaleContext);
}
