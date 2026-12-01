import logger from "@adonisjs/core/services/logger";
import db from "@adonisjs/lucid/services/db";
import { manifestFor } from "@calibra/composer/registry";
import { DateTime } from "luxon";

import { withJobTenantContext } from "#jobs/with_job_tenant_context";
import ShopPage from "#models/shop_page";
import { recordAudit } from "#services/admin_audit_log_service";
import { assertPublishable, publishPageDocument } from "#services/pages/page_design_service";
import { currentTenantId } from "#services/tenant_context";

/** A scheduled page that keeps failing this long past its time loses its schedule (logged). */
export const SCHEDULE_GIVE_UP_MS = 60 * 60 * 1000;

async function clearSchedule(page: ShopPage): Promise<void> {
    page.scheduledPublishAt = null;
    page.scheduledDocument = null;
    page.scheduledBy = null;
    page.scheduledShow = false;
    await page.save();
}

/**
 * Scheduled page publishes (spec §6.6). Due rows are found across every shop on `postgres_admin`
 * (BYPASSRLS, like the boundaries sweep); each page is then published inside its own tenant context
 * (`withJobTenantContext`: RLS-scoped, after-commit busts) from the snapshot taken when the publish
 * was scheduled (`scheduled_document`, version `source: 'schedule'`), showing a hidden page when the
 * owner chose "publish and show" (`scheduled_show`), and audited as `composer.page.publish` with
 * `source: schedule`. A page that no longer passes the publish rules (its Persian title was removed)
 * keeps its draft, loses the schedule and is logged. One page failing never blocks the others: the
 * error is logged and the loop goes on; a page still failing {@link SCHEDULE_GIVE_UP_MS} past its
 * time loses its schedule, so it cannot sit first in the queue forever. Returns how many pages went
 * live.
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
        .select("id", "scheduled_publish_at")) as Array<{ id: number | string; scheduled_publish_at: Date | string }>;
    let published = 0;
    for (const row of due) {
        const id = Number(row.id);
        try {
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
                    logger.warn(
                        { err: error, page_id: id },
                        "pages-publish: scheduled page no longer publishable; schedule cleared",
                    );
                    await clearSchedule(page);
                    return;
                }
                const actor = page.scheduledBy === null ? null : Number(page.scheduledBy);
                const show = page.scheduledShow;
                const version = await publishPageDocument(page, page.scheduledDocument, actor, { source: "schedule", show });
                await recordAudit({
                    actorUserId: actor,
                    action: "composer.page.publish",
                    entityKind: "shop_page",
                    entityId: page.id,
                    payload: { version: version?.number ?? null, show, source: "schedule" },
                });
                published += 1;
            });
        } catch (error) {
            const overdue = now.getTime() - new Date(row.scheduled_publish_at).getTime() > SCHEDULE_GIVE_UP_MS;
            logger.error(
                { err: error, page_id: id, give_up: overdue },
                overdue ? "pages-publish: scheduled page kept failing; schedule cleared" : "pages-publish: scheduled page failed",
            );
            if (!overdue) continue;
            try {
                await withJobTenantContext("shop_pages", id, async () => {
                    const page = await ShopPage.query().where("id", id).where("tenant_id", String(currentTenantId())).first();
                    if (page) await clearSchedule(page);
                });
            } catch (clearError) {
                logger.error({ err: clearError, page_id: id }, "pages-publish: could not clear a failing schedule");
            }
        }
    }
    return published;
}
