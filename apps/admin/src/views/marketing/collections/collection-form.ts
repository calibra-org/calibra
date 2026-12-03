import type { AdminCollection, AdminCollectionCreate, CollectionRules } from "#/lib/queries/marketing";

/**
 * The collection record form (`docs/detail-pages.md` §4.A): pure helpers so the body the page sends
 * and the "is it dirty" baseline are unit-tested.
 */

export type CollectionType = AdminCollection["type"];

/** One hand-picked item in the manual list (label and thumbnail resolved from the product search). */
export interface PickedItem {
    id: number;
    label: string;
    imageUrl: string | null;
}

export interface CollectionImage {
    id: number;
    url: string;
}

export interface CollectionFormValues {
    titleFa: string;
    titleEn: string;
    descriptionFa: string;
    descriptionEn: string;
    slug: string;
    type: CollectionType;
    isPublic: boolean;
    showOnHome: boolean;
    image: CollectionImage | null;
    rules: CollectionRules;
    items: PickedItem[];
}

export const EMPTY_RULES: CollectionRules = {
    category_ids: [],
    brand_ids: [],
    tag_ids: [],
    attribute_term_ids: [],
    min_price: null,
    max_price: null,
    min_discount: null,
    featured: false,
    in_stock: true,
    on_deal: false,
    on_sale: false,
    sort: "featured",
    limit: 24,
};

export const EMPTY_COLLECTION_FORM: CollectionFormValues = {
    titleFa: "",
    titleEn: "",
    descriptionFa: "",
    descriptionEn: "",
    slug: "",
    type: "manual",
    isPublic: true,
    showOnHome: false,
    image: null,
    rules: EMPTY_RULES,
    items: [],
};

/** Field names in reading order, so an invalid submit focuses the first one on screen. */
export const COLLECTION_FIELD_ORDER = ["titleFa", "titleEn", "slug", "descriptionFa", "descriptionEn"] as const;

/** The public address's slug rule: lowercase latin, digits and single dashes. */
export const COLLECTION_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** A slug suggestion from the English title (lowercase latin, digits, dashes). */
export function slugifyCollection(value: string): string {
    return value
        .toLowerCase()
        .normalize("NFKD")
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 120);
}

/**
 * The saved collection as form values. `names` resolves the hand-picked ids to labels and
 * thumbnails (the API returns ids only); an id it does not know keeps a `#id` label.
 */
export function collectionToForm(
    collection: AdminCollection,
    names: ReadonlyMap<number, { name: string | null; imageUrl: string | null }>,
): CollectionFormValues {
    const fa = collection.translations.find((row) => row.locale === "fa");
    const en = collection.translations.find((row) => row.locale === "en");
    return {
        titleFa: fa?.title ?? "",
        titleEn: en?.title ?? "",
        descriptionFa: fa?.description ?? "",
        descriptionEn: en?.description ?? "",
        slug: collection.slug,
        type: collection.type,
        isPublic: collection.is_public,
        showOnHome: collection.show_on_home,
        image:
            collection.image === null
                ? null
                : { id: collection.image.id, url: collection.image.thumbnail_url ?? collection.image.url ?? "" },
        rules: { ...EMPTY_RULES, ...collection.rules },
        items: collection.product_ids.map((id) => ({
            id,
            label: names.get(id)?.name ?? `#${id}`,
            imageUrl: names.get(id)?.imageUrl ?? null,
        })),
    };
}

/**
 * The create / update body. The English row is sent only while it has a title (the API drops an
 * English translation without one); empty descriptions are `null`.
 */
export function collectionBody(values: CollectionFormValues): AdminCollectionCreate {
    const titleEn = values.titleEn.trim();
    return {
        slug: values.slug,
        type: values.type,
        is_public: values.isPublic,
        show_on_home: values.showOnHome,
        image_media_id: values.image?.id ?? null,
        translations: [
            { locale: "fa", title: values.titleFa.trim(), description: values.descriptionFa.trim() || null },
            ...(titleEn === ""
                ? []
                : [{ locale: "en" as const, title: titleEn, description: values.descriptionEn.trim() || null }]),
        ],
        rules: values.rules,
        product_ids: values.items.map((item) => item.id),
    };
}

/** Whether two form states would send the same body (labels and thumbnails never count). */
export function sameCollectionBody(a: CollectionFormValues, b: CollectionFormValues): boolean {
    return JSON.stringify(collectionBody(a)) === JSON.stringify(collectionBody(b));
}

/** How many products the collection shows: the hand-picked count, or the rule's saved count. */
export function collectionItemCount(values: CollectionFormValues, saved: AdminCollection | null): number {
    if (values.type === "manual") return values.items.length;
    return saved?.product_count ?? 0;
}
