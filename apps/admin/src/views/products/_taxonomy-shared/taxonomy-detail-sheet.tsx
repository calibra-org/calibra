"use client";

import type { AdminSchemas } from "@raayti/sdk";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useEffect, useState } from "react";

import { SheetBody, SheetTitle } from "#/components/ui/sheet";
import { useCloseSheet, useSheetEntity } from "#/lib/sheets";
import type { LocalizedString } from "#/lib/types";

import { type AdminBrandDraft, BrandInspector } from "../brands/brand-inspector";
import { useDeleteBrand, useUpdateBrand } from "../brands/queries";
import { type AdminCategoryLike, CategoryInspector } from "../categories/category-inspector";
import { useCategoriesList, useDeleteCategory, useUpdateCategory } from "../categories/queries";
import { useDeleteTag, useUpdateTag } from "../tags/queries";
import { type AdminTagDraft, TagInspector } from "../tags/tag-inspector";

import { parseTaxonomyEntity } from "./taxonomy-entity";
import { useDeleteConfirm } from "./use-delete-confirm";
import { useTaxonomyTerm } from "./use-taxonomy-term";

type SdkAdminTaxonomy = AdminSchemas["schemas"]["AdminTaxonomy"];

function dup(value: string | null | undefined): LocalizedString {
    const safe = typeof value === "string" ? value : "";
    return { fa: safe, en: safe };
}

/** The `show` payload carries description on the active-locale translation row, not at the top level. */
function descriptionOf(term: SdkAdminTaxonomy, locale: Locale): string {
    const rows = term.translations ?? [];
    const match = rows.find((row) => row.locale === locale) ?? rows[0];
    return match?.description ?? "";
}

/**
 * The single reusable editable detail surface for every product taxonomy — content of the
 * `taxonomy.detail` stacked sheet (`?sheets=taxonomy.detail~<kind>:<id>`). Opened from a chip in the
 * products datagrid, it fetches the clicked term and hosts the SAME inspector form the dedicated
 * taxonomy management page uses — so editing a brand/category/tag is identical everywhere and there's
 * one code path to maintain. Per-kind wiring lives in the three thin body components below.
 */
export function TaxonomyDetailSheet() {
    const t = useTranslations("Products.list");
    const target = parseTaxonomyEntity(useSheetEntity());
    const closeSheet = useCloseSheet();
    const onClose = () => closeSheet();
    if (target === null) {
        return (
            <>
                <SheetTitle className="sr-only">{t("taxonomySheet.loadError")}</SheetTitle>
                <SheetBody>
                    <p className="text-muted-foreground text-ui">{t("taxonomySheet.loadError")}</p>
                </SheetBody>
            </>
        );
    }
    return (
        <>
            <SheetTitle className="sr-only">{t(`taxonomySheet.${target.kind}` as never)}</SheetTitle>
            {target.kind === "brand" && <BrandSheetBody key={target.id} id={target.id} onClose={onClose} />}
            {target.kind === "tag" && <TagSheetBody key={target.id} id={target.id} onClose={onClose} />}
            {target.kind === "category" && <CategorySheetBody key={target.id} id={target.id} onClose={onClose} />}
        </>
    );
}

interface SheetStateProps {
    isPending: boolean;
    isError: boolean;
    ready: boolean;
    children: ReactNode;
}

/** Shared loading / error / ready gate so every kind renders the same skeleton + error copy. */
function SheetState({ isPending, isError, ready, children }: SheetStateProps) {
    const t = useTranslations("Products.list");
    if (isError) {
        return (
            <SheetBody>
                <p className="text-muted-foreground text-ui">{t("taxonomySheet.loadError")}</p>
            </SheetBody>
        );
    }
    if (isPending || !ready) return <SheetBody isLoading />;
    /**
     * The inspector brings the §6.9 sheet anatomy itself: its `h-11` header with the close button, a
     * scrolling `p-4` body and a `border-t` footer that stays pinned at the sheet's foot. A padded,
     * scrolling `SheetBody` around it would scroll the footer away and double the inset.
     */
    return <div className="flex min-h-0 flex-1 flex-col">{children}</div>;
}

