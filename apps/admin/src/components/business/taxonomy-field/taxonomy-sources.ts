"use client";

import { useCallback, useMemo } from "react";

import { displayLocalized, useEditingLocale } from "#/components/localized";
import { useCreateBrandInline, useCreateCategoryInline, useCreateTagInline } from "#/lib/products/mutations";
import { useBrandsList, useCategoriesTree, useTagsList } from "#/lib/products/queries";
import type { LocalizedString } from "#/lib/types";

import type { TaxonomyId, TaxonomyNode } from "./taxonomy-model";

/** The copy a field speaks in: the catalogue's taxonomies count products, the blog's count posts. */
export type TaxonomyKindCopy = "category" | "brand" | "tag" | "post_category" | "post_tag";

/** Which `?sheets=taxonomy.detail~<kind>:<id>` sheet a chip opens. */
export type TaxonomySheetKind = "category" | "brand" | "tag";

/**
 * Everything a {@link TaxonomyField} or {@link TaxonomyPicker} needs to know about one taxonomy:
 * its terms (in the shop's main language), whether they are still loading, how to create one
 * inline, and which detail sheet a chip opens. A plain object, so a host can also build one from
 * rows it already holds (the category inspector's parent picker).
 */
export interface TaxonomySource {
    /** Picks the copy («دسته‌بندی», «برند», «برچسب»; the blog's «دسته» and «برچسب» count posts). */
    kind: TaxonomyKindCopy;
    nodes: readonly TaxonomyNode[];
    isPending: boolean;
    isError?: boolean;
    /** Inline create; resolves to the new term. Absent when the taxonomy cannot be created here. */
    create?: (name: string) => Promise<TaxonomyNode>;
    /** Chips link to this detail sheet. Absent for taxonomies without one (customer tags). */
    sheetKind?: TaxonomySheetKind;
}

interface TaxonomyRowLike {
    id: number;
    name: LocalizedString;
    productCount: number;
}

/** Map picker rows to nodes in the main language. */
function useNodes<T extends TaxonomyRowLike>(rows: readonly T[] | undefined, extra?: (row: T) => Partial<TaxonomyNode>) {
    const { mainLocale } = useEditingLocale();
    return useMemo<TaxonomyNode[]>(
        () =>
            (rows ?? []).map((row) => ({
                id: row.id,
                name: displayLocalized(row.name, mainLocale, mainLocale),
                count: row.productCount,
                ...extra?.(row),
            })),
        [rows, mainLocale, extra],
    );
}

/** A create mutation wrapped to resolve to the new node (the name the owner typed). */
function useCreator(run: ((args: { name: string }) => Promise<{ data: { id: number } }>) | undefined) {
    return useCallback(
        async (name: string): Promise<TaxonomyNode> => {
            if (run === undefined) throw new Error("create is not available");
            const result = await run({ name });
            return { id: Number(result.data.id) as TaxonomyId, name, count: 0 };
        },
        [run],
    );
}

/** Categories carry their parent only: their images are product photos, too busy at 16px beside a path. */
const categoryExtra = (row: { parentId: number | null }) => ({ parentId: row.parentId });
const brandExtra = (row: { logoUrl: string | null }) => ({ imageUrl: row.logoUrl });

/** The shop's categories as a tree, with inline create (at the root). */
export function useCategorySource(): TaxonomySource {
    const query = useCategoriesTree();
    const nodes = useNodes(query.data, categoryExtra);
    const mutation = useCreateCategoryInline();
    const create = useCreator(mutation.mutateAsync);
    return useMemo(
        () => ({ kind: "category", nodes, isPending: query.isPending, isError: query.isError, create, sheetKind: "category" }),
        [nodes, query.isPending, query.isError, create],
    );
}

/** The shop's brands with their logos, most used first, with inline create. */
export function useBrandSource(): TaxonomySource {
    const query = useBrandsList();
    const nodes = useNodes(query.data, brandExtra);
    const mutation = useCreateBrandInline();
    const create = useCreator(mutation.mutateAsync);
    return useMemo(
        () => ({ kind: "brand", nodes, isPending: query.isPending, isError: query.isError, create, sheetKind: "brand" }),
        [nodes, query.isPending, query.isError, create],
    );
}

/** The shop's product tags, most used first, with inline create. */
export function useTagSource(): TaxonomySource {
    const query = useTagsList();
    const nodes = useNodes(query.data);
    const mutation = useCreateTagInline();
    const create = useCreator(mutation.mutateAsync);
    return useMemo(
        () => ({ kind: "tag", nodes, isPending: query.isPending, isError: query.isError, create, sheetKind: "tag" }),
        [nodes, query.isPending, query.isError, create],
    );
}
