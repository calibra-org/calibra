import type { HttpContext } from "@adonisjs/core/http";
import { errors as limiterErrors, type Limiter } from "@adonisjs/limiter";
import db from "@adonisjs/lucid/services/db";
import { createHmac } from "node:crypto";

import { LeadRuleException } from "#exceptions/domain_exceptions";
import { PlatformError } from "#exceptions/platform_error";
import { LEAD_SOURCE_REFS, type LeadStatus } from "#models/platform_lead";
import { maskRecipient, normalizeIranianMobile } from "#services/messaging/phone";
import { recordLeadOutcome, recordRateLimitThrottled } from "#services/metrics/domain_metrics";
import { notifyNewLeadLater } from "#services/platform/operator_notifier";
import { PlatformAudit } from "#services/platform/platform_audit";
import env from "#start/env";
import { leadBuckets } from "#start/limiter";

function admin() {
    return db.connection("postgres_admin");
}

/** A form sent sooner than this after it was rendered is a bot. */
export const LEAD_MIN_FILL_MS = 2000;

export type LeadDropReason = "honeypot" | "too_fast";

/**
 * The note a stored bot drop carries, so an operator scanning the spam tab sees why it landed there
 * and can move a real person back to `new` with one status change.
 */
export const LEAD_DROP_NOTES: Record<LeadDropReason, string> = {
    honeypot: "ربات؟ فیلد پنهان پر شده",
    too_fast: "ربات؟ ارسال در کمتر از ۲ ثانیه",
};

/**
 * Whether a submit is a bot that should get a silent 200: the hidden `website` field was filled, or
 * the form came back less than {@link LEAD_MIN_FILL_MS} after `form_started_at`. The timestamp may be
 * Unix seconds or milliseconds; a missing one, or one in the future, skips the timing check rather
 * than dropping a real person whose clock is off.
 */
export function leadDropReason(
    input: { website?: string | null; formStartedAt?: number | null },
    now = Date.now(),
): LeadDropReason | null {
    if (input.website && input.website.trim() !== "") return "honeypot";
    const started = input.formStartedAt;
    if (typeof started === "number" && started > 0) {
        const startedMs = started < 1e12 ? started * 1000 : started;
        const elapsed = now - startedMs;
        if (elapsed >= 0 && elapsed < LEAD_MIN_FILL_MS) return "too_fast";
    }
    return null;
}

/** The clicked CTA, kept only when it is one the marketing page sends; anything else is null. */
export function leadSourceRef(ref: string | null | undefined): string | null {
    const value = ref?.trim().toLowerCase();
    return value && (LEAD_SOURCE_REFS as readonly string[]).includes(value) ? value : null;
}

/**
 * HMAC-SHA256 of a client identifier (IP or user agent) under `APP_KEY`, hex. Lets an operator see
 * that many numbers came from one source without the table ever holding the address itself.
 */
export function leadClientHash(kind: "ip" | "ua", value: string | null | undefined): string | null {
    const raw = value?.trim();
    if (!raw) return null;
    return createHmac("sha256", env.get("APP_KEY")).update(`lead:${kind}:${raw}`).digest("hex");
}

export interface LeadSubmitInput {
    phone: string;
    shopName?: string | null;
    ref?: string | null;
    website?: string | null;
    formStartedAt?: number | null;
    ip?: string | null;
    userAgent?: string | null;
}

export interface LeadSubmitResult {
    /** The number as the success state shows it (`0912****567`). */
    phoneMasked: string;
    /** `true` when the submit was dropped as a bot (stored as a `spam` row at most, never notified). */
    dropped: boolean;
    /** `true` when the phone was over its daily budget: the receipt was sent, nothing was written. */
    throttled: boolean;
    created: boolean;
}

export interface LeadUpdateInput {
    status?: LeadStatus;
    note?: string | null;
}

interface LeadRow {
    id: number | string;
    phone: string;
    status: LeadStatus;
    note: string | null;
    contacted_at: Date | null;
}

/** Postgres unique-violation SQLSTATE. */
const UNIQUE_VIOLATION = "23505";

