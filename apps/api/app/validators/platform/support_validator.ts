import vine from "@vinejs/vine";

import { SYSTEM_VIEWS } from "#services/support/console_tickets";
import { WEEKDAYS } from "#services/support/sla_calendar";
import { SLA_CLOCKS } from "#services/support/sla_policy";
import {
    FEATURE_REQUEST_STATUSES,
    INCIDENT_STATUSES,
    OPERATOR_SETTABLE_STATUSES,
    SUPPORT_LIMITS,
    TICKET_PRIORITIES,
} from "#services/support/ticket_rules";
import { platformSupportTicketsView } from "#table_views/platform/support_tickets";

/**
 * Request validators of Raayti Support's console API (`docs/support.md` §3). The write rules
 * (versions, transitions, ownership of shared settings) live in the services; these only shape input.
 */

const id = () => vine.number().withoutDecimals().min(1);
const settable = OPERATOR_SETTABLE_STATUSES as unknown as readonly string[];
const priorities = TICKET_PRIORITIES as unknown as readonly string[];
const key = () =>
    vine
        .string()
        .trim()
        .regex(/^[a-z][a-z0-9_]{1,31}$/);
const tags = () =>
    vine.array(vine.string().trim().minLength(1).maxLength(SUPPORT_LIMITS.tagMaxLength)).maxLength(SUPPORT_LIMITS.tagsMax);
const localized = () =>
    vine.object({ fa: vine.string().trim().minLength(1).maxLength(80), en: vine.string().trim().maxLength(80).optional() });

/** A comma-separated list as a string array. */
const list = () =>
    vine
        .string()
        .trim()
        .maxLength(400)
        .transform((value) =>
            value
                .split(",")
                .map((v) => v.trim())
                .filter(Boolean)
                .slice(0, 20),
        );

export const consoleTicketsListValidator = platformSupportTicketsView.compileStrict({
    extras: {
        view: vine.enum(SYSTEM_VIEWS).optional(),
        view_id: id().optional(),
        q: vine.string().trim().maxLength(200).optional(),
        status: list().optional(),
        priority: list().optional(),
        category: list().optional(),
        team: list().optional(),
        assignee: vine
            .string()
            .trim()
            .regex(/^(me|none|[1-9]\d{0,17})$/)
            .optional(),
        shop: id().optional(),
        tier: vine.string().trim().maxLength(32).optional(),
        tag: vine.string().trim().maxLength(SUPPORT_LIMITS.tagMaxLength).optional(),
        sla: vine.enum(["breached", "due_soon"] as const).optional(),
        spam: vine.boolean().optional(),
        emergency: vine.boolean().optional(),
    },
});

export const patchTicketValidator = vine.compile(
    vine.object({
        version: vine.number().withoutDecimals().min(1).optional(),
        status: vine.enum(settable).optional(),
        priority: vine.enum(priorities).optional(),
        category_key: key().optional(),
        team_key: key().nullable().optional(),
        assignee_id: id().nullable().optional(),
        tags: tags().optional(),
        snoozed_until: vine.string().trim().maxLength(40).nullable().optional(),
        spam: vine.boolean().optional(),
        incident_id: id().nullable().optional(),
        feature_request_id: id().nullable().optional(),
    }),
);

export const consoleReplyValidator = vine.compile(
    vine.object({
        body: vine.string().trim().minLength(1).maxLength(SUPPORT_LIMITS.bodyMax),
        visibility: vine.enum(["public", "internal"] as const),
        last_seen_message_id: id().nullable().optional(),
        then_status: vine.enum(settable).nullable().optional(),
        mentions: vine.array(id()).maxLength(20).optional(),
        attachment_ids: vine.array(id()).maxLength(SUPPORT_LIMITS.attachmentsPerMessage).optional(),
        macro_id: id().nullable().optional(),
    }),
);

export const presenceValidator = vine.compile(
    vine.object({
        state: vine.enum(["viewing", "typing"] as const),
        visibility: vine.enum(["public", "internal"] as const).optional(),
    }),
);

export const mergeValidator = vine.compile(vine.object({ target_id: id() }));

export const bulkValidator = vine.compile(
    vine.object({
        ids: vine.array(id()).minLength(1).maxLength(100),
        action: vine.enum(["assign", "status", "priority", "team", "tags", "incident", "macro"] as const),
        assignee_id: id().nullable().optional(),
        status: vine.enum(settable).optional(),
        priority: vine.enum(priorities).optional(),
        team_key: key().optional(),
        add_tags: tags().optional(),
        remove_tags: tags().optional(),
        incident_id: id().nullable().optional(),
        macro_id: id().optional(),
    }),
);

export const availabilityValidator = vine.compile(vine.object({ away: vine.boolean() }));

export const seenValidator = vine.compile(
    vine.object({ mentions: vine.boolean().optional(), tickets: vine.boolean().optional() }),
);

export const macroPreviewValidator = vine.compile(vine.object({ macro_id: id() }));

export const createConsoleTicketAttachmentValidator = vine.compile(vine.object({ ticket_id: id() }));

export const macroValidator = vine.compile(
    vine.object({
        title: vine.string().trim().minLength(1).maxLength(120).optional(),
        body: vine.string().minLength(1).maxLength(SUPPORT_LIMITS.bodyMax).optional(),
        category_key: key().nullable().optional(),
        shared: vine.boolean().optional(),
        actions: vine
            .object({
                status: vine.enum(settable).optional(),
                priority: vine.enum(priorities).optional(),
                tags: tags().optional(),
                team: key().optional(),
            })
            .optional(),
        position: vine.number().withoutDecimals().min(0).max(100_000).optional(),
        active: vine.boolean().optional(),
    }),
);

