import type { HttpContext } from "@adonisjs/core/http";

import { PageFieldException, PageRuleException } from "#exceptions/domain_exceptions";

/**
 * The fixed numbers and the error vocabulary of Pages (spec `apps/web/docs/pages.md` §2, §6.3).
 * Messages live in `resources/lang/{fa,en}/messages.json` under `pages.*`.
 */

/** Pages per shop, trashed ones included (a limit per plan is Later). */
export const MAX_SHOP_PAGES = 200;

/** Old slugs a page keeps (each redirects to it); renaming past the cap frees the oldest. */
export const SLUG_HISTORY_MAX = 10;

/** The actions `POST /admin/pages/bulk` runs (publishing stays in the Composer). */
export const PAGE_BULK_ACTIONS = ["trash", "restore", "hide", "show", "delete", "duplicate"] as const;
export type PageBulkAction = (typeof PAGE_BULK_ACTIONS)[number];

/** Most pages one bulk request may name. */
export const PAGE_BULK_MAX = 100;

/** `pg` reports a unique violation with this SQLSTATE. */
export const UNIQUE_VIOLATION = "23505";

/** Whether `error` is a Postgres unique violation. */
export function isUniqueViolation(error: unknown): boolean {
    return (error as { code?: unknown } | null)?.code === UNIQUE_VIOLATION;
}

function message(ctx: HttpContext | null, key: string, fallback: string, data: Record<string, unknown> = {}): string {
    return ctx ? ctx.i18n.t(`messages.pages.${key}`, data, fallback) : fallback;
}

/** 404 `E_PAGE_NOT_FOUND`. */
export function pageNotFound(ctx: HttpContext | null): PageRuleException {
    return new PageRuleException("E_PAGE_NOT_FOUND", message(ctx, "not_found", "Page not found."), 404);
}

/** 409 `E_PAGE_TRASHED`: an editor write (or a visibility change) on a page in the trash. */
export function pageTrashed(ctx: HttpContext | null): PageRuleException {
    return new PageRuleException("E_PAGE_TRASHED", message(ctx, "trashed", "This page is in the trash."), 409);
}

/** 409 `E_PAGE_NEVER_PUBLISHED`: a page can be shown only after its first publish. */
export function pageNeverPublished(ctx: HttpContext | null): PageRuleException {
    return new PageRuleException(
        "E_PAGE_NEVER_PUBLISHED",
        message(ctx, "never_published", "Publish this page in the editor before showing it on your store."),
        409,
    );
}

/** 409 `E_PAGE_NOT_TRASHED`: delete permanently only from the trash. */
export function pageNotTrashed(ctx: HttpContext | null): PageRuleException {
    return new PageRuleException(
        "E_PAGE_NOT_TRASHED",
        message(ctx, "not_trashed", "Move this page to the trash before deleting it."),
        409,
    );
}

/** 409 `E_PAGE_REFERENCED` with the places that still link to it. */
export function pageReferenced(ctx: HttpContext | null, references: unknown[]): PageRuleException {
    return new PageRuleException(
        "E_PAGE_REFERENCED",
        message(ctx, "referenced", "Other parts of your store still link to this page. Remove those links first."),
        409,
        { references },
    );
}

/** 422 `E_PAGES_LIMIT`. */
export function pagesLimit(ctx: HttpContext | null): PageRuleException {
    return new PageRuleException(
        "E_PAGES_LIMIT",
        message(ctx, "limit", "A shop can have at most {max} pages.", { max: MAX_SHOP_PAGES }),
        422,
        { max: MAX_SHOP_PAGES },
    );
}

/** 422 `E_PAGE_NOT_PUBLISHABLE` with the issues (empty page, placeholders left). */
export function pageNotPublishable(ctx: HttpContext | null, issues: unknown[]): PageRuleException {
    return new PageRuleException(
        "E_PAGE_NOT_PUBLISHABLE",
        message(ctx, "not_publishable", "This page isn't ready to publish yet."),
        422,
        { issues },
    );
}

/** 422 `E_PAGE_TITLE_REQUIRED`: a page needs a Persian title to be published. */
export function pageTitleRequired(ctx: HttpContext | null): PageRuleException {
    return new PageRuleException(
        "E_PAGE_TITLE_REQUIRED",
        message(ctx, "title_required", "Give this page a Persian title before publishing it."),
        422,
    );
}

/** 422 field errors on `slug`. */
export function slugInvalid(ctx: HttpContext | null, field = "slug"): PageFieldException {
    return new PageFieldException(
        "E_PAGE_SLUG_INVALID",
        field,
        message(ctx, "slug_invalid", "Use letters, digits and dashes for the address, with at least one letter."),
    );
}

export function slugTaken(ctx: HttpContext | null, field = "slug"): PageFieldException {
    return new PageFieldException(
        "E_PAGE_SLUG_TAKEN",
        field,
        message(ctx, "slug_taken", "Another page uses this address (now or before). Choose another one."),
    );
}

/** 422 on `og_image_id`: not an image of this shop. */
export function mediaNotFound(ctx: HttpContext | null): PageFieldException {
    return new PageFieldException(
        "E_PAGE_MEDIA_NOT_FOUND",
        "og_image_id",
        message(ctx, "media_not_found", "Choose an image from your media library."),
    );
}
