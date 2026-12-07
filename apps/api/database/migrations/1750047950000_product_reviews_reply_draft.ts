import { BaseSchema } from "@adonisjs/lucid/schema";

/**
 * AI-written review replies stay drafts until a person publishes them (`docs/mcp.md` §3.4, §5.3): a
 * reply written by a grant request is stored with `reply_draft = true`, every public read of reviews
 * hides a draft reply, and `POST /admin/reviews/:id/reply/publish` clears the flag.
 */
export default class extends BaseSchema {
    async up() {
        this.schema.raw(`ALTER TABLE product_reviews ADD COLUMN reply_draft boolean NOT NULL DEFAULT false`);
    }

    async down() {
        this.schema.raw(`ALTER TABLE product_reviews DROP COLUMN IF EXISTS reply_draft`);
    }
}
