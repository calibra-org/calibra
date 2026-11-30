import { BaseTransformer } from "@adonisjs/core/transformers";

import type Collection from "#models/collection";
import { pickVariantUrl } from "#services/media_variants";
import { normalizeRules } from "#services/merchandising/collection_rules";
import { pickTranslation } from "#transformers/i18n_helpers";

/**
 * Collections. Expects `translations`, `image` and (admin) `items` preloaded. `forAdmin` is the
 * editor's row (Marketing → Collections); `forStorefront` the public header of `/collections/<slug>`.
 */
export default class CollectionTransformer extends BaseTransformer<Collection> {
    constructor(
        resource: Collection,
        protected locale: string = "fa",
    ) {
        super(resource);
    }

    private image() {
        const media = this.resource.imageMediaId === null ? null : (this.resource.image ?? null);
        if (!media) return null;
        return {
            id: Number(media.id),
            url: media.url ?? null,
            thumbnail_url: pickVariantUrl(media, "thumbnail"),
            medium_url: pickVariantUrl(media, "medium"),
        };
    }

    toObject() {
        return this.forAdmin(0);
    }

    forAdmin(productCount: number) {
        const c = this.resource;
        const translation = pickTranslation(c.translations, this.locale);
        return {
            id: Number(c.id),
            slug: c.slug,
            type: c.type as "manual" | "rule",
            title: translation?.title ?? c.slug,
            description: translation?.description ?? null,
            translations: (c.translations ?? [])
                .slice()
                .sort((a, b) => a.locale.localeCompare(b.locale))
                .map((t) => ({ locale: t.locale, title: t.title, description: t.description ?? null })),
            image: this.image(),
            is_public: c.isPublic,
            show_on_home: c.showOnHome,
            position: c.position,
            rules: normalizeRules(c.rules),
            product_ids: (c.items ?? []).map((item) => Number(item.productId)),
            product_count: productCount,
            created_at: c.createdAt?.toISO() ?? null,
            updated_at: c.updatedAt?.toISO() ?? null,
        };
    }

    forStorefront(productCount: number) {
        const c = this.resource;
        const translation = pickTranslation(c.translations, this.locale);
        const image = this.image();
        return {
            id: Number(c.id),
            slug: c.slug,
            title: translation?.title ?? c.slug,
            description: translation?.description ?? null,
            image_url: image?.medium_url ?? image?.url ?? null,
            product_count: productCount,
        };
    }
}
