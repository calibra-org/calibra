import vine from "@vinejs/vine";

const DB_TIERS = ["shared", "dedicated"] as const;

/** Known plan-limit keys the console renders with labels (absent key = unlimited). */
export const KNOWN_LIMIT_KEYS = ["max_products", "max_storage_bytes", "max_orders_per_month", "max_staff"] as const;
/** Extra custom limit keys are preserved if they match this shape. */
export const CUSTOM_LIMIT_KEY_RE = /^[a-z0-9_]{2,48}$/;

/**
 * Limits are a numeric bag: the four known caps plus any `^[a-z0-9_]{2,48}$` custom key, all
 * non-negative integers. Key shape is checked in `PlanService` (VineJS records don't validate keys)
 * so the 422 can point at `limits`.
 */
const limits = () => vine.record(vine.number().min(0).withoutDecimals()).optional();
/** Rial minor units; bounded to the JS safe-integer range so the BIGINT round-trips exactly. */
const money = () => vine.number().min(0).withoutDecimals().max(Number.MAX_SAFE_INTEGER);

/** Fresh builders per use — VineJS schema nodes are mutable, so they're never shared. */
const editable = {
    name: () => vine.string().trim().minLength(1).maxLength(120),
    monthly_price: money,
    yearly_price: money,
    setup_fee: money,
    trial_days: () => vine.number().min(0).max(90).withoutDecimals(),
    db_tier: () => vine.enum(DB_TIERS),
    is_default: () => vine.boolean(),
    sort_order: () => vine.number().min(-100_000).max(100_000).withoutDecimals(),
};
const description = () => vine.string().trim().maxLength(300).nullable().optional();

export const createPlanValidator = vine.compile(
    vine.object({
        key: vine
            .string()
            .trim()
            .toLowerCase()
            .minLength(2)
            .maxLength(48)
            .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
        name: editable.name(),
        description: description(),
        monthly_price: editable.monthly_price().optional(),
        yearly_price: editable.yearly_price().optional(),
        setup_fee: editable.setup_fee().optional(),
        trial_days: editable.trial_days().optional(),
        db_tier: editable.db_tier().optional(),
        is_default: editable.is_default().optional(),
        sort_order: editable.sort_order().optional(),
        limits: limits(),
    }),
);

/** Any field except the immutable `key`; `confirm_db_tier_change` acknowledges a tier switch. */
export const updatePlanValidator = vine.compile(
    vine.object({
        name: editable.name().optional(),
        description: description(),
        monthly_price: editable.monthly_price().optional(),
        yearly_price: editable.yearly_price().optional(),
        setup_fee: editable.setup_fee().optional(),
        trial_days: editable.trial_days().optional(),
        db_tier: editable.db_tier().optional(),
        is_default: editable.is_default().optional(),
        sort_order: editable.sort_order().optional(),
        limits: limits(),
        confirm_db_tier_change: vine.boolean().optional(),
    }),
);

export const plansIndexValidator = vine.compile(
    vine.object({
        include_archived: vine.boolean().optional(),
    }),
);
