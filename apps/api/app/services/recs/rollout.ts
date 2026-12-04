import db from "@adonisjs/lucid/services/db";
import { createHash, createHmac } from "node:crypto";

import { readRecommendationsSettings } from "#services/recs/settings";
import { currentTenantId } from "#services/tenant_context";
import env from "#start/env";

/**
 * Rollout and holdout assignment for personal recommendations (`docs/recommendations.md` §7.2–7.3,
 * owner decision D-Q3). Two independent, deterministic draws:
 *
 * - **Shop cohort.** Personal mode reaches shops through a platform flag: a random 20% of shops
 *   first, then all. A shop's bucket is a fixed hash of its id (0–99); the shop is in the rollout
 *   when its bucket is below the platform's percent (`rec_rollout`, `node ace recs:rollout`). Raising
 *   the percent only ever adds shops: one already in stays in.
 * - **Visitor arm.** Within a live shop, `HMAC(salt, experiment + ":" + visitor) mod 100` puts 10% of
 *   visitors in the holdout (they get the public fallback). The salt is the dedicated
 *   `RECS_EXPERIMENT_SALT`, never `APP_KEY`. The subject is the storefront's visitor cookie id, the
 *   one the Audience beacon already keeps (D8: no new shopper cookie); a member keeps the arm of the
 *   device's visitor id even after sign-in. Visitors who send GPC / DNT get a session-only cookie, so
 *   they always get the treatment and are left out of the analysis (PR-13).
 */

/** The `rec_rollout` row of personal mode. */
export const ROLLOUT_KEY = "personal";

/** The first rollout stage: a random fifth of shops (§7.3). */
export const DEFAULT_ROLLOUT_PERCENT = 20;

/** The share of a live shop's visitors held out (§7.2). */
export const HOLDOUT_PERCENT = 10;

/** The Phase 0 experiment: Deals for you against its holdout. Changing it reshuffles every arm. */
export const RECS_EXPERIMENT_ID = "recs-p0-deals-for-you";

/** `analytics_sessions.rec_variant` / `rec_events.variant` / `rec_daily.variant` codes. */
export const REC_VARIANT = { treatment: 1, holdout: 2, none: 3 } as const;
/** An experiment arm. */
export type RecVariant = Exclude<keyof typeof REC_VARIANT, "none">;
/**
 * What a measured widget reports: an arm, or `none` for a public widget that is the same for every
 * visitor (the product page's lists, the cart's complements); `none` rows never enter the experiment.
 */
export type RecBeaconVariant = keyof typeof REC_VARIANT;

/** A shop's fixed rollout bucket, 0–99 (not a secret: the assignment is the platform's own). */
export function shopRolloutBucket(tenantId: bigint | number): number {
    const digest = createHash("sha256")
        .update(`raayti-recs-rollout:${String(tenantId)}`)
        .digest();
    return digest.readUInt32BE(0) % 100;
}

/** Whether a shop is in the rollout at `percent` (0 = nobody, 100 = every shop). */
export function shopInRollout(tenantId: bigint | number, percent: number): boolean {
    return shopRolloutBucket(tenantId) < Math.max(0, Math.min(100, percent));
}

/** The visitor's bucket for one experiment, 0–99. */
export function visitorBucket(salt: string, experimentId: string, visitorId: string): number {
    return createHmac("sha256", salt).update(`${experimentId}:${visitorId}`).digest().readUInt32BE(0) % 100;
}

export interface VisitorArm {
    variant: RecVariant;
    /** `null` when no bucket was drawn (no salt, no visitor id, or a session-only GPC / DNT visitor). */
    bucket: number | null;
    /** Whether this visit belongs in the experiment's analysis. */
    analyzed: boolean;
}

/**
 * The visitor's arm. Without a salt, a visitor id, or with a GPC / DNT session-only cookie, the
 * visitor gets the treatment and is not analysed (re-randomizing every session would bias the read).
 */
export function assignVisitorArm(input: {
    visitorId: string | null;
    noTracking?: boolean;
    salt?: string | null;
    experimentId?: string;
    holdoutPercent?: number;
}): VisitorArm {
    const salt = input.salt === undefined ? experimentSalt() : input.salt;
    if (!salt || !input.visitorId || input.noTracking) return { variant: "treatment", bucket: null, analyzed: false };
    const bucket = visitorBucket(salt, input.experimentId ?? RECS_EXPERIMENT_ID, input.visitorId);
    const holdout = bucket < (input.holdoutPercent ?? HOLDOUT_PERCENT);
    return { variant: holdout ? "holdout" : "treatment", bucket, analyzed: true };
}

/** The configured experiment salt, or `null` (then nobody is held out). */
export function experimentSalt(): string | null {
    const salt = env.get("RECS_EXPERIMENT_SALT")?.trim();
    return salt && salt.length >= 16 ? salt : null;
}

/** The platform's rollout percent for personal mode (control plane, `postgres_admin`). */
export async function readRolloutPercent(): Promise<number> {
    const row = (await db.connection("postgres_admin").from("rec_rollout").where("key", ROLLOUT_KEY).first()) as
        | { percent: number | string }
        | undefined;
    return row ? Number(row.percent) : DEFAULT_ROLLOUT_PERCENT;
}

/** Set the platform's rollout percent (0–100). */
export async function setRolloutPercent(percent: number): Promise<void> {
    if (!Number.isInteger(percent) || percent < 0 || percent > 100) {
        throw new RangeError("rollout percent must be an integer between 0 and 100");
    }
    await db
        .connection("postgres_admin")
        .table("rec_rollout")
        .insert({ key: ROLLOUT_KEY, percent, updated_at: new Date() })
        .onConflict("key")
        .merge(["percent", "updated_at"]);
}

/**
 * Whether personal recommendations are live for the current shop: the owner has not switched them
 * off (default on, D-Q3) and the shop is in the platform rollout. Tenant context required.
 */
export async function isPersonalizationActive(): Promise<boolean> {
    const settings = await readRecommendationsSettings();
    if (!settings.personalization) return false;
    return shopInRollout(currentTenantId(), await readRolloutPercent());
}
