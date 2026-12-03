import { BaseTransformer } from "@adonisjs/core/transformers";

import type OrderNote from "#models/order_note";
import type User from "#models/user";
import { actorPayload } from "#transformers/actor";

/**
 * `forAdmin` variant returns the full row including `visibility` + `author_user_id`. `forCustomer`
 * strips internal-only fields — controllers MUST also filter the query to `visibility = 'customer'`
 * before piping rows through this variant; this transformer guards the field set, not the row set.
 */
export default class OrderNoteTransformer extends BaseTransformer<OrderNote> {
    toObject() {
        return this.forAdmin();
    }

    forAdmin() {
        const note = this.resource;
        return {
            id: Number(note.id),
            order_id: Number(note.orderId),
            body: note.body,
            visibility: note.visibility,
            author_user_id: note.authorUserId === null ? null : Number(note.authorUserId),
            /** Who wrote it (`docs/detail-pages.md` §3.6 (5)); the author must be preloaded for the name. */
            actor: actorPayload(note.authorUserId, (note.$preloaded as { author?: User | null }).author ?? null),
            /** What wrote it when the system did (`refund_service` on older refunds); `null` for a typed note. */
            source:
                typeof (note.attributes as Record<string, unknown> | null)?.source === "string"
                    ? ((note.attributes as Record<string, unknown>).source as string)
                    : null,
            created_at: note.createdAt?.toISO() ?? null,
        };
    }

    forCustomer() {
        const note = this.resource;
        return {
            id: Number(note.id),
            body: note.body,
            created_at: note.createdAt?.toISO() ?? null,
        };
    }
}
