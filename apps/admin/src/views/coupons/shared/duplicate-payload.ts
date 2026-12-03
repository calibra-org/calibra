import type { CouponWritePayload } from "#/lib/queries/coupons";
import type { AdminCoupon } from "#/lib/types";

/**
 * Project an `AdminCoupon` into the `CouponWritePayload` shape the create endpoint expects. Fed a
 * list row it carries the basics (the `forList` projection has no constraints); fed a detail row
 * (`GET /coupons/:id`) it carries every constraint and restriction too.
 */
export function buildDuplicatePayload(coupon: AdminCoupon): CouponWritePayload {
    return {
        code: coupon.code,
        discount_type: coupon.discountType,
        amount_percent: coupon.amountPercent,
        amount_minor: coupon.amountMinor,
        starts_at: coupon.startsAt,
        expires_at: coupon.expiresAt,
        individual_use: coupon.individualUse,
        exclude_sale_items: coupon.excludeSaleItems,
        minimum_amount: coupon.minimumAmount,
        maximum_amount: coupon.maximumAmount,
        usage_limit_global: coupon.usageLimitGlobal,
        usage_limit_per_user: coupon.usageLimitPerUser,
        limit_usage_to_x_items: coupon.limitUsageToXItems,
        free_shipping: coupon.freeShipping,
        status: coupon.status,
        /** Every stored description, each in its own language (never a fallback copy into another). */
        translations: Object.entries(coupon.storedDescriptions)
            .filter(([, description]) => description.trim() !== "")
            .map(([locale, description]) => ({ locale, description })),
        email_restrictions: coupon.emailRestrictions,
        product_constraints: [
            ...coupon.productConstraints.include.map((id) => ({ product_id: id, mode: "include" as const })),
            ...coupon.productConstraints.exclude.map((id) => ({ product_id: id, mode: "exclude" as const })),
        ],
        category_constraints: [
            ...coupon.categoryConstraints.include.map((id) => ({ category_id: id, mode: "include" as const })),
            ...coupon.categoryConstraints.exclude.map((id) => ({ category_id: id, mode: "exclude" as const })),
        ],
        brand_constraints: [
            ...coupon.brandConstraints.include.map((id) => ({ brand_id: id, mode: "include" as const })),
            ...coupon.brandConstraints.exclude.map((id) => ({ brand_id: id, mode: "exclude" as const })),
        ],
    };
}

/** Unambiguous code alphabet — no 0/O, 1/I/L — so a code read aloud or retyped survives. */
const SUFFIX_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
const CODE_MAX = 64;

/** A random suffix of `length` characters from {@link SUFFIX_ALPHABET}, via the Web Crypto RNG. */
export function randomCodeSuffix(length = 6): string {
    const bytes = new Uint8Array(length);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => SUFFIX_ALPHABET[b % SUFFIX_ALPHABET.length]).join("");
}

/** Codes are stored upper-case, alphanumeric with `-` / `_`; strip anything else from a typed prefix. */
export function normalizeCodePrefix(raw: string): string {
    return raw
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9_-]+/g, "-")
        .replace(/^-+|-+$/g, "");
}

/**
 * One new code per source code: `<prefix>-<SUFFIX>`, where the prefix is the operator's typed
 * prefix or, when empty, the source coupon's own code. Codes are unique within the batch (and
 * against `taken`, e.g. the source codes); the prefix is trimmed so the result fits the 64-char cap.
 */
export function generateDuplicateCodes(
    sourceCodes: readonly string[],
    prefix: string,
    { taken = [], suffix = randomCodeSuffix }: { taken?: readonly string[]; suffix?: () => string } = {},
): string[] {
    const used = new Set(taken.map((c) => c.toUpperCase()));
    const normalizedPrefix = normalizeCodePrefix(prefix);
    return sourceCodes.map((source) => {
        const base = normalizedPrefix.length > 0 ? normalizedPrefix : normalizeCodePrefix(source);
        for (;;) {
            const tail = suffix();
            const head = base.slice(0, Math.max(0, CODE_MAX - tail.length - 1));
            const code = head.length > 0 ? `${head}-${tail}` : tail;
            if (!used.has(code)) {
                used.add(code);
                return code;
            }
        }
    });
}