/** Spends one request from `bucket` under `key`; `false` (nothing spent) when it is already empty. */
async function allowed(bucket: Limiter, key: string): Promise<boolean> {
    try {
        await bucket.consume(key);
        return true;
    } catch (error) {
        if (error instanceof limiterErrors.E_TOO_MANY_REQUESTS) return false;
        throw error;
    }
}

/** Spends one request, or ticks the throttle counter and rethrows the 429 (with `Retry-After`). */
async function consumeOrThrow(bucket: Limiter, key: string, name: string): Promise<void> {
    try {
        await bucket.consume(key);
    } catch (error) {
        if (error instanceof limiterErrors.E_TOO_MANY_REQUESTS) recordRateLimitThrottled(name);
        throw error;
    }
}

/**
 * Keeps a bot-dropped submit with a valid number as a `spam` row (no alert, no auto-reply), so a
 * real person caught by a false positive (autofill filling the honeypot, a sub-2 s autofilled
 * submit) can be recovered from the console. Skipped when the number already has an open lead; a
 * repeat within a day bumps the existing spam row instead of adding another.
 */
async function storeDroppedSubmit(phone: string, reason: LeadDropReason, input: LeadSubmitInput): Promise<void> {
    const open = await admin().from("platform_leads").where("phone", phone).whereNot("status", "spam").select("id").first();
    if (open) return;
    const recent = (await admin()
        .from("platform_leads")
        .where("phone", phone)
        .where("status", "spam")
        .where("last_submitted_at", ">", new Date(Date.now() - 86_400_000))
        .orderBy("id", "desc")
        .select("id")
        .first()) as { id: number | string } | null;
    if (recent) {
        await admin()
            .from("platform_leads")
            .where("id", recent.id)
            .update({ submit_count: db.raw("submit_count + 1"), last_submitted_at: new Date(), updated_at: new Date() });
        return;
    }
    await admin()
        .table("platform_leads")
        .insert({
            phone,
            shop_name: input.shopName?.trim() || null,
            source_ref: leadSourceRef(input.ref),
            status: "spam",
            note: LEAD_DROP_NOTES[reason],
            ip_hash: leadClientHash("ip", input.ip),
            ua_hash: leadClientHash("ua", input.userAgent),
        });
}

/**
 * Phase 1 marketing leads. `submit` is the public form's write path (normalise, bot drop, limits,
 * upsert, alert); `update` is the console's status / note edit with the settle rule's same-value no-op.
 * Everything runs on `postgres_admin`: leads are global control-plane rows with no RLS.
 */
