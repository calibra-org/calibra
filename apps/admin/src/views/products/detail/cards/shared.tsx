"use client";

import { directionFor, type Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useCallback } from "react";
import { useFormContext } from "react-hook-form";

import { useEditingLocale } from "#/components/localized";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/ui/select";

import { PRODUCT_ERROR_KEYS, type ProductDetailFormValues } from "../schema";

/** The product form from context (every card sits under the page's `FormProvider`). */
export function useProductForm() {
    return useFormContext<ProductDetailFormValues>();
}

/**
 * The text fields hold the editing language's text (`docs/localized-content.md`). When it reads in
 * the interface's direction they inherit it; otherwise they take the language's own direction.
 */
export function useContentDir(): "rtl" | "ltr" | undefined {
    const locale = useLocale() as Locale;
    const { direction } = useEditingLocale();
    return directionFor(locale) === direction ? undefined : direction;
}

/** A zod / server message as readable text: the `Products.record.errors` key, never a raw key. */
export function useErrorText(): (message: string | undefined) => string | undefined {
    const t = useTranslations("Products.record.errors");
    return useCallback(
        (message: string | undefined) => {
            if (message === undefined || message === "") return undefined;
            if ((PRODUCT_ERROR_KEYS as readonly string[]).includes(message))
                return t(message as (typeof PRODUCT_ERROR_KEYS)[number]);
            /** A server 422 already speaks the shop's language; anything else is a schema bound we word generically. */
            return /^[a-z_.]+$/.test(message) ? t("invalid") : message;
        },
        [t],
    );
}

/** `register` options that store an empty text input as `null`. */
export const nullableText = { setValueAs: (value: unknown) => (value === "" || value === undefined ? null : value) };

/** A select over a fixed list of string values, labelled through `label(value)`. */
export function EnumSelect<TValue extends string>({
    id,
    value,
    options,
    label,
    onChange,
    disabled,
    "aria-label": ariaLabel,
    className,
}: {
    id?: string;
    value: TValue;
    options: readonly TValue[];
    label: (value: TValue) => string;
    onChange: (next: TValue) => void;
    disabled?: boolean;
    "aria-label"?: string;
    className?: string;
}) {
    return (
        <Select value={value} onValueChange={(next) => onChange(next as TValue)} disabled={disabled}>
            <SelectTrigger id={id} aria-label={ariaLabel} className={className}>
                <SelectValue>{(current) => (typeof current === "string" ? label(current as TValue) : null)}</SelectValue>
            </SelectTrigger>
            <SelectContent>
                {options.map((option) => (
                    <SelectItem key={option} value={option}>
                        {label(option)}
                    </SelectItem>
                ))}
            </SelectContent>
        </Select>
    );
}

/** A select over `{ id, name }` options with a «none» row, storing a numeric id or `null`. */
export function IdSelect({
    id,
    value,
    options,
    noneLabel,
    onChange,
}: {
    id: string;
    value: number | null;
    options: readonly { id: number; name: string }[];
    noneLabel: string;
    onChange: (next: number | null) => void;
}) {
    return (
        <Select
            value={value === null ? "_none" : String(value)}
            onValueChange={(next) => onChange(next === "_none" ? null : Number(next))}
        >
            <SelectTrigger id={id}>
                <SelectValue>
                    {(current) =>
                        current === "_none" || current === null || current === undefined
                            ? noneLabel
                            : (options.find((option) => String(option.id) === String(current))?.name ?? String(current))
                    }
                </SelectValue>
            </SelectTrigger>
            <SelectContent>
                <SelectItem value="_none">{noneLabel}</SelectItem>
                {options.map((option) => (
                    <SelectItem key={option.id} value={String(option.id)}>
                        {option.name}
                    </SelectItem>
                ))}
            </SelectContent>
        </Select>
    );
}
