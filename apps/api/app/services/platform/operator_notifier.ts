import logger from "@adonisjs/core/services/logger";
import { errors as limiterErrors } from "@adonisjs/limiter";

import { normalizeIranianMobile } from "#services/messaging/phone";
import { smsProvider } from "#services/messaging/sms_registry";
import { recordRateLimitThrottled } from "#services/metrics/domain_metrics";
import env from "#start/env";
import { opsSmsBucket } from "#start/limiter";

/** Bale's Telegram-compatible bot API. Reachable from the Iranian VPS, unlike `api.telegram.org`. */
export const BALE_API_BASE = "https://tapi.bale.ai";

const BALE_TIMEOUT_MS = 8000;

/** The channels that are switched on, read from the env each time so a test can flip them. */
export interface OperatorChannels {
    bale: { token: string; chatId: string; baseUrl: string } | null;
    smsTo: string | null;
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
    };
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
 * Takes one slot from the hourly budget of alert texts (`OPS_SMS_PER_HOUR`). `false` once it is spent: the
 * text is skipped, logged and counted. If the counter store itself fails, it is skipped too (cost first).
 */
async function takeSmsSlot(ref: string): Promise<boolean> {
    try {
        await opsSmsBucket().consume("ops_sms:global");
        return true;
    } catch (error) {
        if (error instanceof limiterErrors.E_TOO_MANY_REQUESTS) {
            recordRateLimitThrottled("ops_sms");
            logger.warn({ ref }, "operator alert text skipped: hourly cap reached");
        } else {
            logger.warn({ ref, err: String(error) }, "operator alert text skipped: cap store unavailable");
        }
        return false;
    }
}

async function sendSms(to: string, text: string): Promise<void> {
    await smsProvider().sendText({ to, from: env.get("SMS_FROM") ?? null, text });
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

/** Tells an operator about a new self-serve shop. */
export function notifyNewSignup(signup: NewSignupAlert, channels: OperatorChannels = operatorChannels()): Promise<void> {
    return notifyOperatorText(signupAlertText(signup), `signup_${signup.tenantId}`, channels);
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
 * Sends one operator alert (a new shop; Raayti Support: an urgent ticket, an escalation, an unhappy
 * rating, `docs/support.md` §5 "Operators") on Bale and the ops SMS line. Best-effort by design: each
 * channel fails on its own, failures are logged and swallowed. `ref` only labels the log lines.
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
    if (channels.smsTo && (await takeSmsSlot(ref))) {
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
