"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useId, useState } from "react";
import { Controller, useFormContext, useWatch } from "react-hook-form";

import { SettingRow } from "#/components/record/setting-row";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { SegmentedControl, SegmentedControlItem } from "#/components/ui/segmented-control";
import { Switch } from "#/components/ui/switch";
import { Textarea } from "#/components/ui/textarea";
import { formatNumber } from "#/lib/format";
import {
    type LengthHint,
    readablePagePath,
    shopHost,
    snippetTitle,
    SEO_DESCRIPTION_SOFT_MAX,
    SEO_TITLE_SOFT_MAX,
    seoDescriptionHint,
    seoTitleHint,
} from "#/lib/pages/page-helpers";
import { useShopInfo } from "#/lib/shop/shop-info-context";
import { cn } from "#/lib/utils";

import type { PageSettingsValues } from "./form";

type SeoLocale = "fa" | "en";

const FIELDS = {
    fa: { title: "seoFaTitle", description: "seoFaDescription" },
    en: { title: "seoEnTitle", description: "seoEnDescription" },
} as const;

/** A soft length counter: it turns amber past the guidance, and never blocks saving. */
function Counter({ length, hint, max, locale }: { length: number; hint: LengthHint; max: number; locale: Locale }) {
    const t = useTranslations("Pages.seo");
    return (
        <span className={cn("text-meta tabular-nums", hint === "ok" ? "text-muted-foreground" : "text-warning")}>
            {formatNumber(length, locale)} / {formatNumber(max, locale)}
            {hint !== "ok" ? ` · ${t(`hint.${hint}`)}` : null}
        </span>
    );
}

/**
 * SEO card: the search title and description per language (soft counters, never blocking), a
 * search-result preview, and "Hide from search engines" (`noindex`). English is editable only while
 * the page has an English title, because the API ignores English SEO otherwise.
 */
export function SeoSection({ disabled, errors }: { disabled: boolean; errors: Partial<Record<string, string>> }) {
    const shop = useShopInfo();
    const t = useTranslations("Pages.seo");
    const adminLocale = useLocale() as Locale;
    const { control, register } = useFormContext<PageSettingsValues>();
    const [tab, setTab] = useState<SeoLocale>("fa");
    const values = useWatch({ control });
    const hasEn = (values.titleEn ?? "").trim().length > 0;
    const active: SeoLocale = tab === "en" && hasEn ? "en" : "fa";
    const fields = FIELDS[active];
    const seoTitle = (active === "fa" ? values.seoFaTitle : values.seoEnTitle) ?? "";
    const seoDescription = (active === "fa" ? values.seoFaDescription : values.seoEnDescription) ?? "";
    const pageName = (active === "fa" ? values.titleFa : values.titleEn) ?? "";
    const ids = { title: useId(), description: useId(), noindex: useId() };
    const dir = active === "fa" ? "rtl" : "ltr";

    return (
        <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <SegmentedControl<SeoLocale> value={active} onValueChange={setTab} aria-label={t("language")}>
                    <SegmentedControlItem value="fa">{t("fa")}</SegmentedControlItem>
                    <SegmentedControlItem value="en" disabled={!hasEn}>
                        {t("en")}
                    </SegmentedControlItem>
                </SegmentedControl>
                {!hasEn ? <span className="text-muted-foreground text-meta">{t("enNeedsTitle")}</span> : null}
            </div>

            <div className="grid content-start gap-2">
                <div className="flex items-center justify-between gap-2">
                    <Label htmlFor={ids.title}>{t("title")}</Label>
                    <Counter
                        length={Array.from(seoTitle.trim()).length}
                        hint={seoTitleHint(seoTitle)}
                        max={SEO_TITLE_SOFT_MAX}
                        locale={adminLocale}
                    />
                </div>
                <Input
                    key={`title-${active}`}
                    id={ids.title}
                    dir={dir}
                    lang={active}
                    maxLength={120}
                    disabled={disabled}
                    placeholder={pageName}
                    aria-invalid={errors[fields.title] !== undefined || undefined}
                    {...register(fields.title)}
                />
                {errors[fields.title] !== undefined ? (
                    <span role="alert" className="text-danger text-meta">
                        {errors[fields.title]}
                    </span>
                ) : (
                    <span className="text-muted-foreground text-meta">{t("titleHint")}</span>
                )}
            </div>

            <div className="grid content-start gap-2">
                <div className="flex items-center justify-between gap-2">
                    <Label htmlFor={ids.description}>{t("description")}</Label>
                    <Counter
                        length={Array.from(seoDescription.trim()).length}
                        hint={seoDescriptionHint(seoDescription)}
                        max={SEO_DESCRIPTION_SOFT_MAX}
                        locale={adminLocale}
                    />
                </div>
                <Textarea
                    key={`description-${active}`}
                    id={ids.description}
                    dir={dir}
                    lang={active}
                    rows={3}
                    maxLength={320}
                    disabled={disabled}
                    aria-invalid={errors[fields.description] !== undefined || undefined}
                    {...register(fields.description)}
                />
                {errors[fields.description] !== undefined ? (
                    <span role="alert" className="text-danger text-meta">
                        {errors[fields.description]}
                    </span>
                ) : (
                    <span className="text-muted-foreground text-meta">{t("descriptionHint")}</span>
                )}
            </div>

            <SnippetPreview
                title={snippetTitle(seoTitle, pageName, shop?.name ?? null)}
                description={seoDescription.trim()}
                path={`${shopHost(shop?.storefrontUrl ?? null)}${active === "en" ? "/en" : ""}${readablePagePath(values.slug ?? "")}`}
                dir={dir}
                lang={active}
            />

            <Controller
                control={control}
                name="noindex"
                render={({ field }) => (
                    <SettingRow
                        htmlFor={ids.noindex}
                        label={t("noindex")}
                        hint={t("noindexHint")}
                        className="border-border-subtle border-t pt-4"
                        control={
                            <Switch
                                id={ids.noindex}
                                checked={field.value}
                                disabled={disabled}
                                onCheckedChange={(next) => field.onChange(next)}
                                aria-describedby={`${ids.noindex}-hint`}
                            />
                        }
                    />
                )}
            />
        </div>
    );
}

/**
 * A search-result look-alike: the address line, the blue title and the grey description. It only
 * illustrates; search engines choose what they show.
 */
function SnippetPreview({
    title,
    description,
    path,
    dir,
    lang,
}: {
    title: string;
    description: string;
    path: string;
    dir: "rtl" | "ltr";
    lang: string;
}) {
    const t = useTranslations("Pages.seo");
    const uiLocale = useLocale();
    /** The fallback lines are interface copy: they keep the interface's language and direction inside the preview. */
    const ui = (text: string) => (
        <span dir={uiLocale === "fa" ? "rtl" : "ltr"} lang={uiLocale}>
            {text}
        </span>
    );
    return (
        <figure className="flex flex-col gap-1.5">
            <figcaption className="text-muted-foreground text-meta">{t("preview")}</figcaption>
            <div className="flex flex-col gap-0.5 rounded-md bg-inset px-4 py-3" dir={dir} lang={lang}>
                <span className="block truncate text-muted-foreground text-meta">
                    <bdi dir="ltr">{path}</bdi>
                </span>
                <span className="truncate text-body text-link">{title || ui(t("previewNoTitle"))}</span>
                <span className="line-clamp-2 text-muted-foreground text-ui">{description || ui(t("previewNoDescription"))}</span>
            </div>
        </figure>
    );
}
