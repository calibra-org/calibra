import { pageSlugPath } from "@calibra/links";

import type ShopPage from "#models/shop_page";
import type ShopPageVersion from "#models/shop_page_version";
import type User from "#models/user";
import { personName } from "#services/composer/lock_service";
import { titleOf, translationOf } from "#services/pages/page_service";

/**
 * Response shapes of Pages (`AdminPageSummary`, `AdminPage`, `ComposerPageSummary`,
 * `ComposerPageVersion`). Picked field by field: the draft, its hash, the scheduled document and
 * actor ids never leave through these.
 */

type Person = Pick<User, "id" | "displayName" | "email">;

const iso = (value: { toISO(): string | null } | null | undefined) => (value ? value.toISO()! : null);

/** `AdminPageSummary`. `liveHash` is the live version's hash (`null` when never published). */
export function toAdminPageSummary(page: ShopPage, liveHash: string | null) {
    return {
        id: Number(page.id),
        slug: page.slug,
        url_path: pageSlugPath(page.slug),
        title: titleOf(page),
        visible: page.visible,
        display_status: page.displayStatus,
        has_unpublished_changes: liveHash === null || liveHash !== page.draftHash,
        noindex: page.noindex,
        template_key: page.templateKey,
        preset: page.preset,
        published_at: iso(page.publishedAt),
        scheduled_publish_at: iso(page.scheduledPublishAt),
        updated_at: iso(page.updatedAt)!,
        deleted_at: iso(page.deletedAt),
    };
}

function seoOf(page: ShopPage, locale: "fa" | "en") {
    const row = translationOf(page, locale);
    return { title: row?.seoTitle ?? null, description: row?.seoDescription ?? null };
}

/** `AdminPage`: the summary plus SEO, the OG image, old slugs and the shop's limits. */
export function toAdminPage(
    page: ShopPage,
    extra: {
        liveHash: string | null;
        oldSlugs: string[];
        composable: boolean;
        used: number;
        maxPages: number;
        ogImageUrl: string | null;
    },
) {
    return {
        ...toAdminPageSummary(page, extra.liveHash),
        seo: { fa: seoOf(page, "fa"), en: seoOf(page, "en") },
        og_image: page.ogImageId === null ? null : { media_id: Number(page.ogImageId) },
        og_image_url: extra.ogImageUrl,
        old_slugs: extra.oldSlugs,
        composable: extra.composable,
        limits: { max_pages: extra.maxPages, used: extra.used },
    };
}

/** `ComposerPageSummary`: what the editor's page switcher lists. */
export function toComposerPageSummary(page: ShopPage, liveHash: string | null) {
    return {
        id: Number(page.id),
        slug: page.slug,
        title: titleOf(page),
        visible: page.visible,
        display_status: page.displayStatus,
        has_unpublished_changes: liveHash === null || liveHash !== page.draftHash,
        scheduled_publish_at: iso(page.scheduledPublishAt),
        updated_at: iso(page.updatedAt)!,
    };
}

/** `ComposerPageDraft.page`: the summary plus what the editor's hints and publish dialog read. */
export function toComposerPageMeta(page: ShopPage, liveHash: string | null) {
    return {
        ...toComposerPageSummary(page, liveHash),
        preset: page.preset,
        seo: { fa: seoOf(page, "fa"), en: seoOf(page, "en") },
        published_at: iso(page.publishedAt),
    };
}

/** `ComposerPageVersion` (list row): mirrors `DesignVersion`, plus `page_id`. */
export function toPageVersion(version: ShopPageVersion, publishers: Map<number, Person>, currentId: number | null) {
    const publisher = version.publishedBy === null ? undefined : publishers.get(Number(version.publishedBy));
    return {
        id: Number(version.id),
        page_id: Number(version.pageId),
        number: version.number,
        source: version.source as "publish" | "restore" | "schedule",
        restored_from_id: version.restoredFromId === null ? null : Number(version.restoredFromId),
        note: version.note,
        published_by: publisher ? { id: Number(publisher.id), name: personName(publisher) } : null,
        published_at: version.createdAt.toISO()!,
        is_current: currentId !== null && Number(version.id) === currentId,
    };
}
