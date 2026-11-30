"use client";

import type { AdminSchemas } from "@calibra/sdk";
import type { Locale } from "@calibra/shared/i18n";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";

import { apiGet, apiMutate } from "#/lib/queries/api-client";
import type { AdminCategory, LocalizedString, Paginated } from "#/lib/types";

import { deleteEach } from "../_shared/taxonomy-mutations";

import type { CategoryReorderRequest } from "./build-tree";

type Schemas = AdminSchemas["schemas"];
type SdkAdminTaxonomy = Schemas["AdminTaxonomy"];

interface CategoryListEnvelope {
    data: SdkAdminTaxonomy[];
    meta?: { page: number; limit: number; total: number; lastPage: number };
}

interface CategoryResourceEnvelope {
    data: SdkAdminTaxonomy;
}

function dup(value: string | null | undefined): LocalizedString {
    const safe = typeof value === "string" ? value : "";
    return { fa: safe, en: safe };
}

/**
 * Description per locale from the `translations` rows the admin index carries. Unlike name/slug
 * (locale-resolved by the API and duplicated by {@link dup}), the description is edited per locale,
 * so reading the real rows keeps an operator's Persian copy from showing up in the English field.
 */
function descriptionByLocale(c: SdkAdminTaxonomy): LocalizedString {
    const out: LocalizedString = { fa: "", en: "" };
    for (const row of c.translations ?? []) {
        if (row.locale === "fa" || row.locale === "en") out[row.locale] = row.description ?? "";
    }
    return out;
}

function toAdminCategory(c: SdkAdminTaxonomy): AdminCategory {
    return {
        id: c.id,
        parentId: c.parent_id ?? null,
        name: dup(c.name),
        slug: dup(c.slug),
        productCount: c.used_count ?? 0,
        imageMediaId: c.image_media_id ?? null,
        imageUrl: c.image_url ?? null,
        icon: c.icon ?? null,
        description: descriptionByLocale(c),
        menuOrder: c.menu_order ?? 0,
    };
}

const LIST_KEY = ["admin", "categories", "list"] as const;

export interface CategoriesListParams {
    page?: number;
    limit?: number;
    search?: string;
}

/**
 * Browser-side categories list. The index endpoint already carries the product count as
 * `used_count` (a `withCount` subquery on the controller), so {@link toAdminCategory} reads it
 * directly — no per-row `/products` fan-out is needed, and refetches after a mutation keep the
 * counts accurate.
 */
export function useCategoriesList(params: CategoriesListParams = {}) {
    const locale = useLocale() as Locale;
    const page = params.page ?? 1;
    const limit = params.limit ?? 200;
    const search = params.search;
    return useQuery<CategoryListEnvelope, Error, Paginated<AdminCategory>>({
        queryKey: ["admin", "categories", "list", { locale, page, limit, search }],
        queryFn: () => apiGet<CategoryListEnvelope>("categories", { locale, query: { page, limit, q: search } }),
        select: (payload) => ({
            data: (payload.data ?? []).map(toAdminCategory),
            meta: payload.meta ?? { page, limit, total: payload.data?.length ?? 0, lastPage: 1 },
        }),
    });
}

export interface CreateCategoryInput {
    name: string;
    slug: string | null;
    description: string | null;
    parentId: number | null;
    imageMediaId?: number | null;
    icon?: string | null;
}

/** Create a category. Optional parent nesting; locale-resolved name + slug ship as one translation row. */
export function useCreateCategory() {
    const queryClient = useQueryClient();
    const locale = useLocale() as Locale;
    return useMutation<CategoryResourceEnvelope, Error, CreateCategoryInput>({
        mutationFn: (input) =>
            apiMutate<CategoryResourceEnvelope>("POST", "categories", {
                locale,
                body: {
                    ...(input.parentId !== null ? { parent_id: input.parentId } : {}),
                    ...(input.imageMediaId !== undefined && input.imageMediaId !== null
                        ? { image_media_id: input.imageMediaId }
                        : {}),
                    ...(input.icon !== undefined && input.icon !== null ? { icon: input.icon } : {}),
                    translations: [
                        {
                            locale,
                            name: input.name,
                            ...(input.slug !== null && input.slug.length > 0 ? { slug: input.slug } : {}),
                            ...(input.description !== null && input.description.length > 0
                                ? { description: input.description }
                                : {}),
                        },
                    ],
                },
            }),
        onSuccess: () => {
            void queryClient.invalidateQueries({ queryKey: LIST_KEY });
        },
    });
}

