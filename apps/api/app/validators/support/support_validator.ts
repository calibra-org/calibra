import vine from "@vinejs/vine";

import { LINKED_REF_KINDS } from "#services/support/linked_refs";
import { MEMBER_IMPACTS, SUPPORT_LIMITS } from "#services/support/ticket_rules";
import { adminSupportTicketsView } from "#table_views/admin/support_tickets";

/**
 * Request shapes of the shop's support routes (`docs/support.md` §5). Lengths are a coarse first
 * gate; the body rules (plain text length, line count) run in `ticket_rules#bodyProblem` and answer
 * `E_TICKET_BODY`.
 */

const id = () => vine.number().withoutDecimals().min(1);

/** A raw light-markdown body: generous enough for markup, never unbounded. */
const rawBody = () => vine.string().maxLength(SUPPORT_LIMITS.bodyMax + 2000);

/** The list tabs «باز / منتظر پاسخ شما / حل‌شده / همه». */
export const SUPPORT_LIST_TABS = ["open", "awaiting_you", "solved", "all"] as const;
export type SupportListTab = (typeof SUPPORT_LIST_TABS)[number];

/** `GET /admin/support/tickets` (+ `/counts`): TableView grammar plus the tab, search and record facet. */
export const supportListValidator = adminSupportTicketsView.compileStrict({
    extras: {
        tab: vine.enum(SUPPORT_LIST_TABS).optional(),
        q: vine.string().trim().maxLength(120).optional(),
        linked: vine
            .string()
            .trim()
            .maxLength(40)
            .regex(/^[a-z]+:[1-9][0-9]{0,17}$/)
            .optional(),
    },
});

const linkedRef = () => vine.object({ kind: vine.enum(LINKED_REF_KINDS), id: id() });

/** `POST /admin/support/tickets` (`AdminSupportTicketCreate`). */
export const supportCreateValidator = vine.compile(
    vine.object({
        body: rawBody(),
        subject: vine.string().trim().maxLength(200).optional(),
        category_key: vine.string().trim().maxLength(32).optional(),
        /** Only the emergency flag; any other priority is derived on the server. */
        impact: vine.enum(MEMBER_IMPACTS).optional(),
        fields: vine.record(vine.any()).optional(),
        linked_refs: vine.array(linkedRef()).maxLength(SUPPORT_LIMITS.linkedRefsMax).optional(),
        context: vine.record(vine.any()).optional(),
        attachment_ids: vine.array(id()).maxLength(SUPPORT_LIMITS.attachmentsPerMessage).optional(),
        shared_with_shop: vine.boolean().optional(),
        cc_user_ids: vine.array(id()).maxLength(SUPPORT_LIMITS.ccMax).optional(),
        access_grant: vine.boolean().optional(),
    }),
);

/** `PATCH /admin/support/preferences`: per-channel switches. */
export const supportPrefsValidator = vine.compile(
    vine.object({
        in_app: vine.boolean().optional(),
        email: vine.boolean().optional(),
        sms: vine.boolean().optional(),
    }),
);

/** `POST /admin/support/tickets/{id}/messages` and `/followup`. */
export const supportReplyValidator = vine.compile(
    vine.object({
        body: rawBody(),
        attachment_ids: vine.array(id()).maxLength(SUPPORT_LIMITS.attachmentsPerMessage).optional(),
    }),
);

/** `POST /admin/support/tickets/{id}/escalate`. */
export const supportEscalateValidator = vine.compile(vine.object({ reason: vine.string().trim().maxLength(1000).optional() }));

/** `PUT /admin/support/tickets/{id}/csat`. */
export const supportCsatValidator = vine.compile(
    vine.object({
        score: vine.enum(["great", "okay", "unhappy"] as const),
        comment: vine.string().trim().maxLength(2000).nullable().optional(),
    }),
);

/** `PATCH /admin/support/tickets/{id}`. */
export const supportUpdateValidator = vine.compile(
    vine.object({
        shared_with_shop: vine.boolean().optional(),
        cc_user_ids: vine.array(id()).maxLength(SUPPORT_LIMITS.ccMax).optional(),
        access_grant: vine.boolean().optional(),
        muted: vine.boolean().optional(),
    }),
);

/** `POST /admin/support/tickets/{id}/read`. */
export const supportReadValidator = vine.compile(vine.object({ message_id: id().optional() }));

/** `GET /admin/support/suggest`. */
export const supportSuggestValidator = vine.compile(
    vine.object({
        q: vine.string().trim().maxLength(SUPPORT_LIMITS.bodyMax).optional(),
        category: vine.string().trim().maxLength(32).optional(),
        ref: vine
            .string()
            .trim()
            .maxLength(40)
            .regex(/^[a-z]+:[1-9][0-9]{0,17}$/)
            .optional(),
        route: vine.string().trim().maxLength(300).optional(),
    }),
);

/** `POST /admin/support/deflections`. */
export const supportDeflectValidator = vine.compile(
    vine.object({
        snippet_id: id().optional(),
        incident_id: id().optional(),
        category_key: vine.string().trim().maxLength(32).optional(),
        query: vine.string().trim().maxLength(2000).optional(),
    }),
);
