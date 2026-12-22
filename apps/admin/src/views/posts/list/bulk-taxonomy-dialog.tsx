"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useState } from "react";

import { useEditingLocale } from "#/components/localized";
import { displayLocalized } from "#/components/localized/content-locale";
import { Button } from "#/components/ui/button";
import { Combobox, type ComboboxOption } from "#/components/ui/combobox";
import { Dialog } from "#/components/ui/dialog";
import { fetchPostTags, usePostCategories } from "#/lib/queries/post-taxonomy";

export type BulkTaxonomyKind = "category" | "tag";

/** Whether every word of `query` appears in `label` (case-folded). */
function matches(label: string, query: string): boolean {
    const haystack = label.toLocaleLowerCase();
    return query
        .toLocaleLowerCase()
        .split(/\s+/)
        .filter(Boolean)
        .every((word) => haystack.includes(word));
}

/**
 * The bulk «افزودن دسته» / «افزودن برچسب» dialog: pick one category (from the whole tree, indented
 * by depth) or one tag (searched on the server), then add it to every selected post. A post's
 * existing categories and tags stay; the API skips a post that is already at its cap.
 */
export function BulkTaxonomyDialog({
    kind,
    open,
    onOpenChange,
    count,
    onApply,
}: {
    kind: BulkTaxonomyKind;
    open: boolean;
    onOpenChange: (open: boolean) => void;
    /** How many posts are selected. */
    count: number;
    /** Runs the bulk request; resolves when it is done (the caller reports), rejects to keep the dialog open. */
    onApply: (id: number) => Promise<unknown>;
}) {
    const t = useTranslations("Posts.bulk");
    const tc = useTranslations("Common");
    const locale = useLocale() as Locale;
    const { mainLocale } = useEditingLocale();
    const categories = usePostCategories(open && kind === "category");
    const [value, setValue] = useState<number | null>(null);
    const [pending, setPending] = useState(false);

    const categoryRows = categories.data;
    const searchCategories = useCallback(
        async (query: string): Promise<ComboboxOption[]> =>
            (categoryRows ?? [])
                .map((row) => ({ id: row.id, label: displayLocalized(row.name, mainLocale, mainLocale), depth: row.depth }))
                .filter((option) => query.trim() === "" || matches(option.label, query)),
        [categoryRows, mainLocale],
    );
    const searchTags = useCallback(
        async (query: string): Promise<ComboboxOption[]> =>
            (await fetchPostTags(locale, query)).map((tag) => ({
                id: tag.id,
                label: displayLocalized(tag.name, mainLocale, mainLocale),
            })),
        [locale, mainLocale],
    );

    const apply = async () => {
        if (value === null) return;
        setPending(true);
        try {
            await onApply(value);
            onOpenChange(false);
        } catch {
            /** The caller already reported the failure; the dialog stays open. */
        } finally {
            setPending(false);
        }
    };

    const prefix = kind === "category" ? "category" : "tag";
    return (
        <Dialog
            open={open}
            onOpenChange={(next) => {
                if (!next && pending) return;
                onOpenChange(next);
            }}
            title={t(`${prefix}Title`)}
            description={t(`${prefix}Body`, { count })}
            footer={
                <>
                    <Button variant="outline" disabled={pending} onClick={() => onOpenChange(false)}>
                        {tc("cancel")}
                    </Button>
                    <Button
                        variant="primary"
                        onClick={() => void apply()}
                        disabledReason={value === null ? t(`${prefix}Required`) : undefined}
                        isLoading={pending}
                        data-testid="posts-bulk-taxonomy-apply"
                    >
                        {t("apply")}
                    </Button>
                </>
            }
        >
            <Combobox
                key={kind === "category" ? `category:${categoryRows?.length ?? 0}` : "tag"}
                value={value}
                onValueChange={(next) => setValue(typeof next === "number" ? next : null)}
                onSearch={kind === "category" ? searchCategories : searchTags}
                preload
                labels={{
                    placeholder: t(`${prefix}Placeholder`),
                    search: t(`${prefix}Search`),
                    empty: t(`${prefix}Empty`),
                }}
            />
        </Dialog>
    );
}