export interface UpdateCategoryInput {
    id: number;
    name: string;
    slug: string;
    description: string | null;
    parentId: number | null;
    /** Pass `undefined` to leave the linked media untouched, `null` to clear it. */
    imageMediaId?: number | null;
    /** Pass `undefined` to leave the icon untouched, `null` to clear it. */
    icon?: string | null;
}

/** Partial-update a category. */
export function useUpdateCategory() {
    const queryClient = useQueryClient();
    const locale = useLocale() as Locale;
    return useMutation<CategoryResourceEnvelope, Error, UpdateCategoryInput>({
        mutationFn: ({ id, name, slug, description, parentId, imageMediaId, icon }) =>
            apiMutate<CategoryResourceEnvelope>("PATCH", `categories/${id}`, {
                locale,
                body: {
                    parent_id: parentId,
                    ...(imageMediaId !== undefined ? { image_media_id: imageMediaId } : {}),
                    ...(icon !== undefined ? { icon } : {}),
                    translations: [
                        {
                            locale,
                            name,
                            ...(slug.length > 0 ? { slug } : {}),
                            /** Always sent: an emptied field is an explicit clear, not "leave untouched". */
                            description: description !== null && description.trim().length > 0 ? description : null,
                        },
                    ],
                },
            }),
        onSuccess: () => {
            void queryClient.invalidateQueries({ queryKey: LIST_KEY });
        },
    });
}

/**
 * Soft-delete a category. Upstream cascades via `parent_id` foreign keys — children are
 * orphaned to the parent's grandparent (or root) per the API contract. The view rolls back on
 * error and re-invalidates on success.
 */
export function useDeleteCategory() {
    const queryClient = useQueryClient();
    const locale = useLocale() as Locale;
    return useMutation<void, Error, { id: number }>({
        mutationFn: async ({ id }) => {
            await apiMutate<void>("DELETE", `categories/${id}`, { locale });
        },
        onSuccess: () => {
            void queryClient.invalidateQueries({ queryKey: LIST_KEY });
        },
    });
}

/**
 * Persists a drag-and-drop move in one transactional `POST /admin/categories/reorder`: the dragged
 * row's new parent plus that parent's full child list in order (the server re-parents and
 * renumbers `menu_order`). Rejects on failure so the tree can roll back to its pre-drag state; the
 * list refetches either way.
 */
export function usePersistCategoryMove() {
    const queryClient = useQueryClient();
    const locale = useLocale() as Locale;
    return useMutation<void, Error, CategoryReorderRequest>({
        mutationFn: async (body) => {
            await apiMutate<unknown>("POST", "categories/reorder", { locale, body });
        },
        onSettled: () => {
            void queryClient.invalidateQueries({ queryKey: LIST_KEY });
            void queryClient.invalidateQueries({ queryKey: ["admin", "categories", "picker"] });
        },
    });
}

/** Sequentially soft-delete a batch of categories. Order is preserved by the operator's selection. */
export function useBulkDeleteCategories() {
    const queryClient = useQueryClient();
    const locale = useLocale() as Locale;
    return useMutation<void, Error, { ids: number[] }>({
        mutationFn: async ({ ids }) => {
            await deleteEach(ids, (id) => apiMutate<void>("DELETE", `categories/${id}`, { locale }));
        },
        onSuccess: () => {
            void queryClient.invalidateQueries({ queryKey: LIST_KEY });
        },
    });
}
