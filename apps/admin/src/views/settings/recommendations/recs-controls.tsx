"use client";

import { useTranslations } from "next-intl";
import { useCallback } from "react";

import { ProductPicker } from "#/components/business/product-picker";
import { BrandField, CategoryField, useCategorySource } from "#/components/business/taxonomy-field";
import { useEditingLocale } from "#/components/localized";
import { Field } from "#/components/record/field";
import { QueryErrorState } from "#/components/shared/query-error-state";
import { Button } from "#/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "#/components/ui/card";
import { Skeleton } from "#/components/ui/skeleton";
import { toast } from "#/components/ui/toast";
import { proxyErrorMessage } from "#/lib/queries/api-client";
import {
    type RecsMerchantSettings,
    useRecsCategoryCards,
    useRecsExclusions,
    useUpdateRecsExclusions,
} from "#/lib/queries/recommendations";
import { useSettleMutation } from "#/lib/queries/use-settle-mutation";

import { type Exclusions, exclusionsOf, exclusionsPatch, headlineIn, priceBandState, sameExclusions } from "./recs-controls-lib";
import { recsExplainSheet, recsHeadlineSheet } from "./recs-sheets-definition";

/** The save status line every autosaving card shows (settle-then-persist). */
function SaveState({ debouncing, saving }: { debouncing: boolean; saving: boolean }) {
    const t = useTranslations("Recommendations");
    if (!debouncing && !saving) return null;
    return <span className="text-faint text-meta">{saving ? t("saving") : t("pendingSave")}</span>;
}

/**
 * Exclusions (`docs/recommendations-reference.md`): products, categories (with their subcategories) and
 * brands no recommendation shows. Manual only (D-Q4: no automatic sensitive-category list). The
 * three fields autosave together through settle-then-persist: the PATCH fires once the owner stops
 * editing and only when the lists differ from the server's (compared as sets).
 */
export function RecsExclusionsCard() {
    const t = useTranslations("Recommendations.exclusions");
    const common = useTranslations("Recommendations");
    const query = useRecsExclusions();
    if (query.isPending) return <Skeleton className="h-72 w-full rounded-lg" />;
    if (query.data === undefined) return <QueryErrorState onRetry={() => void query.refetch()} />;
    return (
        <Card>
            <CardHeader className="pb-2">
                <CardTitle>{t("title")}</CardTitle>
                <CardDescription>{t("subtitle")}</CardDescription>
            </CardHeader>
            <CardContent className="pt-0">
                <ExclusionFields settings={query.data} errorTitle={common("saveError")} />
            </CardContent>
        </Card>
    );
}

function ExclusionFields({ settings, errorTitle }: { settings: RecsMerchantSettings; errorTitle: string }) {
    const t = useTranslations("Recommendations.exclusions");
    const update = useUpdateRecsExclusions();
    const mutate = useCallback(
        (next: Exclusions) =>
            update.mutateAsync(exclusionsPatch(next)).catch((error: unknown) => {
                toast.add({ title: proxyErrorMessage(error) ?? errorTitle, timeout: 5000, data: { tone: "error" } });
                throw error;
            }),
        [update, errorTitle],
    );
    const { pending, isDebouncing, isSaving, setPending } = useSettleMutation<Exclusions, unknown>({
        committedValue: exclusionsOf(settings),
        equals: sameExclusions,
        mutate,
    });
    return (
        <div className="flex flex-col gap-4">
            <Field label={t("products")} htmlFor="recs-excluded-products" hint={t("productsHint")}>
                <ProductPicker
                    id="recs-excluded-products"
                    value={pending.products}
                    onChange={(products) => setPending({ ...pending, products })}
                    placeholder={t("addProduct")}
                    aria-label={t("products")}
                />
            </Field>
            <CategoryField
                label={t("categories")}
                value={pending.categories}
                onChange={(categories) => setPending({ ...pending, categories })}
                emptyHint={t("categoriesHint")}
                creatable={false}
            />
            <BrandField
                label={t("brands")}
                value={pending.brands}
                onChange={(brands) => setPending({ ...pending, brands })}
                creatable={false}
            />
            <div className="flex items-center justify-between gap-3">
                <span className="text-muted-foreground text-meta">{t("applies")}</span>
                <SaveState debouncing={isDebouncing} saving={isSaving} />
            </div>
        </div>
    );
}

/**
 * Category card settings: the categories that carry a headline or price-band settings, the headline in
 * the editing language and the price band's state, each opening the `recommendations.headline` sheet;
 * a category field adds one for another category.
 */
export function RecsHeadlinesCard() {
    const t = useTranslations("Recommendations.headlines");
    const query = useRecsCategoryCards();
    const categories = useCategorySource();
    const { editingLocale } = useEditingLocale();
    const openHeadline = recsHeadlineSheet.useOpen();
    const nameOf = (id: number) => categories.nodes.find((node) => Number(node.id) === id)?.name ?? t("unknownCategory", { id });
    return (
        <Card>
            <CardHeader className="pb-2">
                <CardTitle>{t("title")}</CardTitle>
                <CardDescription>{t("subtitle")}</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4 pt-0">
                {query.isPending ? <Skeleton className="h-16 w-full rounded-md" /> : null}
                {query.isError ? <QueryErrorState onRetry={() => void query.refetch()} /> : null}
                {query.data && query.data.length === 0 ? (
                    <p className="rounded-md bg-inset p-3 text-muted-foreground text-ui">{t("empty")}</p>
                ) : null}
                {query.data && query.data.length > 0 ? (
                    <ul className="flex flex-col divide-y divide-border rounded-md border border-border">
                        {query.data.map((row) => {
                            const headline = headlineIn(row.headline, editingLocale);
                            const band = priceBandState(row.price_band);
                            return (
                                <li key={row.category_id} className="flex items-center justify-between gap-3 px-3 py-2">
                                    <div className="flex min-w-0 flex-col">
                                        <span className="truncate font-medium text-ui">{nameOf(row.category_id)}</span>
                                        <span className="truncate text-muted-foreground text-meta">
                                            {headline || t("missing")}
                                            {band === "default" ? null : ` · ${t(`band.${band}`)}`}
                                        </span>
                                    </div>
                                    <Button size="sm" onClick={() => openHeadline({ id: row.category_id })}>
                                        {t("edit")}
                                    </Button>
                                </li>
                            );
                        })}
                    </ul>
                ) : null}
                <CategoryField
                    mode="single"
                    label={t("add")}
                    value={null}
                    onChange={(id) => {
                        if (id !== null) openHeadline({ id });
                    }}
                    emptyHint={t("addHint")}
                    creatable={false}
                    linkToSheet={false}
                />
            </CardContent>
        </Card>
    );
}

/** The explain entry: pick a product, its explain sheet opens. */
export function RecsExplainCard() {
    const t = useTranslations("Recommendations.explainCard");
    const openExplain = recsExplainSheet.useOpen();
    return (
        <Card>
            <CardHeader className="pb-2">
                <CardTitle>{t("title")}</CardTitle>
                <CardDescription>{t("subtitle")}</CardDescription>
            </CardHeader>
            <CardContent className="pt-0">
                <ProductPicker
                    value={[]}
                    multiple={false}
                    display="none"
                    onChange={(ids) => {
                        const id = ids[0];
                        if (id !== undefined) openExplain({ id });
                    }}
                    placeholder={t("pick")}
                    aria-label={t("title")}
                />
            </CardContent>
        </Card>
    );
}
