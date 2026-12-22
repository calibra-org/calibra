import db from "@adonisjs/lucid/services/db";
import { DateTime } from "luxon";

import { maskRecipient } from "#services/messaging/phone";
import { activeSmsDriver } from "#services/messaging/sms_registry";
import { toIsoDate } from "#services/platform/billing_dates";
import { raaytiEnvironment, signupConfig } from "#services/platform/signup_config";
import { pauseOf } from "#services/platform/tenant_lifecycle_service";
import { notSampleRecordSql } from "#services/samples/sample_kinds";

function admin() {
    return db.connection("postgres_admin");
}

/** Days the overview funnel looks back over. */
export const SIGNUP_FUNNEL_DAYS = 30;

/** `tenants.attributes.signup` as `signup_service` stamps it (only the keys the console reads). */
interface SignupStamp {
    source?: string;
    at?: string;
    mode?: string;
    ref?: string | null;
    ip_hash?: string | null;
    utm?: Record<string, string> | null;
    terms_version?: string | null;
}

function attributesOf(raw: unknown): Record<string, unknown> {
    if (typeof raw === "string") {
        try {
            return JSON.parse(raw) as Record<string, unknown>;
        } catch {
            return {};
        }
    }
    return (raw ?? {}) as Record<string, unknown>;
}

function signupStampOf(raw: unknown): SignupStamp | null {
    const signup = attributesOf(raw).signup;
    return signup && typeof signup === "object" ? (signup as SignupStamp) : null;
}

/** The fleet row's and shop header's provenance: `null` for a console-provisioned shop. */
export function signupSummaryOf(
    attributes: unknown,
): { source: "self_serve" | "switcher"; at: string | null; mode: string | null } | null {
    const stamp = signupStampOf(attributes);
    if (!stamp) return null;
    return { source: stamp.source === "switcher" ? "switcher" : "self_serve", at: stamp.at ?? null, mode: stamp.mode ?? null };
}

/** `attributes.pause.reason` while the shop is in maintenance, else `null`. */
export function pauseReasonOf(attributes: unknown, maintenanceMode: boolean): string | null {
    return maintenanceMode ? (pauseOf(attributesOf(attributes))?.reason ?? null) : null;
}

/** SQL for "this tenant row came from self-serve signup" (alias `tenants` or a given one). */
export function selfServeSql(alias = "tenants"): string {
    return `${alias}.attributes -> 'signup' IS NOT NULL`;
}

/** SQL for "a self-serve shop waiting in the review queue". */
export function awaitingReviewSql(alias = "tenants"): string {
    return `${selfServeSql(alias)} AND ${alias}.maintenance_mode = true AND ${alias}.attributes -> 'pause' ->> 'reason' = 'signup_review'`;
}

/**
 * The console's view of self-serve signup (PLAN 8.7): the overview tiles and funnel, a shop's signup
 * card, and the read-only settings. Everything reads the global signup tables and `tenants` on
 * `postgres_admin`; product counts read `products` there too with an explicit tenant filter.
 */
