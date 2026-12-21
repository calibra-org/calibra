import logger from "@adonisjs/core/services/logger";
import type { QueryClientContract } from "@adonisjs/lucid/types/database";
import { DateTime } from "luxon";

import type { SupportMailMoment } from "#mails/support_mails";
import { deliverStaffMessage } from "#services/accounts/staff_delivery";
import { ephemeralStore } from "#services/ephemeral_store";
import { ShopMembers, type ShopMember } from "#services/members/shop_members";
import { normalizeIranianMobile } from "#services/messaging/phone";
import { QUIET_HOURS_DEFAULTS, quietHoursRelease } from "#services/messaging/quiet_hours";
import { type AdminNotificationType, notifyAdmins } from "#services/notifications/admin_notifier";
import { adminShopUrl } from "#services/platform/admin_url";
import { notifyOperatorText } from "#services/platform/operator_notifier";
import { type SupportChannel, withChannelOn } from "#services/support/notification_prefs";
import { loadIncident } from "#services/support/support_catalog";
import { SUPPORT_LIMITS } from "#services/support/ticket_rules";
import { maybeTenantContext } from "#services/tenant_context";

/**
 * Who hears what from Raayti Support, and how (`docs/support.md` §2 "Notifications for the
 * requester", owner decision §7.3). Producers call {@link dispatchSupportNotify}; the work runs in
 * `SupportNotifyJob` after the producing transaction commits, in the ticket's tenant context.
 *
 * | Moment | In-app | SMS | Email |
 * |---|---|---|---|
 * | operator public reply | yes | if still unread after 10 min (urgent: at once) | yes |
 * | «منتظر پاسخ شما» | yes | yes | yes |
 * | reminder (3 business days waiting) | yes | yes | yes |
 * | solved (with CSAT) | yes | yes | yes |
 * | incident update | yes | once per incident | yes |
 * | feature shipped | yes | no | yes |
 *
 * Recipients are the ticket's participants (requester and CC) who are live members and did not mute
 * it, never the person who caused the moment; each channel then skips the members who switched it
 * off (`notification_prefs`). A spam ticket notifies nobody. Non-urgent SMS waits out
 * the night (22:00–08:00 Tehran). Every channel fails on its own and is only logged.
 */

/** A moment a ticket's members hear about. */
export type TicketMoment = "replied" | "awaiting_you" | "reminder" | "solved" | "feature_shipped";

/** Why the operators are alerted out of band (Bale + the ops SMS line). */
export type OperatorAlertReason = "urgent_ticket" | "escalated" | "csat_unhappy";

export type SupportNotifyPayload =
    | {
          kind: "members";
          tenantId: number;
          ticketId: number;
          moment: TicketMoment;
          /** The public message the moment is about (a reply), for the excerpt and the unread check. */
          messageId?: number | null;
          /** Who caused it; never notified. */
          actorUserId?: number | null;
          /** Feature-request title for `feature_shipped`. */
          title?: string | null;
      }
    | { kind: "unread_sms"; tenantId: number; ticketId: number; messageId: number }
    | {
          kind: "sms";
          tenantId: number;
          ticketId: number;
          moment: TicketMoment;
          userIds: number[];
          /** The reply the SMS is about: a member who read it before the hold ended is skipped. */
          messageId?: number | null;
      }
    | { kind: "incident_update"; tenantId: number; incidentId: number }
    | { kind: "incident_sms"; tenantId: number; incidentId: number; userIds: number[] }
    | { kind: "operators"; tenantId: number; ticketId: number; reason: OperatorAlertReason };

/** Tunables; tests shorten the unread wait. */
export const supportNotifyConfig = {
    unreadSmsDelayMs: SUPPORT_LIMITS.smsUnreadAfterMinutes * 60_000,
    /** The undo window before operators hear of a new ticket. */
    undoWindowMs: SUPPORT_LIMITS.undoWindowSeconds * 1000,
    /** The clock quiet hours are decided on; tests pin it to a Tehran day or night. */
    clock: (): Date => new Date(),
};

const IN_APP: Record<TicketMoment, { type: AdminNotificationType; key: string }> = {
    replied: { type: "support.replied", key: "replied" },
    awaiting_you: { type: "support.awaiting_you", key: "awaiting_you" },
    reminder: { type: "support.awaiting_you", key: "reminder" },
    solved: { type: "support.solved", key: "solved" },
    feature_shipped: { type: "support.feature_shipped", key: "feature_shipped" },
};

