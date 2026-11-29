import encryption from "@adonisjs/core/services/encryption";
import logger from "@adonisjs/core/services/logger";
import limiter from "@adonisjs/limiter/services/main";
import db from "@adonisjs/lucid/services/db";
import mail from "@adonisjs/mail/services/main";
import { DateTime } from "luxon";
import { randomUUID } from "node:crypto";

import SendMessageJob from "#jobs/send_message_job";
import { NotificationMail } from "#mails/notification_mail";
import MessageDelivery, { type MessageParams } from "#models/message_delivery";
import {
    type MessageChannel,
    type MessageType,
    type SmsDeliveryStatus,
    type SmsProvider,
    SmsProviderError,
    type SmsSendResult,
} from "#services/messaging/contracts";
import { isNotificationEnabled } from "#services/messaging/notification_settings";
import { maskRecipient, normalizeIranianMobile } from "#services/messaging/phone";
import { quietHoursRelease, readQuietHours } from "#services/messaging/quiet_hours";
import { shopIdentity } from "#services/messaging/shop_urls";
import { resolveSmsAccount, type ResolvedSmsAccount, type SmsAccountSource } from "#services/messaging/sms_account";
import { type MessageLocale, type RenderContext, TEMPLATES } from "#services/messaging/templates";
import { currentTenantId, maybeTenantContext } from "#services/tenant_context";
import { forEachTenant } from "#services/tenant_runner";
import env from "#start/env";

export interface MessageRecipient {
    phone?: string | null;
    email?: string | null;
    locale?: string | null;
}

export interface SendMessageInput {
    type: MessageType;
    to: MessageRecipient;
    /** Restrict to these channels; defaults to every channel the template supports. */
    channels?: readonly MessageChannel[];
    /** Non-secret render inputs (stored in clear on the row). */
    params?: MessageParams;
    /** Secret render inputs (OTP code, reset URL) — encrypted at rest, wiped once terminal. */
    secret?: Record<string, string>;
    /** Logical dedupe key; the same key never sends twice per channel per shop. Random when omitted. */
    idempotencyKey?: string;
    entity?: { kind: string; id: number | bigint };
}

/**
 * Tunables. `retryDelaysMs[n]` is the wait before attempt `n + 2`; its length + 1 is the attempt
 * cap. Tests shrink the delays to 0 so retries run inline under the sync queue driver.
 */
export const messagingConfig = {
    retryDelaysMs: [30_000, 120_000, 600_000] as number[],
    /** Non-OTP SMS per recipient per hour per shop — protects shoppers (and credit) from loops. */
    smsPerRecipientPerHour: 10,
    /**
     * Wall clock for the quiet-hours decision only (tests pin it so a suite run at 23:00 Tehran
     * behaves like one at noon). Release checks in the send job always use the real clock.
     */
    clock: (): DateTime => DateTime.utc(),
    /** A `queued` row this long past due with no live job is re-dispatched by {@link MessagingService.sweepOverdue}. */
    sweepGraceMs: 5 * 60_000,
};

/** Gateways without push delivery reports — their `sent` rows are polled by the sweep. */
const POLLED_PROVIDERS = ["smsir", "ghasedak"] as const;

/** Where an inbound delivery report may land: the platform account, or one shop's own account. */
export type DeliveryReportScope = { account: "platform" } | { account: "shop"; tenantId: number };

/** Whether outbound email is live. A faked mailer (tests) counts as live so assertions can run. */
function mailEnabled(): boolean {
    return env.get("MAIL_NOTIFICATIONS_ENABLED") === true || mail.use().name === "fake";
}

function normaliseLocale(locale: string | null | undefined, fallback: string): MessageLocale {
    const value = (locale ?? fallback ?? "fa").slice(0, 2).toLowerCase();
    return value === "en" ? "en" : "fa";
}