export const viewValidator = vine.compile(
    vine.object({
        name: vine.string().trim().minLength(1).maxLength(80).optional(),
        filters: vine.object({}).allowUnknownProperties().optional(),
        shared: vine.boolean().optional(),
        position: vine.number().withoutDecimals().min(0).max(100_000).optional(),
    }),
);

const categoryField = vine.object({
    key: key(),
    kind: vine.enum(["gateway", "domain", "order", "text", "textarea"] as const),
    label: vine.object({ fa: vine.string().trim().minLength(1).maxLength(80), en: vine.string().trim().maxLength(80) }),
    required: vine.boolean(),
});

export const categoryValidator = vine.compile(
    vine.object({
        key: key().optional(),
        name: localized().optional(),
        icon: vine.string().trim().maxLength(64).optional(),
        keywords: vine.array(vine.string().trim().maxLength(64)).maxLength(50).optional(),
        route_prefixes: vine.array(vine.string().trim().maxLength(120)).maxLength(20).optional(),
        fields: vine.array(categoryField).maxLength(SUPPORT_LIMITS.fieldsMax).optional(),
        default_team: key().nullable().optional(),
        default_priority: vine.enum(priorities).optional(),
        active: vine.boolean().optional(),
    }),
);

export const reorderValidator = vine.compile(vine.object({ ids: vine.array(id()).minLength(1).maxLength(200) }));

export const teamValidator = vine.compile(
    vine.object({
        key: key().optional(),
        name: localized().optional(),
        active: vine.boolean().optional(),
        position: vine.number().withoutDecimals().min(0).max(100_000).optional(),
        members: vine
            .array(vine.object({ platform_user_id: id(), is_lead: vine.boolean().optional() }))
            .maxLength(100)
            .optional(),
    }),
);

const minutes = () =>
    vine
        .number()
        .withoutDecimals()
        .min(1)
        .max(60 * 24 * 60);

export const slaPolicyValidator = vine.compile(
    vine.object({
        plan_tier: vine.string().trim().minLength(1).maxLength(32).optional(),
        priority: vine.enum(priorities).optional(),
        first_response_min: minutes().optional(),
        next_response_min: minutes().optional(),
        resolution_min: minutes().optional(),
        clock: vine.enum(SLA_CLOCKS).optional(),
    }),
);

const clock = () =>
    vine
        .string()
        .trim()
        .regex(/^([01]\d|2[0-3]):[0-5]\d$/);

export const calendarValidator = vine.compile(
    vine.object({
        weekly: vine
            .object(
                Object.fromEntries(
                    WEEKDAYS.map((day) => [
                        day,
                        vine
                            .array(vine.object({ start: clock(), end: clock() }))
                            .maxLength(4)
                            .optional(),
                    ]),
                ),
            )
            .optional(),
        half_day_end: clock().optional(),
    }),
);

const ymd = () =>
    vine
        .string()
        .trim()
        .regex(/^\d{4}-\d{2}-\d{2}$/);

export const holidayValidator = vine.compile(
    vine.object({
        date: ymd().optional(),
        title: vine.string().trim().minLength(1).maxLength(160).optional(),
        kind: vine.enum(["fixed", "lunar", "custom"] as const).optional(),
        half_day: vine.boolean().optional(),
    }),
);

export const holidayListValidator = vine.compile(vine.object({ from: ymd().optional(), to: ymd().optional() }));

export const snippetValidator = vine.compile(
    vine.object({
        category_key: key().nullable().optional(),
        title: vine.string().trim().minLength(1).maxLength(160).optional(),
        body: vine.string().minLength(1).maxLength(4000).optional(),
        keywords: vine.array(vine.string().trim().maxLength(64)).maxLength(50).optional(),
        route_prefix: vine.string().trim().maxLength(120).nullable().optional(),
        position: vine.number().withoutDecimals().min(0).max(100_000).optional(),
        active: vine.boolean().optional(),
    }),
);

export const incidentValidator = vine.compile(
    vine.object({
        title: vine.string().trim().minLength(1).maxLength(160).optional(),
        body: vine.string().trim().maxLength(4000).optional(),
        status: vine.enum(INCIDENT_STATUSES).optional(),
        affected_categories: vine.array(key()).maxLength(20).optional(),
    }),
);

export const incidentUpdateValidator = vine.compile(
    vine.object({ status: vine.enum(INCIDENT_STATUSES), body: vine.string().trim().maxLength(4000) }),
);

export const incidentListValidator = vine.compile(vine.object({ active: vine.boolean().optional() }));

export const featureValidator = vine.compile(
    vine.object({
        title: vine.string().trim().minLength(1).maxLength(160).optional(),
        body: vine.string().trim().maxLength(4000).optional(),
        status: vine.enum(FEATURE_REQUEST_STATUSES).optional(),
        category_key: key().nullable().optional(),
    }),
);

export const featureListValidator = vine.compile(
    vine.object({ status: vine.enum(FEATURE_REQUEST_STATUSES).optional(), q: vine.string().trim().maxLength(120).optional() }),
);

export const reportValidator = vine.compile(
    vine.object({ from: vine.date({ formats: { utc: true } }).optional(), to: vine.date({ formats: { utc: true } }).optional() }),
);

export const macroListValidator = vine.compile(
    vine.object({
        q: vine.string().trim().maxLength(120).optional(),
        category: key().optional(),
        include_inactive: vine.boolean().optional(),
    }),
);

export const snippetListValidator = vine.compile(vine.object({ category: key().optional() }));
