import { belongsTo, column, hasMany, manyToMany } from "@adonisjs/lucid/orm";
import type { BelongsTo, HasMany, ManyToMany } from "@adonisjs/lucid/types/relations";
import type { PostDocument } from "@raayti/composer/post";

import { ShopPostSchema } from "#database/schema";
import ShopPostCategory from "#models/shop_post_category";
import ShopPostSlug from "#models/shop_post_slug";
import ShopPostTag from "#models/shop_post_tag";
import ShopPostTranslation from "#models/shop_post_translation";
import ShopPostVersion from "#models/shop_post_version";

/** A post's `{ fa, en }` titles (`en` is `null` when empty). */
export type PostTitles = { fa: string; en: string | null };

/** The display status of a post (first match wins: trashed, scheduled, draft, hidden, published). */
export type PostDisplayStatus = "draft" | "published" | "hidden" | "scheduled" | "trashed";

/**
 * A blog post «نوشته». Its body is a `PostDocument` (`@raayti/composer/post`): the private `draft`,
 * versioned in `shop_post_versions` with its title. The draft title, excerpt and SEO live per locale
 * in `shop_post_translations`; every slug it has had lives in `shop_post_slugs`; categories, tags
 * and the manual related posts are live meta through the link tables.
 */
export default class ShopPost extends ShopPostSchema {
    static table = "shop_posts";

    @column({ prepare: (value: unknown) => JSON.stringify(value) })
    declare draft: PostDocument;

    @column({ prepare: (value: unknown) => (value === null || value === undefined ? null : JSON.stringify(value)) })
    declare scheduledDocument: PostDocument | null;

    /** The titles snapshotted with `scheduledDocument`: a scheduled publish uses these, never the draft's. */
    @column({ prepare: (value: unknown) => (value === null || value === undefined ? null : JSON.stringify(value)) })
    declare scheduledTitles: PostTitles | null;

    @hasMany(() => ShopPostTranslation, { foreignKey: "postId" })
    declare translations: HasMany<typeof ShopPostTranslation>;

    @hasMany(() => ShopPostSlug, { foreignKey: "postId" })
    declare slugs: HasMany<typeof ShopPostSlug>;

    @hasMany(() => ShopPostVersion, { foreignKey: "postId" })
    declare versions: HasMany<typeof ShopPostVersion>;

    @belongsTo(() => ShopPostVersion, { foreignKey: "publishedVersionId" })
    declare publishedVersion: BelongsTo<typeof ShopPostVersion>;

    @belongsTo(() => ShopPostCategory, { foreignKey: "primaryCategoryId" })
    declare primaryCategory: BelongsTo<typeof ShopPostCategory>;

    @manyToMany(() => ShopPostCategory, {
        pivotTable: "shop_post_category_links",
        localKey: "id",
        pivotForeignKey: "post_id",
        relatedKey: "id",
        pivotRelatedForeignKey: "category_id",
    })
    declare categories: ManyToMany<typeof ShopPostCategory>;

    @manyToMany(() => ShopPostTag, {
        pivotTable: "shop_post_tag_links",
        localKey: "id",
        pivotForeignKey: "post_id",
        relatedKey: "id",
        pivotRelatedForeignKey: "tag_id",
    })
    declare tags: ManyToMany<typeof ShopPostTag>;

    /** The editor's manual related posts (`shop_post_related`); order them by the pivot's `position`. */
    @manyToMany(() => ShopPost, {
        pivotTable: "shop_post_related",
        localKey: "id",
        pivotForeignKey: "post_id",
        relatedKey: "id",
        pivotRelatedForeignKey: "related_post_id",
        pivotColumns: ["position"],
    })
    declare relatedPosts: ManyToMany<typeof ShopPost>;

    /** Shoppers can open it: visible, published once, not in the trash. */
    get isLive(): boolean {
        return this.visible && this.publishedVersionId !== null && this.deletedAt === null;
    }

    /** Trashed → scheduled → draft (never published) → hidden → published. */
    get displayStatus(): PostDisplayStatus {
        if (this.deletedAt !== null) return "trashed";
        if (this.scheduledPublishAt !== null) return "scheduled";
        if (this.publishedVersionId === null) return "draft";
        if (!this.visible) return "hidden";
        return "published";
    }

    /** A change to its live-affecting meta reaches shoppers now or at the scheduled publish (`posts.publish`). */
    get isLiveAffecting(): boolean {
        return this.isLive || this.scheduledPublishAt !== null;
    }

    /**
     * The draft (body or title, which is draft content) differs from the live version. Needs
     * `publishedVersion` and `translations` preloaded; a post never published always has changes.
     */
    get hasUnpublishedChanges(): boolean {
        const live = this.publishedVersion as ShopPostVersion | null | undefined;
        if (!live) return true;
        const titles = (this.translations as ShopPostTranslation[] | undefined) ?? [];
        const draftTitle = (locale: "fa" | "en") => titles.find((row) => row.locale === locale)?.title ?? null;
        /** A cleared English title is `""` on the draft row and `null` on the version. */
        const draftEn = draftTitle("en")?.trim() || null;
        return live.documentHash !== this.draftHash || live.titleFa !== draftTitle("fa") || (live.titleEn ?? null) !== draftEn;
    }
}