export const LeadService = {
    /**
     * Order matters: the bot check runs first (a drop is a silent 200 and stores a `spam` row the
     * operator can recover), then an invalid number is a 422 on its own loose bucket, then the
     * per-IP budget (a real 429), then the per-phone budget (over it the person is already on file,
     * so they get the same receipt and the row is not rewritten).
     */
    async submit(input: LeadSubmitInput): Promise<LeadSubmitResult> {
        const buckets = leadBuckets();
        const ipKey = input.ip?.trim() || "unknown";
        const phone = normalizeIranianMobile(input.phone);

        const drop = leadDropReason(input);
        if (drop) {
            recordLeadOutcome(drop);
            if (phone && (await allowed(buckets.dropIp, `lead_drop:ip:${ipKey}`))) {
                await storeDroppedSubmit(phone, drop, input);
            }
            return { phoneMasked: maskRecipient(phone ?? input.phone.trim()), dropped: true, throttled: false, created: false };
        }

        if (!phone) {
            await consumeOrThrow(buckets.invalidIp, `lead_invalid:ip:${ipKey}`, "lead_invalid_ip");
            recordLeadOutcome("invalid");
            throw new LeadRuleException("E_LEAD_PHONE_INVALID", "Enter an Iranian mobile number.", 422, { field: "phone" });
        }

        await consumeOrThrow(buckets.ip, `lead:ip:${ipKey}`, "lead_ip");
        if (!(await allowed(buckets.phone, `lead:phone:${phone}`))) {
            recordRateLimitThrottled("lead_phone");
            recordLeadOutcome("throttled_phone");
            return { phoneMasked: maskRecipient(phone), dropped: false, throttled: true, created: false };
        }

        const shopName = input.shopName?.trim() || null;
        const sourceRef = leadSourceRef(input.ref);
        const result = await admin().rawQuery(
            `INSERT INTO platform_leads (phone, shop_name, source_ref, ip_hash, ua_hash)
             VALUES (?, ?, ?, ?, ?)
             ON CONFLICT (phone) WHERE status <> 'spam' DO UPDATE SET
                 shop_name = COALESCE(EXCLUDED.shop_name, platform_leads.shop_name),
                 source_ref = COALESCE(platform_leads.source_ref, EXCLUDED.source_ref),
                 ip_hash = COALESCE(EXCLUDED.ip_hash, platform_leads.ip_hash),
                 ua_hash = COALESCE(EXCLUDED.ua_hash, platform_leads.ua_hash),
                 submit_count = platform_leads.submit_count + 1,
                 last_submitted_at = now(),
                 updated_at = now()
             RETURNING id, (xmax = 0) AS inserted`,
            [phone, shopName, sourceRef, leadClientHash("ip", input.ip), leadClientHash("ua", input.userAgent)] as never,
        );
        const row = result.rows[0] as { id: number | string; inserted: boolean };
        const created = row.inserted === true;
        recordLeadOutcome(created ? "created" : "repeat");
        if (created) {
            void notifyNewLeadLater({ id: Number(row.id), phone, shopName, sourceRef });
        }
        return { phoneMasked: maskRecipient(phone), dropped: false, throttled: false, created };
    },

    /**
     * Applies a console edit. Values equal to what the row holds are ignored; when nothing is left
     * the call is a no-op (no write, no audit row) and returns `changed: false`. The first move to
     * `contacted` stamps `contacted_at` / `contacted_by` with the operator.
     */
    async update(ctx: HttpContext, id: number, input: LeadUpdateInput): Promise<{ changed: boolean }> {
        return admin().transaction(async (trx) => {
            const current = (await trx.from("platform_leads").where("id", id).forUpdate().first()) as LeadRow | null;
            if (!current) throw new PlatformError(404, "E_LEAD_NOT_FOUND", "Lead not found");

            const patch: Record<string, unknown> = {};
            const from: Record<string, unknown> = {};
            const to: Record<string, unknown> = {};
            if (input.status !== undefined && input.status !== current.status) {
                patch.status = input.status;
                from.status = current.status;
                to.status = input.status;
                if (input.status === "contacted" && current.contacted_at === null) {
                    patch.contacted_at = new Date();
                    patch.contacted_by = ctx.platformUser ? Number(ctx.platformUser.id) : null;
                }
            }
            if (input.note !== undefined) {
                const note = input.note?.trim() || null;
                if (note !== (current.note ?? null)) {
                    patch.note = note;
                    from.note = current.note ?? null;
                    to.note = note;
                }
            }
            if (Object.keys(to).length === 0) return { changed: false };

            try {
                await trx
                    .from("platform_leads")
                    .where("id", id)
                    .update({ ...patch, updated_at: new Date() });
            } catch (error) {
                if ((error as { code?: string }).code === UNIQUE_VIOLATION) {
                    /** The transaction is aborted after the violation, so the open lead is read on its own connection. */
                    const open = (await admin()
                        .from("platform_leads")
                        .where("phone", current.phone)
                        .whereNot("status", "spam")
                        .whereNot("id", id)
                        .select("id")
                        .first()) as { id: number | string } | null;
                    throw new PlatformError(409, "E_LEAD_DUPLICATE", "This number already has an open lead", {
                        field: "status",
                        duplicate_id: open ? Number(open.id) : null,
                    });
                }
                throw error;
            }
            await PlatformAudit.record(
                ctx,
                { action: "lead.update", entityKind: "lead", entityId: id, payload: { from, to } },
                trx,
            );
            return { changed: true };
        });
    },
};
