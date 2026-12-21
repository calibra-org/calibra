import logger from "@adonisjs/core/services/logger";
import { errors as limiterErrors } from "@adonisjs/limiter";

import { maskRecipient, normalizeIranianMobile } from "#services/messaging/phone";
import { smsProvider } from "#services/messaging/sms_registry";
import { recordRateLimitThrottled } from "#services/metrics/domain_metrics";
import env from "#start/env";
import { leadSmsBucket } from "#start/limiter";

/** Bale's Telegram-compatible bot API. Reachable from the Iranian VPS, unlike `api.telegram.org`. */
export const BALE_API_BASE = "https://tapi.bale.ai";

/** What the lead sees when `LEAD_AUTOREPLY_SMS=true`. */
export const LEAD_AUTOREPLY_TEXT = "شماره‌تان ثبت شد. به‌زودی با شما تماس می‌گیریم. رایتی";

const BALE_TIMEOUT_MS = 8000;

export interface NewLeadAlert {
    id: number;
    phone: string;
    shopName: string | null;
    sourceRef: string | null;
}

/** The channels that are switched on, read from the env each time so a test can flip them. */
export interface OperatorChannels {
    bale: { token: string; chatId: string; baseUrl: string } | null;
    smsTo: string | null;
    autoReply: boolean;
}

export function operatorChannels(): OperatorChannels {
    const token = env.get("OPS_BALE_BOT_TOKEN")?.trim();
    const chatId = env.get("OPS_BALE_CHAT_ID")?.trim();
    return {
        bale:
            token && chatId
                ? { token, chatId, baseUrl: (env.get("OPS_BALE_API_BASE") ?? BALE_API_BASE).replace(/\/+$/, "") }
                : null,
        smsTo: normalizeIranianMobile(env.get("OPS_SMS_TO")),
        autoReply: env.get("LEAD_AUTOREPLY_SMS") === true,
    };
}

/** The operator's message: the full number (they call it back), the shop, and the CTA it came from. */
export function leadAlertText(lead: NewLeadAlert): string {
    const lines = [`سرنخ تازه از raayti.com (#${lead.id})`, `موبایل: ${lead.phone}`];
    if (lead.shopName) lines.push(`فروشگاه: ${lead.shopName}`);
    if (lead.sourceRef) lines.push(`از: ${lead.sourceRef}`);
    return lines.join("\n");
}

type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

let fetchImpl: FetchLike = (input, init) => fetch(input, init);

/** Test seam: swap the HTTP transport the Bale channel uses. Returns a restore function. */
export function setOperatorNotifierFetch(next: FetchLike): () => void {
    const previous = fetchImpl;
    fetchImpl = next;
    return () => {
        fetchImpl = previous;
    };
}

