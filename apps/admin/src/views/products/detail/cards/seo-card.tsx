"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { type Control, useFormState, useWatch } from "react-hook-form";

import { useEditingLocale } from "#/components/localized";
import { Disclosure } from "#/components/record/disclosure";
import { Field, fieldDescribedBy } from "#/components/record/field";
import { RecordCard } from "#/components/record/record-card";
import { HelperTooltip } from "#/components/ui/helper-tooltip";
import { Input } from "#/components/ui/input";
import { snippetTitle, shopHost } from "#/lib/pages/page-helpers";
import { useSlugAvailability } from "#/lib/products/queries";
import { useShopInfo } from "#/lib/shop/shop-info-context";

import type { ProductDetailFormValues } from "../schema";

import { useErrorText, useProductForm } from "./shared";

/** How long the slug must sit still before it is checked against the other products. */
const SLUG_CHECK_DELAY_MS = 350;

/** `value`, once it has stopped changing for `delay` ms. */
function useSettled<T>(value: T, delay: number): T {
    const [settled, setSettled] = useState(value);
    useEffect(() => {
        const timer = window.setTimeout(() => setSettled(value), delay);
        return () => window.clearTimeout(timer);
    }, [value, delay]);
    return settled;
}

/** The slug check's state: unchanged (the saved slug), checking, taken or free. */
export type ProductSlugState = "unchanged" | "empty" | "checking" | "taken" | "available";

/**
 * Whether the typed slug is free (`GET products/check-slug`, debounced, this product excluded). The
 * page reads it for the disabled Save's reason and the card for the hint; both share one query.
 */
export function useProductSlugState(control: Control<ProductDetailFormValues>, productId: number | null): ProductSlugState {
    const slug = (useWatch({ control, name: "slug" }) ?? "").trim();
    const { defaultValues } = useFormState({ control, name: "slug" });
    const saved = (defaultValues?.slug ?? "").trim();
    const settled = useSettled(slug, SLUG_CHECK_DELAY_MS);
    const { editingLocale } = useEditingLocale();
    const unchanged = productId !== null && slug === saved;
    const check = useSlugAvailability({
        slug: unchanged || settled !== slug ? null : settled,
        locale: editingLocale as Locale,
        excludeId: productId ?? undefined,
    });
    if (slug === "") return "empty";
    if (unchanged) return "unchanged";
    if (settled !== slug || check.isFetching || check.data === undefined) return "checking";
    return check.data ? "available" : "taken";
}

/** Plain text of the description (HTML stripped, whitespace folded), cut to 160 characters. */
export function snippetDescription(shortDescription: string | null, description: string | null): string {
    const source = (shortDescription ?? "").trim() || (description ?? "");
    const text = source
        .replace(/<[^>]*>/g, " ")
        .replace(/&nbsp;/g, " ")
        .replace(/\s+/g, " ")
        .trim();
    return text.length > 160 ? `${text.slice(0, 159).trimEnd()}…` : text;
}

/**
 * «سئو و نشانی» (`docs/detail-pages.md` §2.2 item 7): a search-result snippet built the way the
 * storefront's `generateMetadata` builds it (the name, `shop/product/<slug>`, the short description
 * or else the description cut to 160 characters), and the slug behind «نشانی (slug)». The slug input
 * is `dir="auto"` in the UI font, so a Persian slug is never scrambled.
 */
export function SeoCard({
    productId,
    slugState,
    onSlugEdit,
}: {
    productId: number | null;
    slugState: ProductSlugState;
    onSlugEdit: () => void;
}) {
    const t = useTranslations("Products.record.seo");
    const tErrors = useTranslations("Products.record.errors");
    const errorText = useErrorText();
    const shop = useShopInfo();
    const { control, register } = useProductForm();
    const [name, slug, shortDescription, description] = useWatch({
        control,
        name: ["name", "slug", "shortDescription", "description"],
    });
    const { errors } = useFormState({ control, name: ["slug"] });
    const host = shopHost(shop?.storefrontUrl ?? null);
    const tRecord = useTranslations("Products.record");
    const title = snippetTitle("", name, shop?.name ?? null) || tRecord("untitled");
    const text = snippetDescription(shortDescription, description);

    const slugError = errorText(errors.slug?.message) ?? (slugState === "taken" ? tErrors("slug_taken") : undefined);
    const slugHint = (() => {
        if (slugState === "checking") return tErrors("slugChecking");
        if (slugState === "available") return t("slugAvailable");
        return productId === null ? undefined : t("slugHint");
    })();

    return (
        <RecordCard title={t("title")} description={t("overridesDeferred")}>
            <figure aria-label={t("description")} className="flex flex-col gap-1 rounded-md bg-inset p-3">
                {/**
                 * The address reads left to right but lines up with the title and text on the page's
                 * side (`text-end` of an LTR line is the right edge). The slug is its own `<bdi>`, so a
                 * Persian slug keeps its word order instead of being laid out left to right.
                 */}
                <p dir="ltr" className="truncate text-end text-meta text-muted-foreground">
                    {host || "…"}/product/<bdi>{slug || "…"}</bdi>
                </p>
                <span className="truncate font-medium text-body text-link" dir="auto">
                    {title}
                </span>
                <p className="line-clamp-2 text-meta text-muted-foreground" dir="auto">
                    {text === "" ? t("noDescription") : text}
                </p>
            </figure>
            <Disclosure
                label={t("slug")}
                defaultOpen={productId === null || slugError !== undefined}
                summary={<bdi className="font-normal">{slug}</bdi>}
            >
                <Field
                    label={t("address")}
                    htmlFor="slug"
                    required
                    error={slugError}
                    hint={slugHint}
                    labelAddon={<HelperTooltip>{t("slugTip")}</HelperTooltip>}
                >
                    <Input
                        id="slug"
                        dir="auto"
                        aria-invalid={slugError !== undefined}
                        aria-describedby={fieldDescribedBy("slug", { error: slugError, hint: slugHint })}
                        {...register("slug", { onChange: onSlugEdit })}
                    />
                </Field>
            </Disclosure>
        </RecordCard>
    );
}
