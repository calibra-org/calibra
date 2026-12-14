import logger from "@adonisjs/core/services/logger";
import db from "@adonisjs/lucid/services/db";
import { DateTime } from "luxon";

import { withJobTenantContext } from "#jobs/with_job_tenant_context";
import ShopPost from "#models/shop_post";
import { recordAudit } from "#services/admin_audit_log_service";
import { assertPostPublishable, clearPostSchedule, publishPostDocument } from "#services/posts/post_document_service";
import { loadPostDetail } from "#services/posts/post_service";
import { currentTenantId } from "#services/tenant_context";

/** A scheduled post that keeps failing this long past its time loses its schedule (logged). */
export const POST_SCHEDULE_GIVE_UP_MS = 60 * 60 * 1000;

async function dropSchedule(post: ShopPost): Promise<void> {
    if (clearPostSchedule(post)) await post.save();
}

/**
 * Scheduled post publishes (blog spec §3.4), a copy of `publishDuePages`. Due rows are found across
 * every shop on `postgres_admin` (at most 200 a run); each post is then published inside its own
 * tenant context (`withJobTenantContext`: RLS-scoped, after-commit busts) from the body snapshot
 * and titles taken when the publish was scheduled (`scheduled_document`, `scheduled_titles`; version
 * `source: 'schedule'`), never the draft titles of the moment it runs: a draft edit after scheduling
 * (by staff or an AI grant, neither of which may publish) waits for an admin. Audited as
 * `posts.publish` with `source: schedule`; a snapshot identical to the live version only clears the
 * schedule and shows a hidden post (no version, no `posts.publish` row, not counted). Like every
 * publish, a scheduled one shows a hidden post. A post whose snapshot no longer passes the publish rules
 * keeps its draft, loses the schedule and is logged. One post failing never blocks the others; a post still failing
 * {@link POST_SCHEDULE_GIVE_UP_MS} past its time loses its schedule. Returns how many posts went live.
 */
export async function publishDuePosts(now: Date = new Date()): Promise<number> {
    const due = (await db
        .connection("postgres_admin")
        .from("shop_posts")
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
            await withJobTenantContext("shop_posts", id, async () => {
                const post = await ShopPost.query()
                    .where("id", id)
                    .where("tenant_id", String(currentTenantId()))
                    .forUpdate()
                    .first();
                if (!post || post.deletedAt !== null || post.scheduledPublishAt === null || !post.scheduledDocument) return;
                if (post.scheduledPublishAt > DateTime.fromJSDate(now)) return;
                await loadPostDetail(post);
                const document = post.scheduledDocument;
                const titles = post.scheduledTitles ?? { fa: "", en: null };
                try {
                    assertPostPublishable(null, post, document, titles);
                } catch (error) {
                    logger.warn(
                        { err: error, post_id: id },
                        "posts-publish: scheduled post no longer publishable; schedule cleared",
                    );
                    await dropSchedule(post);
                    return;
                }
                const actor = post.scheduledBy === null ? null : Number(post.scheduledBy);
                const { version, shown } = await publishPostDocument(post, document, actor, { source: "schedule", titles });
                if (version === null) {
                    if (shown) {
                        await recordAudit({
                            actorUserId: actor,
                            action: "posts.visibility",
                            entityKind: "shop_post",
                            entityId: post.id,
                            payload: { visible: true, source: "schedule" },
                        });
                    }
                    return;
                }
                await recordAudit({
                    actorUserId: actor,
                    action: "posts.publish",
                    entityKind: "shop_post",
                    entityId: post.id,
                    payload: { version: version.number, source: "schedule" },
                });
                published += 1;
            });
        } catch (error) {
            const overdue = now.getTime() - new Date(row.scheduled_publish_at).getTime() > POST_SCHEDULE_GIVE_UP_MS;
            logger.error(
                { err: error, post_id: id, give_up: overdue },
                overdue ? "posts-publish: scheduled post kept failing; schedule cleared" : "posts-publish: scheduled post failed",
            );
            if (!overdue) continue;
            try {
                await withJobTenantContext("shop_posts", id, async () => {
                    const post = await ShopPost.query().where("id", id).where("tenant_id", String(currentTenantId())).first();
                    if (post) await dropSchedule(post);
                });
            } catch (clearError) {
                logger.error({ err: clearError, post_id: id }, "posts-publish: could not clear a failing schedule");
            }
        }
    }
    return published;
}
