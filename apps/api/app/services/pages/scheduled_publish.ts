import logger from "@adonisjs/core/services/logger";
import db from "@adonisjs/lucid/services/db";
import { manifestFor } from "@calibra/composer/registry";
import { DateTime } from "luxon";

import { withJobTenantContext } from "#jobs/with_job_tenant_context";
import ShopPage from "#models/shop_page";
import { assertPublishable, publishPageDocument } from "#services/pages/page_design_service";
import { currentTenantId } from "#services/tenant_context";

/**
 * Scheduled page publishes (spec §6.6). Due rows are found across every shop on `postgres_admin`
 * (BYPASSRLS, like the boundaries sweep); each page is then published inside its own tenant context
 * (`withJobTenantContext`: RLS-scoped, after-commit busts) from the snapshot taken when the publish
 * was scheduled (`scheduled_document`, version `source: 'schedule'`). A page that no longer passes
 * the publish rules (its Persian title was removed) keeps its draft, loses the schedule and is logged.
 * Returns how many pages went live.
 */
export async function publishDuePages(now: Date = new Date()): Promise<number> {
    const due = (await db
        .connection("postgres_admin")
        .from("shop_pages")
        .whereNotNull("scheduled_publish_at")
        .where("scheduled_publish_at", "<=", now.toISOString())
        .whereNull("deleted_at")
        .orderBy("scheduled_publish_at", "asc")
        .limit(200)
        .select("id")) as Array<{ id: number | string }>;
    let published = 0;
    for (const row of due) {
        const id = Number(row.id);
        await withJobTenantContext("shop_pages", id, async () => {
            const page = await ShopPage.query()
                .where("id", id)
                .where("tenant_id", String(currentTenantId()))
                .forUpdate()
                .preload("translations")
                .first();
            if (!page || page.deletedAt !== null || page.scheduledPublishAt === null || !page.scheduledDocument) return;
            if (page.scheduledPublishAt > DateTime.fromJSDate(now)) return;
            const manifest = manifestFor(page.templateKey);
            try {
                if (manifest) assertPublishable(null, page, page.scheduledDocument, manifest);
            } catch (error) {
                logger.warn({ err: error, page_id: id }, "pages-publish: scheduled page no longer publishable; schedule cleared");
                page.scheduledPublishAt = null;
                page.scheduledDocument = null;
                page.scheduledBy = null;
                await page.save();
                return;
            }
            const actor = page.scheduledBy === null ? null : Number(page.scheduledBy);
            await publishPageDocument(page, page.scheduledDocument, actor, { source: "schedule" });
            published += 1;
        });
    }
    return published;
}