const PERSIAN_DIGITS = "۰۱۲۳۴۵۶۷۸۹";

/** Latin digits → Persian, for SMS text (never inside a URL). */
export function persianDigits(value: string | number): string {
    return String(value).replace(/[0-9]/g, (digit) => PERSIAN_DIGITS[Number(digit)]!);
}

/** The SMS text of a moment: short, Persian, with the deep link last. */
export function supportSmsText(
    moment: TicketMoment | "incident_update",
    input: { number?: number; url: string; title?: string; status?: string },
): string {
    const n = input.number === undefined ? "" : persianDigits(input.number);
    switch (moment) {
        case "replied":
            return `رایتی: پاسخ تازه در تیکت #${n}\n${input.url}`;
        case "awaiting_you":
            return `رایتی: تیکت #${n} منتظر پاسخ شماست.\n${input.url}`;
        case "reminder":
            return `رایتی: یادآوری، تیکت #${n} هنوز منتظر پاسخ شماست.\n${input.url}`;
        case "solved":
            return `رایتی: تیکت #${n} حل شد. نظرتان را بگویید:\n${input.url}`;
        case "incident_update":
            return `رایتی: ${input.title ?? ""}${input.status ? ` (${input.status})` : ""}\n${input.url}`;
        case "feature_shipped":
            return `رایتی: قابلیت درخواستی شما آماده شد.\n${input.url}`;
    }
}

const INCIDENT_STATUS_FA: Record<string, string> = {
    investigating: "در حال بررسی",
    identified: "علت پیدا شد",
    monitoring: "در حال پایش",
    resolved: "برطرف شد",
};

/**
 * Queues the work once the current transaction commits (at once outside one); `delayMs` defers it
 * (the undo window, the unread wait, the end of the night).
 */
export function dispatchSupportNotify(payload: SupportNotifyPayload, delayMs = 0): void {
    const dispatch = async () => {
        try {
            const { default: SupportNotifyJob } = await import("#jobs/support_notify_job");
            const dispatcher = SupportNotifyJob.dispatch(payload);
            if (delayMs > 0) dispatcher.in(delayMs);
            await dispatcher;
        } catch (error) {
            logger.error({ err: error, kind: payload.kind }, "support notify dispatch failed");
        }
    };
    const trx = maybeTenantContext()?.trx;
    if (trx && !trx.isCompleted) {
        trx.after("commit", dispatch);
        return;
    }
    void dispatch();
}

interface TicketRow {
    id: number;
    number: number;
    subject: string;
    priority: string;
    spam: boolean;
    status: string;
    notify_operators_at: Date | null;
    category_key: string;
}

interface ShopRow {
    name: string;
    slug: string;
}

async function loadTicket(client: QueryClientContract, tenantId: number, ticketId: number): Promise<TicketRow | null> {
    const row = (await client
        .from("support_tickets")
        .where("tenant_id", tenantId)
        .where("id", ticketId)
        .select("id", "number", "subject", "priority", "spam", "status", "notify_operators_at", "category_key")
        .first()) as TicketRow | null;
    return row ? { ...row, id: Number(row.id), number: Number(row.number) } : null;
}

async function loadShop(client: QueryClientContract, tenantId: number): Promise<ShopRow> {
    const row = (await client.from("tenants").where("id", tenantId).select("name", "slug").first()) as ShopRow | null;
    return row ?? { name: "", slug: "" };
}

/** Live, unmuted participants of a ticket, minus `exclude`, with their contacts. */
async function recipientsOf(
    client: QueryClientContract,
    tenantId: number,
    ticketId: number,
    exclude: number | null,
): Promise<ShopMember[]> {
    const rows = (await client
        .from("support_ticket_participants")
        .where("tenant_id", tenantId)
        .where("ticket_id", ticketId)
        .where("notify_muted", false)
        .select("user_id")) as Array<{ user_id: number | string }>;
    const wanted = new Set(rows.map((row) => Number(row.user_id)).filter((id) => id !== exclude));
    if (wanted.size === 0) return [];
    const members = await ShopMembers.members(tenantId, { client });
    return members.filter((member) => wanted.has(member.userId));
}