export const SignupConsoleService = {
    /**
     * New self-serve shops in the last 24 h / 7 d, the review queue's size, and the funnel over the
     * last {@link SIGNUP_FUNNEL_DAYS} days: phones that got a code → phones that verified one → shops
     * created → shops whose owner signed in (the handoff, or any admin activity) → shops with a product.
     */
    async overview() {
        const now = DateTime.utc();
        const since = now.minus({ days: SIGNUP_FUNNEL_DAYS }).toJSDate();
        const [otp, created, review] = await Promise.all([
            admin()
                .from("signup_verifications")
                .where("created_at", ">=", since)
                .select(
                    admin().raw("COUNT(DISTINCT phone)::int AS sent"),
                    admin().raw("COUNT(DISTINCT phone) FILTER (WHERE consumed_at IS NOT NULL)::int AS verified"),
                )
                .first(),
            admin()
                .from("signups as s")
                .join("tenants as t", "t.id", "s.tenant_id")
                .where("s.status", "completed")
                .where("s.created_at", ">=", since)
                .whereNull("t.deleted_at")
                .select(
                    admin().raw("COUNT(DISTINCT s.tenant_id)::int AS created"),
                    admin().raw("COUNT(DISTINCT s.tenant_id) FILTER (WHERE s.created_at >= ?)::int AS new_24h", [
                        now.minus({ hours: 24 }).toJSDate(),
                    ]),
                    admin().raw("COUNT(DISTINCT s.tenant_id) FILTER (WHERE s.created_at >= ?)::int AS new_7d", [
                        now.minus({ days: 7 }).toJSDate(),
                    ]),
                    admin().raw(
                        `COUNT(DISTINCT s.tenant_id) FILTER (WHERE t.last_admin_activity_at IS NOT NULL OR EXISTS (
                            SELECT 1 FROM platform_audit_log a WHERE a.tenant_id = s.tenant_id AND a.action = 'auth.signup_handoff'
                        ))::int AS first_login`,
                    ),
                    admin().raw(
                        `COUNT(DISTINCT s.tenant_id) FILTER (WHERE EXISTS (
                            SELECT 1 FROM products p WHERE p.tenant_id = s.tenant_id AND ${notSampleRecordSql("product", "p")}
                        ))::int AS first_product`,
                    ),
                )
                .first(),
            admin().from("tenants").whereNull("deleted_at").whereRaw(awaitingReviewSql()).count("* as n").first(),
        ]);
        return {
            mode: signupConfig().mode,
            new_24h: Number(created?.new_24h ?? 0),
            new_7d: Number(created?.new_7d ?? 0),
            awaiting_review: Number(review?.n ?? 0),
            funnel: {
                window_days: SIGNUP_FUNNEL_DAYS,
                otp_sent: Number(otp?.sent ?? 0),
                verified: Number(otp?.verified ?? 0),
                created: Number(created?.created ?? 0),
                first_login: Number(created?.first_login ?? 0),
                first_product: Number(created?.first_product ?? 0),
            },
        };
    },

    /**
     * One self-serve shop's signup card, or `null` for a console-provisioned shop: when and how it
     * signed up, the owner phone, attribution, the trial end, and how many other shops signed up
     * from the same network (hashed IP) within a day of it.
     */
    async detail(tenantId: number) {
        const tenant = await admin()
            .from("tenants")
            .where("id", tenantId)
            .whereNull("deleted_at")
            .select("attributes", "maintenance_mode", "last_admin_activity_at")
            .first();
        if (!tenant) return null;
        const stamp = signupStampOf(tenant.attributes);
        if (!stamp) return null;
        const [ledger, sub, products, handoff] = await Promise.all([
            admin()
                .from("signups")
                .where("tenant_id", tenantId)
                .where("status", "completed")
                .orderBy("id", "asc")
                .select("phone", "email", "ip_hash", "created_at")
                .first(),
            admin().from("subscriptions").where("tenant_id", tenantId).select("status", "trial_ends_at").first(),
            admin()
                .from("products")
                .where("tenant_id", tenantId)
                .whereRaw(notSampleRecordSql("product", "products"))
                .count("* as n")
                .first(),
            admin()
                .from("platform_audit_log")
                .where("tenant_id", tenantId)
                .where("action", "auth.signup_handoff")
                .orderBy("id", "asc")
                .select("occurred_at")
                .first(),
        ]);
        const ipHash = (ledger?.ip_hash as string | null) ?? stamp.ip_hash ?? null;
        let networkShops = 0;
        if (ipHash) {
            const at = ledger?.created_at ? DateTime.fromJSDate(new Date(ledger.created_at)) : DateTime.utc();
            const row = await admin()
                .from("signups")
                .where("ip_hash", ipHash)
                .where("status", "completed")
                .whereNot("tenant_id", tenantId)
                .whereBetween("created_at", [at.minus({ hours: 24 }).toJSDate(), at.plus({ hours: 24 }).toJSDate()])
                .countDistinct("tenant_id as n")
                .first();
            networkShops = Number(row?.n ?? 0);
        }
        const phone = (ledger?.phone as string | undefined) ?? null;
        const firstLogin = handoff?.occurred_at ?? tenant.last_admin_activity_at ?? null;
        return {
            at: stamp.at ?? null,
            mode: stamp.mode ?? null,
            ref: stamp.ref ?? null,
            utm: stamp.utm ?? null,
            terms_version: stamp.terms_version ?? null,
            phone,
            phone_masked: phone ? maskRecipient(phone) : null,
            email: (ledger?.email as string | null) ?? null,
            network_shops_24h: networkShops,
            subscription_status: (sub?.status as string | undefined) ?? null,
            trial_ends_at: toIsoDate(sub?.trial_ends_at),
            first_login_at: firstLogin ? new Date(firstLogin).toISOString() : null,
            products: Number(products?.n ?? 0),
            pause_reason: pauseReasonOf(tenant.attributes, Boolean(tenant.maintenance_mode)),
        };
    },

    /**
     * What the server is running with. Signup is configured by env only (`SIGNUP_*`, `ACCOUNT_*`, `SMS_DRIVER`), so
     * the console shows it and an operator changes it on the server and restarts the api.
     */
    settings() {
        const config = signupConfig();
        return {
            mode: config.mode,
            environment: raaytiEnvironment(),
            trial_days: config.trialDays,
            account_max_shops: config.accountMaxShops,
            account_shop_cooldown_days: config.accountShopCooldownDays,
            sms_hourly_cap: config.smsHourlyCap,
            sms_driver: activeSmsDriver(),
            blocked_slugs: config.extraBlockedSlugs.length,
            test_phones: config.testPhones.size,
        };
    },
};
