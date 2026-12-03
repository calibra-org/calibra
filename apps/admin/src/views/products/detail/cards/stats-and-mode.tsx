"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { Controller } from "react-hook-form";

import { RecordCard } from "#/components/record/record-card";
import { type RecordStat, RecordStats } from "#/components/record/record-stats";
import { RadioCard, RadioGroup } from "#/components/ui/radio-group";
import { SegmentedControl, SegmentedControlItem } from "#/components/ui/segmented-control";
import { Layers, Package, Users } from "#/icons";
import type { AdminProductDetailView } from "#/lib/adapters/product-detail";
import { formatDate, formatMoney, formatNumber } from "#/lib/format";
import { useProductPerformance } from "#/lib/queries/product-stock";
import { routes } from "#/lib/routes";
import { scopeFilter } from "#/lib/table-view";

import { isSaleLive, saleSchedule, stockAttention, versionPriceRange, versionsStockSummary } from "../product-facts";
import type { ProductDetailFormValues } from "../schema";

import { useProductForm } from "./shared";

/**
 * The stats strip (`docs/detail-pages.md` §2.2 item 1), from the saved product: the price a shopper
 * pays now (and the sale's state), stock (toned; per-version counts on a variable product), the
 * rating linking to its reviews, and units sold in 30 days. Hidden on `/new`.
 */
export function ProductStatsStrip({
    product,
    saved,
    defaultThreshold,
}: {
    product: AdminProductDetailView;
    saved: ProductDetailFormValues;
    defaultThreshold: number;
}) {
    const t = useTranslations("Products.record.stats");
    const locale = useLocale() as Locale;
    const performance = useProductPerformance(product.id, 30);
    const money = (minor: number) => formatMoney(minor, locale);
    const day = (iso: string) => formatDate(iso, locale, { day: "numeric", month: "long" });

    const priceStat = ((): RecordStat => {
        if (saved.type === "variable") {
            const range = versionPriceRange(saved.versions);
            if (range === null) return { label: t("price"), value: t("noPrice"), context: t("versionPrices") };
            if (range.min === range.max) return { label: t("price"), value: money(range.min), context: t("versionPrices") };
            return {
                label: t("price"),
                value: t("priceFrom", { price: money(range.min) }),
                context: t("priceTo", { price: money(range.max) }),
            };
        }
        const schedule = saleSchedule(saved.salePriceMinor, saved.saleStartsAt, saved.saleEndsAt);
        const live = isSaleLive(schedule, saved.saleStartsAt);
        const context = (() => {
            if (schedule.kind === "none") return t("noSale");
            if (schedule.kind === "ended") return t("saleEnded");
            if (!live && saved.saleStartsAt !== null) return t("saleScheduled", { date: day(saved.saleStartsAt) });
            if (saved.saleEndsAt !== null) return t("saleUntil", { date: day(saved.saleEndsAt) });
            return t("saleLive");
        })();
        const current = product.effectivePriceMinor ?? (live ? saved.salePriceMinor : saved.regularPriceMinor);
        return { label: t("price"), value: current === null ? t("noPrice") : money(current), context };
    })();

    const stockStat = ((): RecordStat => {
        if (saved.type === "variable") {
            const summary = versionsStockSummary(saved.versions, defaultThreshold);
            const count = saved.versions.filter((version) => version.status !== "archived").length;
            let context = t("versionsContext", { count });
            if (summary.out > 0) context = t("versionsContextOut", { count, out: summary.out });
            else if (summary.low > 0) context = t("versionsContextLow", { count, low: summary.low });
            return {
                label: t("stock"),
                value: t("units", { count: summary.total }),
                context,
                tone: summary.out > 0 ? "danger" : summary.low > 0 ? "warning" : undefined,
            };
        }
        if (saved.type !== "simple") return { label: t("stock"), value: "—", context: t("untrackedContext") };
        if (!saved.stock.manageStock) return { label: t("stock"), value: t("untracked"), context: t("untrackedContext") };
        const attention = stockAttention(saved.stock, defaultThreshold);
        return {
            label: t("stock"),
            value: t("units", { count: saved.stock.quantity }),
            context: t("simpleContext", { threshold: saved.stock.lowStockThreshold ?? defaultThreshold }),
            tone: attention === "out" ? "danger" : attention === "low" ? "warning" : undefined,
        };
    })();

    const ratingStat: RecordStat = {
        label: t("rating"),
        value:
            product.ratingAverage === null
                ? t("noRating")
                : `★ ${formatNumber(Math.round(product.ratingAverage * 100) / 100, locale)}`,
        context: t("reviews", { count: product.reviewCount }),
        href: routes.products.reviews.generate(undefined, { filter: [scopeFilter("product_id", product.id)] }),
    };

    const salesStat: RecordStat = performance.isError
        ? { label: t("sales"), value: "—", context: t("salesUnavailable") }
        : {
              label: t("sales"),
              value: t("salesUnits", { count: performance.data?.units ?? 0 }),
              context: t("salesContext", {
                  revenue: money(performance.data?.revenue_minor ?? 0),
                  orders: performance.data?.orders ?? 0,
              }),
          };

    return <RecordStats items={[priceStat, stockStat, ratingStat, salesStat]} isLoading={performance.isPending} />;
}

/**
 * How a new product sells (`docs/detail-pages.md` §2.4): three radio cards at the top of `/new`,
 * «یک نسخه», «چند نسخه», «سایر (گروهی، خارجی)», the last with a pick between the two. Afterwards the
 * type changes from the status card.
 */
export function NewModeCard() {
    const t = useTranslations("Products.record.newMode");
    const tType = useTranslations("Products.record.meta.type");
    const { control } = useProductForm();
    return (
        <Controller
            control={control}
            name="type"
            render={({ field }) => {
                const mode = field.value === "grouped" || field.value === "external" ? "other" : field.value;
                return (
                    <RecordCard title={t("title")}>
                        <RadioGroup
                            value={mode}
                            onValueChange={(next) => field.onChange(next === "other" ? "grouped" : next)}
                            aria-label={t("title")}
                            className="grid gap-2 sm:grid-cols-3"
                        >
                            {(
                                [
                                    ["simple", Package],
                                    ["variable", Layers],
                                    ["other", Users],
                                ] as const
                            ).map(([value, Icon]) => (
                                <RadioCard key={value} value={value}>
                                    <span className="flex flex-col gap-1">
                                        <span className="flex items-center gap-1.5 font-medium text-foreground text-ui">
                                            <Icon className="size-4 text-muted-foreground" aria-hidden="true" />
                                            {t(`${value}.title`)}
                                        </span>
                                        <span className="text-meta text-muted-foreground">{t(`${value}.body`)}</span>
                                    </span>
                                </RadioCard>
                            ))}
                        </RadioGroup>
                        {mode === "other" && (
                            <SegmentedControl
                                aria-label={t("otherType")}
                                value={field.value as "grouped" | "external"}
                                onValueChange={(next) => field.onChange(next)}
                                size="md"
                                className="self-start"
                            >
                                <SegmentedControlItem value="grouped">{tType("grouped")}</SegmentedControlItem>
                                <SegmentedControlItem value="external">{tType("external")}</SegmentedControlItem>
                            </SegmentedControl>
                        )}
                    </RecordCard>
                );
            }}
        />
    );
}