/** The members of `members` who keep `channel` on. */
async function onChannel(
    client: QueryClientContract,
    tenantId: number,
    members: ShopMember[],
    channel: SupportChannel,
): Promise<ShopMember[]> {
    const keep = await withChannelOn(
        client,
        tenantId,
        members.map((member) => member.userId),
        channel,
    );
    return members.filter((member) => keep.has(member.userId));
}

function ticketUrl(shop: ShopRow, ticketId: number, query = ""): string {
    return adminShopUrl(shop.slug, `/support/${ticketId}${query}`);
}

function mailLocale(member: ShopMember): "fa" | "en" {
    return member.locale === "en" ? "en" : "fa";
}

/** When a non-urgent SMS may go out: now, or the end of the night (Tehran). */
export function smsReleaseAt(now: Date, urgent: boolean): Date | null {
    if (urgent) return null;
    return quietHoursRelease(DateTime.fromJSDate(now), QUIET_HOURS_DEFAULTS)?.toJSDate() ?? null;
}

async function sendSms(members: ShopMember[], text: string): Promise<void> {
    for (const member of members) {
        const to = normalizeIranianMobile(member.phone);
        if (!to) continue;
        try {
            await deliverStaffMessage({ kind: "support_sms", to, text });
        } catch (error) {
            logger.warn({ err: String(error), user_id: member.userId }, "support sms failed");
        }
    }
}

async function sendMail(
    members: ShopMember[],
    build: (member: ShopMember) => Parameters<typeof deliverStaffMessage>[0] | null,
): Promise<void> {
    for (const member of members) {
        if (!member.email) continue;
        const message = build(member);
        if (!message) continue;
        try {
            await deliverStaffMessage(message);
        } catch (error) {
            logger.warn({ err: String(error), user_id: member.userId }, "support mail failed");
        }
    }
}

/** SMS now, or held to the end of the night as a delayed `sms` job. */
async function smsOrHold(
    payload: { tenantId: number; ticketId: number; moment: TicketMoment; messageId?: number | null },
    members: ShopMember[],
    ticket: TicketRow,
    shop: ShopRow,
): Promise<void> {
    if (members.length === 0) return;
    const release = smsReleaseAt(supportNotifyConfig.clock(), ticket.priority === "urgent");
    if (release) {
        dispatchSupportNotify(
            { ...payload, kind: "sms", userIds: members.map((m) => m.userId) },
            Math.max(0, release.getTime() - supportNotifyConfig.clock().getTime()),
        );
        return;
    }
    const url = ticketUrl(shop, ticket.id, payload.moment === "solved" ? "?rate=1" : "");
    await sendSms(members, supportSmsText(payload.moment, { number: ticket.number, url }));
}

async function messageInfo(client: QueryClientContract, tenantId: number, messageId: number | null | undefined) {
    if (!messageId) return null;
    const row = (await client
        .from("support_ticket_messages as m")
        .leftJoin("platform_users as p", "p.id", "m.author_platform_user_id")
        .where("m.tenant_id", tenantId)
        .where("m.id", messageId)
        .where("m.visibility", "public")
        .select("m.body_text", "p.name as agent_name")
        .first()) as { body_text: string; agent_name: string | null } | null;
    if (!row) return null;
    const text = [...row.body_text].slice(0, 600).join("");
    return {
        excerpt: text.length < row.body_text.length ? `${text}…` : text,
        agentName: row.agent_name?.trim().split(/\s+/)[0] ?? null,
    };
}

