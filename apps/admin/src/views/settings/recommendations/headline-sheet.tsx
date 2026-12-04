"use client";

import { useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";

import { useCategorySource } from "#/components/business/taxonomy-field";
import { LocalizedInput, useEditingLocale } from "#/components/localized";
import { Field } from "#/components/record/field";
import { Button } from "#/components/ui/button";
import { toast } from "#/components/ui/toast";
import { proxyErrorMessage, proxyErrorStatus } from "#/lib/queries/api-client";
import { type RecsCategoryCard, useRecsCategoryCard, useUpdateRecsCategoryCard } from "#/lib/queries/recommendations";
import { SheetFrame, SheetLoading, SheetNotFound, useCloseSheet } from "#/lib/sheets";
import { SheetGuard } from "#/lib/sheets/guard";

import { headlineIn } from "./recs-controls-lib";
import { recsHeadlineSheet } from "./recs-sheets-definition";

/** The headline's length cap (the API's `MAX_HEADLINE`). */
const MAX_HEADLINE = 60;

/**
 * Content of `?sheets=recommendations.headline~<categoryId>`: one category's personal offer card
 * headline, in the editing language only (one language at a time). Saving sends that language
 * alone; an empty field clears it, so the card shows its default «منتخب {category} برای شما».
 */
export function RecsHeadlineSheet(): ReactNode {
    const params = recsHeadlineSheet.useParams();
    const query = useRecsCategoryCard(params?.id ?? null);
    if (params === null || (query.isError && proxyErrorStatus(query.error) === 404)) return <SheetNotFound />;
    if (query.data === undefined) return <SheetLoading />;
    return <HeadlineForm card={query.data} />;
}

function HeadlineForm({ card }: { card: RecsCategoryCard }) {
    const t = useTranslations("Recommendations.headlineSheet");
    const close = useCloseSheet();
    const { editingLocale } = useEditingLocale();
    const categories = useCategorySource();
    const name = categories.nodes.find((node) => Number(node.id) === card.category_id)?.name ?? "";
    const stored = headlineIn(card.headline, editingLocale);
    const [value, setValue] = useState<Record<string, string>>({ ...card.headline });
    const text = headlineIn(value, editingLocale);
    const update = useUpdateRecsCategoryCard(card.category_id);
    const tooLong = text.trim().length > MAX_HEADLINE;

    const save = () =>
        update.mutate(
            { [editingLocale]: text.trim() },
            {
                onSuccess: () => {
                    toast.add({ title: t("saved"), timeout: 2500, data: { tone: "success" } });
                    close({ discard: true });
                },
                onError: (error) =>
                    toast.add({
                        title: t("failed"),
                        description: proxyErrorMessage(error) ?? undefined,
                        timeout: 5000,
                        data: { tone: "error" },
                    }),
            },
        );

    return (
        <SheetGuard when={text.trim() !== stored && !update.isPending}>
            <SheetFrame
                title={t("title")}
                description={name || undefined}
                footer={
                    <>
                        <Button variant="outline" onClick={() => close({ discard: true })} disabled={update.isPending}>
                            {t("cancel")}
                        </Button>
                        <Button
                            variant="primary"
                            onClick={save}
                            isLoading={update.isPending}
                            disabled={tooLong || text.trim() === stored}
                        >
                            {t("save")}
                        </Button>
                    </>
                }
            >
                <Field label={t("label")} htmlFor="recs-headline" hint={tooLong ? t("tooLong") : t("hint")}>
                    <LocalizedInput
                        id="recs-headline"
                        value={value}
                        onChange={(next) => setValue({ ...(next as Record<string, string>) })}
                        placeholder={t("placeholder", { category: name })}
                        autoComplete="off"
                        aria-invalid={tooLong || undefined}
                    />
                </Field>
            </SheetFrame>
        </SheetGuard>
    );
}