function BrandSheetBody({ id, onClose }: { id: number; onClose: () => void }) {
    const locale = useLocale() as Locale;
    const { data: term, isPending, isError } = useTaxonomyTerm("brand", id);
    const update = useUpdateBrand();
    const remove = useDeleteBrand();
    const confirmDelete = useDeleteConfirm({
        onConfirm: () => remove.mutate({ id }, { onSuccess: onClose }),
        pending: remove.isPending,
    });
    const [draft, setDraft] = useState<AdminBrandDraft | null>(null);
    /** The term as loaded: the inspector compares the draft against it, so Save stays quiet until a field changes. */
    const [saved, setSaved] = useState<AdminBrandDraft | null>(null);

    useEffect(() => {
        if (term === undefined) return;
        const seed: AdminBrandDraft = {
            id: term.id,
            name: dup(term.name),
            slug: dup(term.slug),
            productCount: term.used_count ?? 0,
            imageMediaId: term.image_media_id ?? null,
            logoUrl: term.image_url ?? null,
            description: dup(descriptionOf(term, locale)),
        };
        setDraft(seed);
        setSaved(seed);
    }, [term, locale]);

    const onSave = (next: AdminBrandDraft) =>
        update.mutate(
            {
                id: next.id,
                name: next.name[locale] ?? "",
                slug: next.slug[locale] ?? "",
                description: next.description?.[locale] ?? null,
                imageMediaId: next.imageMediaId,
            },
            { onSuccess: onClose },
        );

    return (
        <>
            <SheetState isPending={isPending} isError={isError} ready={draft !== null}>
                <BrandInspector
                    variant="plain"
                    draft={draft}
                    selected={saved}
                    locale={locale}
                    submitting={update.isPending}
                    onDraftChange={setDraft}
                    onSave={onSave}
                    onDelete={() => draft !== null && confirmDelete.request(draft.name[locale])}
                    onClose={onClose}
                />
            </SheetState>
            {confirmDelete.dialog}
        </>
    );
}

function TagSheetBody({ id, onClose }: { id: number; onClose: () => void }) {
    const locale = useLocale() as Locale;
    const { data: term, isPending, isError } = useTaxonomyTerm("tag", id);
    const update = useUpdateTag();
    const remove = useDeleteTag();
    const confirmDelete = useDeleteConfirm({
        onConfirm: () => remove.mutate({ id }, { onSuccess: onClose }),
        pending: remove.isPending,
    });
    const [draft, setDraft] = useState<AdminTagDraft | null>(null);
    /** The term as loaded: the inspector compares the draft against it, so Save stays quiet until a field changes. */
    const [saved, setSaved] = useState<AdminTagDraft | null>(null);

    useEffect(() => {
        if (term === undefined) return;
        const seed: AdminTagDraft = {
            id: term.id,
            name: dup(term.name),
            slug: dup(term.slug),
            productCount: term.used_count ?? 0,
            description: dup(descriptionOf(term, locale)),
        };
        setDraft(seed);
        setSaved(seed);
    }, [term, locale]);

    const onSave = (next: AdminTagDraft) =>
        update.mutate(
            {
                id: next.id,
                name: next.name[locale] ?? "",
                slug: next.slug[locale] ?? "",
                description: next.description?.[locale] ?? null,
            },
            { onSuccess: onClose },
        );

    return (
        <>
            <SheetState isPending={isPending} isError={isError} ready={draft !== null}>
                <TagInspector
                    variant="plain"
                    draft={draft}
                    selected={saved}
                    locale={locale}
                    submitting={update.isPending}
                    onDraftChange={setDraft}
                    onSave={onSave}
                    onDelete={() => draft !== null && confirmDelete.request(draft.name[locale])}
                    onClose={onClose}
                />
            </SheetState>
            {confirmDelete.dialog}
        </>
    );
}

function CategorySheetBody({ id, onClose }: { id: number; onClose: () => void }) {
    const locale = useLocale() as Locale;
    const { data: term, isPending, isError } = useTaxonomyTerm("category", id);
    const list = useCategoriesList({ limit: 200 });
    const update = useUpdateCategory();
    const remove = useDeleteCategory();
    const confirmDelete = useDeleteConfirm({
        onConfirm: () => remove.mutate({ id }, { onSuccess: onClose }),
        pending: remove.isPending,
    });
    const [draft, setDraft] = useState<AdminCategoryLike | null>(null);
    /** The term as loaded: the inspector compares the draft against it, so Save stays quiet until a field changes. */
    const [saved, setSaved] = useState<AdminCategoryLike | null>(null);

    useEffect(() => {
        if (term === undefined) return;
        const seed: AdminCategoryLike = {
            id: term.id,
            parentId: term.parent_id ?? null,
            name: dup(term.name),
            slug: dup(term.slug),
            productCount: term.used_count ?? 0,
            imageMediaId: term.image_media_id ?? null,
            imageUrl: term.image_url ?? null,
            icon: term.icon ?? null,
            description: dup(descriptionOf(term, locale)),
        };
        setDraft(seed);
        setSaved(seed);
    }, [term, locale]);

    const onSave = (next: AdminCategoryLike) =>
        update.mutate(
            {
                id: next.id,
                name: next.name[locale] ?? "",
                slug: next.slug[locale] ?? "",
                description: next.description?.[locale] ?? null,
                parentId: next.parentId,
                imageMediaId: next.imageMediaId,
                icon: next.icon,
            },
            { onSuccess: onClose },
        );

    return (
        <>
            <SheetState isPending={isPending} isError={isError} ready={draft !== null}>
                <CategoryInspector
                    variant="plain"
                    rows={list.data?.data ?? []}
                    selected={saved}
                    draft={draft}
                    locale={locale}
                    onDraftChange={setDraft}
                    onCreateNew={() => undefined}
                    onSave={onSave}
                    onDelete={() => draft !== null && confirmDelete.request(draft.name[locale])}
                    onClose={onClose}
                />
            </SheetState>
            {confirmDelete.dialog}
        </>
    );
}