async function runMembers(
    client: QueryClientContract,
    payload: Extract<SupportNotifyPayload, { kind: "members" }>,
): Promise<void> {
    const ticket = await loadTicket(client, payload.tenantId, payload.ticketId);
    if (!ticket || ticket.spam) return;
    const members = await recipientsOf(client, payload.tenantId, ticket.id, payload.actorUserId ?? null);
    if (members.length === 0) return;
    const shop = await loadShop(client, payload.tenantId);
    const info = await messageInfo(client, payload.tenantId, payload.messageId);
    const inApp = IN_APP[payload.moment];
    const inAppMembers = await onChannel(client, payload.tenantId, members, "in_app");
    if (inAppMembers.length > 0)
        await notifyAdmins({
            type: inApp.type,
            titleKey: `notifications.support.${inApp.key}.title`,
            bodyKey: `notifications.support.${inApp.key}.body`,
            params: {
                number: ticket.number,
                subject: ticket.subject,
                agent: info?.agentName ?? "",
                title: payload.title ?? "",
                days: SUPPORT_LIMITS.autoSolveAfterBusinessDays - SUPPORT_LIMITS.reminderAfterBusinessDays,
            },
            entityKind: "support_ticket",
            entityId: ticket.id,
            userIds: inAppMembers.map((member) => member.userId),
            dedupeKey: payload.moment === "replied" ? null : `support:${ticket.id}:${payload.moment}`,
        });
    await sendMail(await onChannel(client, payload.tenantId, members, "email"), (member) => ({
        kind: "support_mail",
        to: member.email!,
        mail: {
            to: member.email!,
            locale: mailLocale(member),
            moment: payload.moment as SupportMailMoment,
            ticket: { id: ticket.id, number: ticket.number, subject: ticket.subject },
            shopName: shop.name,
            url: ticketUrl(shop, ticket.id),
            agentName: info?.agentName ?? null,
            excerpt: info?.excerpt ?? null,
            csatUrls:
                payload.moment === "solved"
                    ? {
                          great: ticketUrl(shop, ticket.id, "?rate=great"),
                          okay: ticketUrl(shop, ticket.id, "?rate=okay"),
                          unhappy: ticketUrl(shop, ticket.id, "?rate=unhappy"),
                      }
                    : null,
            autoSolveDays: SUPPORT_LIMITS.autoSolveAfterBusinessDays - SUPPORT_LIMITS.reminderAfterBusinessDays,
            title: payload.title ?? null,
        },
    }));
    if (payload.moment === "feature_shipped") return;
    if (payload.moment === "replied" && ticket.priority !== "urgent") {
        if (payload.messageId) {
            dispatchSupportNotify(
                { kind: "unread_sms", tenantId: payload.tenantId, ticketId: ticket.id, messageId: payload.messageId },
                supportNotifyConfig.unreadSmsDelayMs,
            );
        }
        return;
    }
    await smsOrHold(
        { tenantId: payload.tenantId, ticketId: ticket.id, moment: payload.moment, messageId: payload.messageId ?? null },
        await onChannel(client, payload.tenantId, members, "sms"),
        ticket,
        shop,
    );
}

/**
 * The «still unread after 10 minutes» SMS for one operator reply. Skipped when a newer reply exists
 * (its own wait decides), and claimed through `support_tickets.unread_sms_message_id` so the delayed
 * job and the SLA sweep's catch-up never text twice for one reply.
 */
async function runUnreadSms(
    client: QueryClientContract,
    payload: Extract<SupportNotifyPayload, { kind: "unread_sms" }>,
): Promise<void> {
    const ticket = await loadTicket(client, payload.tenantId, payload.ticketId);
    if (!ticket || ticket.spam || ticket.status === "solved" || ticket.status === "closed") return;
    const newer = await client
        .from("support_ticket_messages")
        .where("tenant_id", payload.tenantId)
        .where("ticket_id", ticket.id)
        .where("author_kind", "operator")
        .where("visibility", "public")
        .where("id", ">", payload.messageId)
        .select("id")
        .first();
    if (newer) return;
    const claimed = await client
        .from("support_tickets")
        .where("tenant_id", payload.tenantId)
        .where("id", ticket.id)
        .where((scope) => scope.whereNull("unread_sms_message_id").orWhere("unread_sms_message_id", "<", payload.messageId))
        .update({ unread_sms_message_id: payload.messageId });
    if (Number(Array.isArray(claimed) ? claimed.length : claimed) === 0) return;
    const unread = (await client
        .from("support_ticket_participants")
        .where("tenant_id", payload.tenantId)
        .where("ticket_id", ticket.id)
        .where("notify_muted", false)
        .where((scope) => scope.whereNull("last_read_message_id").orWhere("last_read_message_id", "<", payload.messageId))
        .select("user_id")) as Array<{ user_id: number | string }>;
    if (unread.length === 0) return;
    const ids = new Set(unread.map((row) => Number(row.user_id)));
    const members = await onChannel(
        client,
        payload.tenantId,
        (await ShopMembers.members(payload.tenantId, { client })).filter((member) => ids.has(member.userId)),
        "sms",
    );
    const shop = await loadShop(client, payload.tenantId);
    await smsOrHold(
        { tenantId: payload.tenantId, ticketId: ticket.id, moment: "replied", messageId: payload.messageId },
        members,
        ticket,
        shop,
    );
}

