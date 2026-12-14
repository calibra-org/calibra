import { BaseSchema } from "@adonisjs/lucid/schema";

/**
 * A scheduled post publishes the titles it had when it was scheduled, not the draft titles of the
 * moment the job runs: `scheduled_titles` (`{ fa, en }`) is snapshotted next to `scheduled_document`.
 * A post already scheduled takes its current draft titles (the migrating role bypasses RLS).
 */
export default class extends BaseSchema {
    async up() {
        this.schema.raw(`ALTER TABLE shop_posts ADD COLUMN scheduled_titles jsonb`);
        this.schema.raw(
            `UPDATE shop_posts p SET scheduled_titles = jsonb_build_object(
                'fa', coalesce((SELECT t.title FROM shop_post_translations t WHERE t.post_id = p.id AND t.locale = 'fa'), ''),
                'en', nullif(btrim(coalesce((SELECT t.title FROM shop_post_translations t WHERE t.post_id = p.id AND t.locale = 'en'), '')), '')
            ) WHERE p.scheduled_document IS NOT NULL`,
        );
    }

    async down() {
        this.schema.raw(`ALTER TABLE shop_posts DROP COLUMN IF EXISTS scheduled_titles`);
    }
}