function truncate(value: string, max: number): string {
    return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

/** Classify a nodemailer/SMTP failure: 5xx replies are permanent, everything else is retried. */
function isPermanentMailError(error: unknown): boolean {
    const responseCode = Number((error as { responseCode?: number })?.responseCode);
    return Number.isFinite(responseCode) && responseCode >= 500 && responseCode < 600;
}

/**
 * Provider-agnostic messaging engine.
 *
 * `enqueue` (request/event side, inside a tenant context) decides *whether* and *where* a message
 * goes — template channels, contact availability, Iranian phone normalisation, the shop's
 * notification toggles, per-recipient SMS rate limits, idempotency — and writes one
 * `message_deliveries` row per channel. The send job is dispatched only **after the surrounding
 * transaction commits**, so a rolled-back request never texts anyone and the worker never races an
 * uncommitted row.
 *
 * `deliver` (job side) renders the template, calls the SMS provider / mailer, and records the
 * outcome; retryable failures are re-queued with backoff. `applyDeliveryReport` folds provider
 * delivery reports back onto the row. No secret is ever logged: OTP codes and reset links live
 * only in the encrypted `secret_payload` and the outbound message itself.
 */
export class MessagingService {
    async enqueue(input: SendMessageInput): Promise<MessageDelivery[]> {
        const template = TEMPLATES[input.type];
        const ctx = maybeTenantContext();
        if (!ctx) throw new Error("messagingService.enqueue() requires a tenant context");
        const tenantId = currentTenantId();
        const shop = await shopIdentity(tenantId);
        const locale = normaliseLocale(input.to.locale, shop.primaryLocale);
        const baseKey = input.idempotencyKey ?? randomUUID();
        const channels = template.channels.filter((channel) => !input.channels || input.channels.includes(channel));
        /** Quiet hours hold only opted-in (non-urgent) templates, and only on SMS — email is never held. */
        const holdUntil = template.holdInQuietHours ? quietHoursRelease(messagingConfig.clock(), await readQuietHours()) : null;

        const created: MessageDelivery[] = [];
        for (const channel of channels) {
            const recipient =
                channel === "sms" ? normalizeIranianMobile(input.to.phone) : (input.to.email?.trim().toLowerCase() ?? null);
            if (!recipient) continue;
            if (!(await isNotificationEnabled(input.type, channel))) continue;

            const suppressed = channel === "sms" && input.type !== "otp" && !(await this.consumeSmsBudget(tenantId, recipient));
            const account = channel === "sms" ? await resolveSmsAccount() : null;
            const scheduledFor = channel === "sms" && !suppressed ? holdUntil : null;
            const inserted = (await ctx.trx
                .table("message_deliveries")
                .insert({
                    tenant_id: Number(tenantId),
                    channel,
                    type: input.type,
                    status: suppressed ? "suppressed" : "queued",
                    recipient,
                    locale,
                    provider: account ? account.driver : "smtp",
                    sms_account: account?.source ?? null,
                    scheduled_for: scheduledFor?.toSQL() ?? null,
                    params: JSON.stringify(input.params ?? {}),
                    secret_payload: template.secret && input.secret && !suppressed ? encryption.encrypt(input.secret) : null,
                    idempotency_key: truncate(baseKey, 191),
                    entity_kind: input.entity?.kind ?? null,
                    entity_id: input.entity ? Number(input.entity.id) : null,
                    max_attempts: messagingConfig.retryDelaysMs.length + 1,
                    error_code: suppressed ? "rate_limited" : null,
                    error_message: suppressed ? "Recipient exceeded the hourly SMS budget" : null,
                    failed_at: null,
                    created_at: DateTime.utc().toSQL(),
                    updated_at: DateTime.utc().toSQL(),
                })
                .onConflict(["tenant_id", "channel", "idempotency_key"])
                .ignore()
                .returning("id")) as Array<{ id: number | string }>;
            const id = inserted[0]?.id;
            if (id === undefined) continue;
            const row = await MessageDelivery.query({ client: ctx.trx }).where("id", Number(id)).firstOrFail();
            created.push(row);
            if (!suppressed) {
                const delayMs = scheduledFor ? Math.max(0, scheduledFor.toMillis() - Date.now()) : 0;
                this.dispatchAfterCommit(Number(tenantId), Number(id), delayMs);
            }
        }
        return created;
    }

    /** Run {@link deliver} inside a fresh tenant transaction (the job entry point). */
    async deliverInTenant(tenantId: number, deliveryId: number): Promise<void> {
        try {
            await forEachTenant(() => this.deliver(deliveryId), tenantId);
        } catch (error) {
            logger.error({ err: error, delivery_id: deliveryId, tenant_id: tenantId }, "message delivery crashed");
        }
    }

    /** Attempt one delivery. Requires a tenant context (see {@link deliverInTenant}). */
    async deliver(deliveryId: number): Promise<void> {
        const ctx = maybeTenantContext();
        if (!ctx) throw new Error("messagingService.deliver() requires a tenant context");
        const row = await MessageDelivery.query({ client: ctx.trx }).where("id", deliveryId).forUpdate().first();
        if (!row || row.status !== "queued") return;

        /**
         * Held by quiet hours and woken early (duplicate job, sweep, clock skew between processes):
         * put it back to sleep for the remainder instead of texting someone at night.
         */
        const scheduledFor = row.scheduledFor as DateTime | null;
        if (scheduledFor && scheduledFor.toMillis() > Date.now() + 1000) {
            this.dispatchAfterCommit(Number(row.tenantId), Number(row.id), scheduledFor.toMillis() - Date.now());
            return;
        }

        row.attempts += 1;
        row.nextAttemptAt = null;
        const shop = await shopIdentity(row.tenantId);
        const secret = row.secretPayload ? (encryption.decrypt<Record<string, string>>(row.secretPayload) ?? {}) : {};
        const render: RenderContext = {
            locale: normaliseLocale(row.locale, shop.primaryLocale),
            shopName: shop.name,
            params: row.params,
            secret,
        };

        try {
            if (row.channel === "sms") await this.sendSms(row, render);
            else await this.sendEmail(row, render);
        } catch (error) {
            this.recordFailure(row, error);
        }
        if (row.status !== "queued") row.secretPayload = null;
        row.useTransaction(ctx.trx);
        await row.save();

        /** Re-read through a widened type: TS narrowed both fields before the send mutated them. */
        const retryAt = row.nextAttemptAt as DateTime | null;
        if ((row.status as string) === "queued" && retryAt) {
            this.dispatchAfterCommit(Number(row.tenantId), Number(row.id), Math.max(0, retryAt.toMillis() - Date.now()));
        }
        logger.info(
            {
                channel: row.channel,
                type: row.type,
                delivery_id: Number(row.id),
                to: maskRecipient(row.recipient),
                status: row.status,
                attempt: row.attempts,
                error_code: row.errorCode,
            },
            "message delivery attempt",
        );
    }

    /**
     * Fold a provider status (webhook or poll) onto the matching row. Delivery reports carry no
     * tenant, so the row is located on the admin connection by `(provider, provider_message_id)` and
     * updated inside that row's tenant context. Unknown ids are ignored (returns false).
     *
     * `scope` keeps accounts apart: a report arriving with a shop's token only touches that shop's
     * shop-account rows; a platform report never touches a shop-account row (two provider accounts
     * may reuse message ids, and a shop must not be able to move another shop's ledger).
     */
    async applyDeliveryReport(
        provider: string,
        report: SmsDeliveryStatus,
        scope: DeliveryReportScope = { account: "platform" },
    ): Promise<boolean> {
        const query = db
            .connection("postgres_admin")
            .from("message_deliveries")
            .where("provider", provider)
            .where("provider_message_id", report.messageId)
            .select("id", "tenant_id");
        if (scope.account === "shop") query.where("tenant_id", scope.tenantId).where("sms_account", "shop");
        else query.where((q) => q.whereNull("sms_account").orWhere("sms_account", "platform"));
        const match = (await query.first()) as { id: number | string; tenant_id: number | string } | undefined;
        if (!match) return false;
        await forEachTenant(async () => {
            const row = await MessageDelivery.query().where("id", Number(match.id)).forUpdate().first();
            if (!row || row.status === "delivered") return;
            row.providerStatus = report.providerStatus ?? row.providerStatus;
            if (report.status === "delivered") {
                row.status = "delivered";
                row.deliveredAt = DateTime.utc();
                row.errorCode = null;
                row.errorMessage = null;
            } else if (report.status === "failed") {
                row.status = "failed";
                row.failedAt = DateTime.utc();
                row.errorCode = report.errorCode ?? "undelivered";
                row.errorMessage = `Provider reported ${report.providerStatus ?? "failure"}`;
            }
            await row.save();
        }, Number(match.tenant_id));
        return true;
    }

    /**
     * Re-poll a provider for a sent row (providers without push reports). Runs in the row's tenant
     * context so a shop-account row is polled with that shop's credentials.
     */
    async refreshStatus(row: MessageDelivery, provider?: SmsProvider): Promise<boolean> {
        if (!row.providerMessageId || !row.provider) return false;
        const source = (row.smsAccount ?? "platform") as SmsAccountSource;
        let effective = provider;
        if (!effective) {
            const account = await resolveSmsAccount();
            /** The shop switched accounts since this row was sent — its id means nothing to the new one. */
            if (account.source !== source || account.driver !== row.provider) return false;
            effective = account.provider;
        }
        if (!effective.getStatus) return false;
        const status = await effective.getStatus(row.providerMessageId);
        const scope: DeliveryReportScope =
            source === "shop" ? { account: "shop", tenantId: Number(row.tenantId) } : { account: "platform" };
        return this.applyDeliveryReport(row.provider, status, scope);
    }

    /**
     * Re-dispatch `queued` rows that are past due (retry time, quiet-hours release, or creation)
     * by more than {@link messagingConfig.sweepGraceMs} — a job lost to a crashed worker or a
     * wiped queue table. `deliver` locks the row and ignores anything no longer `queued`, so a
     * duplicate dispatch is harmless. Cross-tenant; returns how many rows were re-dispatched.
     */
    async sweepOverdue(limit = 500): Promise<number> {
        const cutoff = DateTime.utc().minus({ milliseconds: messagingConfig.sweepGraceMs }).toSQL();
        const rows = (await db
            .connection("postgres_admin")
            .from("message_deliveries")
            .where("status", "queued")
            .whereRaw("coalesce(next_attempt_at, scheduled_for, created_at) <= ?", [cutoff])
            .orderBy("id", "asc")
            .limit(limit)
            .select("id", "tenant_id")) as Array<{ id: number | string; tenant_id: number | string }>;
        for (const row of rows) this.dispatchAfterCommit(Number(row.tenant_id), Number(row.id), 0);
        return rows.length;
    }

    /**
     * Poll delivery status for recent `sent` SMS on gateways without push reports (SMS.ir,
     * Ghasedak): rows sent between 2 minutes and 48 hours ago, oldest-checked first, each in its own
     * tenant context so a shop-account row is polled with that shop's key. Errors are logged and
     * skipped. Returns how many rows moved to a final state.
     */
    async pollPendingStatuses(limit = 200): Promise<number> {
        const now = DateTime.utc();
        const rows = (await db
            .connection("postgres_admin")
            .from("message_deliveries")
            .where("channel", "sms")
            .where("status", "sent")
            .whereIn("provider", [...POLLED_PROVIDERS])
            .whereNotNull("provider_message_id")
            .whereBetween("sent_at", [now.minus({ hours: 48 }).toSQL(), now.minus({ minutes: 2 }).toSQL()])
            .orderBy("updated_at", "asc")
            .limit(limit)
            .select("id", "tenant_id")) as Array<{ id: number | string; tenant_id: number | string }>;
        let settled = 0;
        for (const match of rows) {
            try {
                await forEachTenant(async () => {
                    const row = await MessageDelivery.query().where("id", Number(match.id)).first();
                    if (!row) return;
                    await this.refreshStatus(row);
                    const fresh = await MessageDelivery.query().where("id", Number(match.id)).first();
                    if (fresh && fresh.status !== "sent") settled += 1;
                    else if (fresh) {
                        fresh.updatedAt = DateTime.utc();
                        await fresh.save();
                    }
                }, Number(match.tenant_id));
            } catch (error) {
                logger.warn({ err: error, delivery_id: Number(match.id) }, "SMS status poll failed");
            }
        }
        return settled;
    }

    private async sendSms(row: MessageDelivery, render: RenderContext): Promise<void> {
        const template = TEMPLATES[row.type];
        const account: ResolvedSmsAccount = await resolveSmsAccount();
        const provider = account.provider;
        row.provider = account.driver;
        row.smsAccount = account.source;
        const text = template.smsText?.(render) ?? "";
        const templateName = template.smsTemplate ? account.templateOtp : null;
        let result: SmsSendResult;
        if (templateName && template.smsTemplate && provider.sendTemplate) {
            row.template = templateName;
            result = await provider.sendTemplate({
                to: row.recipient,
                template: templateName,
                tokens: template.smsTemplate.tokens(render),
                text,
            });
        } else {
            row.template = null;
            result = await provider.sendText({ to: row.recipient, from: account.from, text, localId: String(row.id) });
        }
        row.providerMessageId = result.messageId;
        row.providerStatus = result.providerStatus ?? null;
        row.cost = typeof result.cost === "number" ? Math.round(result.cost) : null;
        row.sentAt = DateTime.utc();
        row.errorCode = null;
        row.errorMessage = null;
        if (result.status === "delivered") {
            row.status = "delivered";
            row.deliveredAt = DateTime.utc();
        } else if (result.status === "failed") {
            row.status = "failed";
            row.failedAt = DateTime.utc();
            row.errorCode = "rejected";
        } else {
            row.status = "sent";
        }
    }

    private async sendEmail(row: MessageDelivery, render: RenderContext): Promise<void> {
        const template = TEMPLATES[row.type];
        if (!template.email) throw new Error(`Template ${row.type} has no email body`);
        const email = template.email(render);
        row.subject = truncate(email.subject, 300);
        row.provider = "smtp";
        if (!mailEnabled()) {
            row.status = "suppressed";
            row.errorCode = "mail_disabled";
            row.errorMessage = "MAIL_NOTIFICATIONS_ENABLED=false";
            return;
        }
        await mail.send(
            new NotificationMail(row.recipient, email.subject, email.html, { "X-Calibra-Message-Id": String(row.id) }),
        );
        row.status = "sent";
        row.sentAt = DateTime.utc();
        row.errorCode = null;
        row.errorMessage = null;
    }

    private recordFailure(row: MessageDelivery, error: unknown): void {
        const providerError = error instanceof SmsProviderError ? error : null;
        const retryable = providerError ? providerError.retryable : row.channel === "email" && !isPermanentMailError(error);
        row.errorCode = providerError?.kind ?? (row.channel === "email" ? "smtp_error" : "unknown");
        row.errorMessage = truncate((error as Error)?.message ?? String(error), 500);
        row.providerStatus = providerError?.providerStatus ?? row.providerStatus;
        if (retryable && row.attempts < row.maxAttempts) {
            const delay = messagingConfig.retryDelaysMs[row.attempts - 1] ?? messagingConfig.retryDelaysMs.at(-1) ?? 60_000;
            row.status = "queued";
            row.nextAttemptAt = DateTime.utc().plus({ milliseconds: delay });
            return;
        }
        row.status = "failed";
        row.failedAt = DateTime.utc();
    }

    /** Hourly per-recipient SMS budget (limiter store — survives request rollbacks). */
    private async consumeSmsBudget(tenantId: bigint, phone: string): Promise<boolean> {
        const bucket = limiter.use({ requests: messagingConfig.smsPerRecipientPerHour, duration: "1 hour" });
        try {
            await bucket.consume(`messaging:sms:${tenantId}:${phone}`);
            return true;
        } catch {
            return false;
        }
    }

    /**
     * Dispatch the send job once the current tenant transaction commits (immediately when there is
     * none). Inline sync-driver jobs therefore run after the request's writes are durable.
     */
    private dispatchAfterCommit(tenantId: number, deliveryId: number, delayMs: number): void {
        const dispatch = async () => {
            try {
                const dispatcher = SendMessageJob.dispatch({ tenantId, deliveryId });
                if (delayMs > 0) dispatcher.in(delayMs);
                await dispatcher;
            } catch (error) {
                logger.error({ err: error, delivery_id: deliveryId }, "message dispatch failed");
            }
        };
        const trx = maybeTenantContext()?.trx;
        if (trx && !trx.isCompleted) {
            trx.after("commit", dispatch);
            return;
        }
        void dispatch();
    }
}

export const messagingService = new MessagingService();