/**
 * An SMS held over the night, sent at 08:00. A reply (or «منتظر پاسخ شما») the member already read in
 * the meantime is not texted.
 */
async function runHeldSms(client: QueryClientContract, payload: Extract<SupportNotifyPayload, { kind: "sms" }>): Promise<void> {
    const ticket = await loadTicket(client, payload.tenantId, payload.ticketId);
    if (!ticket || ticket.spam) return;
    const ids = new Set(payload.userIds);
    if ((payload.moment === "replied" || payload.moment === "awaiting_you") && payload.messageId) {
        const read = (await client
            .from("support_ticket_participants")
            .where("tenant_id", payload.tenantId)
            .where("ticket_id", ticket.id)
            .whereIn("user_id", [...ids])
            .where("last_read_message_id", ">=", payload.messageId)
            .select("user_id")) as Array<{ user_id: number | string }>;
        for (const row of read) ids.delete(Number(row.user_id));
        if (ids.size === 0) return;
    }
    const members = await onChannel(
        client,
        payload.tenantId,
        (await ShopMembers.members(payload.tenantId, { client })).filter((member) => ids.has(member.userId)),
        "sms",
    );
    const shop = await loadShop(client, payload.tenantId);
    if (smsReleaseAt(supportNotifyConfig.clock(), ticket.priority === "urgent")) {
        await smsOrHold(
            { tenantId: payload.tenantId, ticketId: ticket.id, moment: payload.moment, messageId: payload.messageId ?? null },
            members,
            ticket,
            shop,
        );
        return;
    }
    const url = ticketUrl(shop, ticket.id, payload.moment === "solved" ? "?rate=1" : "");
    await sendSms(members, supportSmsText(payload.moment, { number: ticket.number, url }));
}

/**
 * An incident update reaches the shop's members who follow the incident and the participants of the
 * shop's tickets linked to it: in-app and email every time, SMS once per incident and member.
 */
async function runIncidentUpdate(
    client: QueryClientContract,
    payload: Extract<SupportNotifyPayload, { kind: "incident_update" }>,
): Promise<void> {
    const incident = await loadIncident(client, payload.incidentId);
    if (!incident) return;
    const followers = (await client
        .from("support_incident_subscriptions")
        .where("tenant_id", payload.tenantId)
        .where("incident_id", incident.id)
        .select("user_id")) as Array<{ user_id: number | string }>;
    const linked = (await client
        .from("support_ticket_participants as p")
        .join("support_tickets as t", (join) => {
            join.on("t.id", "p.ticket_id").andOn("t.tenant_id", "p.tenant_id");
        })
        .where("p.tenant_id", payload.tenantId)
        .where("t.incident_id", incident.id)
        .where("t.spam", false)
        .where("p.notify_muted", false)
        .select("p.user_id")) as Array<{ user_id: number | string }>;
    const ids = new Set([...followers, ...linked].map((row) => Number(row.user_id)));
    if (ids.size === 0) return;
    const members = (await ShopMembers.members(payload.tenantId, { client })).filter((member) => ids.has(member.userId));
    if (members.length === 0) return;
    const shop = await loadShop(client, payload.tenantId);
    const status = INCIDENT_STATUS_FA[incident.status] ?? incident.status;
    const url = adminShopUrl(shop.slug, "/support");
    const inAppMembers = await onChannel(client, payload.tenantId, members, "in_app");
    if (inAppMembers.length > 0)
        await notifyAdmins({
            type: "support.incident_update",
            titleKey: "notifications.support.incident_update.title",
            bodyKey: "notifications.support.incident_update.body",
            params: { title: incident.title, status, body: incident.latestUpdate?.body ?? incident.body },
            entityKind: "support_incident",
            entityId: incident.id,
            userIds: inAppMembers.map((member) => member.userId),
        });
    await sendMail(await onChannel(client, payload.tenantId, members, "email"), (member) => ({
        kind: "support_mail",
        to: member.email!,
        mail: {
            to: member.email!,
            locale: mailLocale(member),
            moment: "incident_update",
            ticket: null,
            shopName: shop.name,
            url,
            title: incident.title,
            statusLine: status,
            excerpt: incident.latestUpdate?.body ?? incident.body,
        },
    }));
    const firstTime: ShopMember[] = [];
    for (const member of await onChannel(client, payload.tenantId, members, "sms")) {
        if (
            await ephemeralStore.setOnce(`support:incident-sms:${incident.id}:${payload.tenantId}:${member.userId}`, 60 * 86_400)
        ) {
            firstTime.push(member);
        }
    }
    if (firstTime.length === 0) return;
    const release = smsReleaseAt(supportNotifyConfig.clock(), false);
    if (release) {
        dispatchSupportNotify(
            {
                kind: "incident_sms",
                tenantId: payload.tenantId,
                incidentId: incident.id,
                userIds: firstTime.map((member) => member.userId),
            },
            Math.max(0, release.getTime() - supportNotifyConfig.clock().getTime()),
        );
        return;
    }
    await sendSms(firstTime, supportSmsText("incident_update", { url, title: incident.title, status }));
}

