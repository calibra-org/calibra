"use client";

import type { ChangeEvent } from "react";

import { Input, type InputProps } from "#/components/ui/input";
import { Textarea, type TextareaProps } from "#/components/ui/textarea";

import { type LocalizedText, readLocalized, writeLocalized } from "./content-locale";
import { useEditingLocale } from "./editing-locale";

/**
 * `lang` and `dir` for a control that holds text in the editing language. Spread it on a
 * react-hook-form control registered at `` `${name}.${editingLocale}` `` (see {@link localizedName}).
 */
export function useLocalizedControlProps(): { lang: string; dir: "rtl" | "ltr" } {
    const { editingLocale, direction } = useEditingLocale();
    return { lang: editingLocale, dir: direction };
}

/**
 * The react-hook-form path of one language inside a localized form value: `title` + `fa` is
 * `title.fa`. Registering that path writes only that language, so the others the form was seeded
 * with stay exactly as stored.
 */
export function localizedName<Name extends string>(name: Name, locale: string): `${Name}.${string}` {
    return `${name}.${locale}`;
}

interface LocalizedControlProps {
    /** The whole localized value (every stored language). */
    value: LocalizedText | null | undefined;
    /** Receives the whole value with only the editing language changed. */
    onChange: (next: LocalizedText) => void;
}

/**
 * A text input bound to the editing language of a localized value: shows `value[editingLocale]`
 * and writes back `{ ...value, [editingLocale]: text }`, so other languages pass through untouched.
 * Its label never names the language.
 */
export function LocalizedInput({
    value,
    onChange,
    ...props
}: LocalizedControlProps & Omit<InputProps, "value" | "defaultValue" | "onChange">) {
    const { editingLocale } = useEditingLocale();
    const control = useLocalizedControlProps();
    return (
        <Input
            {...control}
            {...props}
            value={readLocalized(value, editingLocale)}
            onChange={(event: ChangeEvent<HTMLInputElement>) =>
                onChange(writeLocalized(value, editingLocale, event.target.value))
            }
        />
    );
}

/** {@link LocalizedInput} for multi-line text. */
export function LocalizedTextarea({
    value,
    onChange,
    ...props
}: LocalizedControlProps & Omit<TextareaProps, "value" | "defaultValue" | "onChange">) {
    const { editingLocale } = useEditingLocale();
    const control = useLocalizedControlProps();
    return (
        <Textarea
            {...control}
            {...props}
            value={readLocalized(value, editingLocale)}
            onChange={(event: ChangeEvent<HTMLTextAreaElement>) =>
                onChange(writeLocalized(value, editingLocale, event.target.value))
            }
        />
    );
}