async function sendBale(channel: NonNullable<OperatorChannels["bale"]>, text: string): Promise<void> {
    const response = await fetchImpl(`${channel.baseUrl}/bot${channel.token}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chat_id: channel.chatId, text }),
        signal: AbortSignal.timeout(BALE_TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`Bale sendMessage answered ${response.status}`);
}

/**
 * Takes one slot from the global lead-SMS budget (`LEAD_SMS_PER_HOUR`). `false` once it is spent:
 * the SMS is skipped, logged and counted, so a flood of fresh valid numbers cannot run up the SMS
 * bill or have the platform text strangers. The ops alert asks before the auto-reply, so it keeps
 * priority within the hour. If the counter store itself fails, the SMS is skipped too (cost first).
 */
async function takeSmsSlot(leadId: number, channel: string): Promise<boolean> {
    try {
        await leadSmsBucket().consume("lead_sms:global");
        return true;
    } catch (error) {
        if (error instanceof limiterErrors.E_TOO_MANY_REQUESTS) {
            recordRateLimitThrottled("lead_sms");
            logger.warn({ leadId, channel }, "lead sms skipped: hourly cap reached");
        } else {
            logger.warn({ leadId, channel, err: String(error) }, "lead sms skipped: cap store unavailable");
        }
        return false;
    }
}

async function sendSms(to: string, text: string): Promise<void> {
    await smsProvider().sendText({ to, from: env.get("SMS_FROM") ?? null, text });
}

/**
 * Tells an operator about a new lead, on every configured channel, and optionally texts the lead a
 * confirmation. Best-effort by design: each channel fails on its own, failures are logged (with the
 * phone masked) and swallowed, and nothing here ever reaches the HTTP response. With no channel
 * configured (the default), the console list is the only place a lead shows up. Both SMS channels
 * share the global hourly cap (see `takeSmsSlot`); Bale is uncapped.
 */
export async function notifyNewLead(lead: NewLeadAlert, channels: OperatorChannels = operatorChannels()): Promise<void> {
    const text = leadAlertText(lead);
    const jobs: Array<{ channel: string; run: () => Promise<void> }> = [];
    if (channels.bale) {
        const bale = channels.bale;
        jobs.push({ channel: "bale", run: () => sendBale(bale, text) });
    }
    if (channels.smsTo && (await takeSmsSlot(lead.id, "ops_sms"))) {
        const to = channels.smsTo;
        jobs.push({ channel: "ops_sms", run: () => sendSms(to, text) });
    }
    if (channels.autoReply && (await takeSmsSlot(lead.id, "autoreply_sms"))) {
        jobs.push({ channel: "autoreply_sms", run: () => sendSms(lead.phone, LEAD_AUTOREPLY_TEXT) });
    }
    const results = await Promise.allSettled(jobs.map((job) => job.run()));
    results.forEach((result, index) => {
        if (result.status === "rejected") {
            logger.warn(
                { leadId: lead.id, phone: maskRecipient(lead.phone), channel: jobs[index].channel, err: String(result.reason) },
                "lead notification failed",
            );
        }
    });
}

/**
 * Schedules {@link notifyNewLead} for after the current request has answered, so a slow or down
 * channel never delays or fails the lead form. Returns the promise for tests that want to await it.
 */
export function notifyNewLeadLater(lead: NewLeadAlert): Promise<void> {
    return new Promise((resolve) => {
        setImmediate(() => {
            notifyNewLead(lead)
                .catch((error: unknown) => logger.warn({ leadId: lead.id, err: String(error) }, "lead notification failed"))
                .finally(resolve);
        });
    });
}

export interface NewSignupAlert {
    tenantId: number;
    slug: string;
    name: string;
    phone: string;
    mode: "review" | "open" | "closed";
    ref: string | null;
}

/** The operator's message for a self-serve shop: which shop, whose phone, and whether it waits for review. */
export function signupAlertText(signup: NewSignupAlert): string {
    const lines = [
        `فروشگاه تازه با خودثبت‌نام (#${signup.tenantId})`,
        `نام: ${signup.name}`,
        `نشانی: ${signup.slug}`,
        `موبایل: ${signup.phone}`,
    ];
    if (signup.mode === "review") lines.push("در انتظار بررسی: ویترین تا تأیید شما بسته است.");
    if (signup.ref) lines.push(`از: ${signup.ref}`);
    return lines.join("\n");
}

/**
 * Tells an operator about a new self-serve shop on Bale and the ops SMS line, best-effort and after
 * the response like the lead alert. The ops SMS spends the same global hourly slot as lead SMS.
 */
export async function notifyNewSignup(signup: NewSignupAlert, channels: OperatorChannels = operatorChannels()): Promise<void> {
    const text = signupAlertText(signup);
    const jobs: Array<{ channel: string; run: () => Promise<void> }> = [];
    if (channels.bale) {
        const bale = channels.bale;
        jobs.push({ channel: "bale", run: () => sendBale(bale, text) });
    }
    if (channels.smsTo && (await takeSmsSlot(signup.tenantId, "ops_sms_signup"))) {
        const to = channels.smsTo;
        jobs.push({ channel: "ops_sms", run: () => sendSms(to, text) });
    }
    const results = await Promise.allSettled(jobs.map((job) => job.run()));
    results.forEach((result, index) => {
        if (result.status === "rejected") {
            logger.warn(
                { tenantId: signup.tenantId, channel: jobs[index].channel, err: String(result.reason) },
                "signup notification failed",
            );
        }
    });
}

/** Schedules {@link notifyNewSignup} for after the response. Returns the promise for tests. */
export function notifyNewSignupLater(signup: NewSignupAlert): Promise<void> {
    return new Promise((resolve) => {
        setImmediate(() => {
            notifyNewSignup(signup)
                .catch((error: unknown) =>
                    logger.warn({ tenantId: signup.tenantId, err: String(error) }, "signup notification failed"),
                )
                .finally(resolve);
        });
    });
}

/**
 * A free-form operator alert (Raayti Support: an urgent ticket, an escalation, an unhappy rating;
 * `docs/support.md` §5 "Operators") on Bale and the ops SMS line. Best-effort like the lead alert;
 * the ops SMS spends the same global hourly slot. `ref` only labels the log lines.
 */
export async function notifyOperatorText(
    text: string,
    ref: string,
    channels: OperatorChannels = operatorChannels(),
): Promise<void> {
    const jobs: Array<{ channel: string; run: () => Promise<void> }> = [];
    if (channels.bale) {
        const bale = channels.bale;
        jobs.push({ channel: "bale", run: () => sendBale(bale, text) });
    }
    if (channels.smsTo && (await takeSmsSlot(0, `ops_sms_${ref}`))) {
        const to = channels.smsTo;
        jobs.push({ channel: "ops_sms", run: () => sendSms(to, text) });
    }
    const results = await Promise.allSettled(jobs.map((job) => job.run()));
    results.forEach((result, index) => {
        if (result.status === "rejected") {
            logger.warn({ ref, channel: jobs[index].channel, err: String(result.reason) }, "operator alert failed");
        }
    });
}