/**
 * An incident SMS held over the night (quiet hours, §5). The once-per-incident claim was taken when
 * the update went out, so this sends to exactly those members, with the incident's status at 08:00.
 */
async function runIncidentSms(
    client: QueryClientContract,
    payload: Extract<SupportNotifyPayload, { kind: "incident_sms" }>,
): Promise<void> {
    const incident = await loadIncident(client, payload.incidentId);
    if (!incident) return;
    const ids = new Set(payload.userIds);
    const members = await onChannel(
        client,
        payload.tenantId,
        (await ShopMembers.members(payload.tenantId, { client })).filter((member) => ids.has(member.userId)),
        "sms",
    );
    if (members.length === 0) return;
    const release = smsReleaseAt(supportNotifyConfig.clock(), false);
    if (release) {
        dispatchSupportNotify(payload, Math.max(0, release.getTime() - supportNotifyConfig.clock().getTime()));
        return;
    }
    const shop = await loadShop(client, payload.tenantId);
    const status = INCIDENT_STATUS_FA[incident.status] ?? incident.status;
    await sendSms(
        members,
        supportSmsText("incident_update", { url: adminShopUrl(shop.slug, "/support"), title: incident.title, status }),
    );
}

const OPERATOR_TEXT: Record<OperatorAlertReason, string> = {
    urgent_ticket: "تیکت فوری تازه",
    escalated: "تیکت ارجاع‌شده به سرپرست",
    csat_unhappy: "امتیاز «ناراضی» روی تیکت",
};

async function runOperators(
    client: QueryClientContract,
    payload: Extract<SupportNotifyPayload, { kind: "operators" }>,
): Promise<void> {
    const ticket = await loadTicket(client, payload.tenantId, payload.ticketId);
    if (!ticket || ticket.spam) return;
    if (
        payload.reason === "urgent_ticket" &&
        ticket.notify_operators_at &&
        new Date(ticket.notify_operators_at).getTime() > Date.now() + 1000
    ) {
        dispatchSupportNotify(payload, new Date(ticket.notify_operators_at).getTime() - Date.now());
        return;
    }
    const shop = await loadShop(client, payload.tenantId);
    const text = [
        `${OPERATOR_TEXT[payload.reason]} #${ticket.number}`,
        `فروشگاه: ${shop.name} (${shop.slug})`,
        `موضوع: ${ticket.subject}`,
    ].join("\n");
    await notifyOperatorText(text, `support_${payload.reason}`);
}

/** The job body: one payload, inside its ticket's tenant context. */
export async function runSupportNotify(payload: SupportNotifyPayload): Promise<void> {
    const client = maybeTenantContext()?.trx;
    if (!client) throw new Error("runSupportNotify() requires a tenant context");
    switch (payload.kind) {
        case "members":
            return runMembers(client, payload);
        case "unread_sms":
            return runUnreadSms(client, payload);
        case "sms":
            return runHeldSms(client, payload);
        case "incident_update":
            return runIncidentUpdate(client, payload);
        case "incident_sms":
            return runIncidentSms(client, payload);
        case "operators":
            return runOperators(client, payload);
    }
}
