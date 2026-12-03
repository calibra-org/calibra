import {
    type ContentLocale,
    displayLocalized,
    emptyLocalized,
    fromTranslations,
    type LocalizedText,
    readLocalized,
} from "#/components/localized/content-locale";
import type { AdminCollection, AdminCollectionCreate, CollectionRules } from "#/lib/queries/marketing";

/**
 * The collection record form (`docs/detail-pages.md` §4.A): pure helpers so the body the page sends
 * and the "is it dirty" baseline are unit-tested. The title and description hold every stored
 * language; the form edits one (`docs/localized-content.md`).
 */

export type CollectionType = AdminCollection["type"];

type CollectionTranslation = NonNullable<AdminCollectionCreate["translations"]>[number];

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
    /** Every stored language; the form writes only the editing language's key. */
    title: LocalizedText;
    description: LocalizedText;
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

/** A new collection's values: an empty title and description in `locale`. */
export function emptyCollectionForm(locale: ContentLocale): CollectionFormValues {
    return {
        title: emptyLocalized(locale),
        description: emptyLocalized(locale),
        slug: "",
        type: "manual",
        isPublic: true,
        showOnHome: false,
        image: null,
        rules: EMPTY_RULES,
        items: [],
    };
}

/** Field names in reading order, so an invalid submit focuses the first one on screen. */
export function collectionFieldOrder(locale: ContentLocale): string[] {
    return [`title.${locale}`, "slug", `description.${locale}`];
}

/** The public address's slug rule: lowercase latin, digits and single dashes. */
export const COLLECTION_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** A slug suggestion from a Latin title (lowercase latin, digits, dashes); `""` when it has no Latin letters. */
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
    return {
        title: fromTranslations(collection.translations, "title"),
        description: fromTranslations(collection.translations, "description"),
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
 * The create / update body. Only the editing language's row is sent: the API upserts translations
 * per language, so every other stored language stays exactly as it is. An empty description is
 * `null` in that language only.
 */
export function collectionBody(values: CollectionFormValues, locale: ContentLocale): AdminCollectionCreate {
    return {
        slug: values.slug,
        type: values.type,
        is_public: values.isPublic,
        show_on_home: values.showOnHome,
        image_media_id: values.image?.id ?? null,
        translations: [
            {
                locale: locale as CollectionTranslation["locale"],
                title: readLocalized(values.title, locale).trim(),
                description: readLocalized(values.description, locale).trim() || null,
            },
        ],
        rules: values.rules,
        product_ids: values.items.map((item) => item.id),
    };
}

/** Whether two form states would send the same body (labels and thumbnails never count). */
export function sameCollectionBody(a: CollectionFormValues, b: CollectionFormValues, locale: ContentLocale): boolean {
    return JSON.stringify(collectionBody(a, locale)) === JSON.stringify(collectionBody(b, locale));
}

/** The collection's title in the shop's main language (its own fallback chain), for lists and headers. */
export function collectionTitle(collection: Pick<AdminCollection, "title" | "translations">, mainLocale: ContentLocale): string {
    return displayLocalized(fromTranslations(collection.translations, "title"), mainLocale, mainLocale) || collection.title;
}

/** How many products the collection shows: the hand-picked count, or the rule's saved count. */
export function collectionItemCount(values: CollectionFormValues, saved: AdminCollection | null): number {
    if (values.type === "manual") return values.items.length;
    return saved?.product_count ?? 0;
}
