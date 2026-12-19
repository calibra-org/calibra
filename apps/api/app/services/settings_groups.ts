import vine from "@vinejs/vine";
import type { SchemaTypes } from "@vinejs/vine/types";

import type { SettingValueType } from "#models/setting";
import { CHECKOUT_SETTINGS_DEFAULTS, CHECKOUT_SETTINGS_GROUP } from "#services/checkout_settings";
import { MERCHANDISING_DEFAULTS, MERCHANDISING_SETTINGS_GROUP } from "#services/merchandising/merchandising_settings";
import { NOTIFICATION_TOGGLES, NOTIFICATIONS_SETTINGS_GROUP, toggleKey } from "#services/messaging/notification_settings";
import { HH_MM_RE, QUIET_HOURS_DEFAULTS, QUIET_HOURS_KEYS } from "#services/messaging/quiet_hours";
import { BLOG_SETTINGS_DEFAULTS, BLOG_SETTINGS_GROUP, COMMENT_MODERATION_MODES } from "#services/posts/comment_settings";
import { RECOMMENDATIONS_DEFAULTS, RECOMMENDATIONS_SETTINGS_GROUP } from "#services/recs/settings";
import { RETURN_POLICY_DEFAULTS, RETURNS_SETTINGS_GROUP } from "#services/return_policy";

/** Fallback for `inventory.low_stock_threshold_default` — shared with the products controller. */
export const DEFAULT_LOW_STOCK_THRESHOLD = 5;

/**
 * One editable setting in a generic group. `storage` is where the value lives in the `settings`
 * table (group + key) — a UI group may gather keys from several storage groups. `fallback` must
 * equal the default the consuming code passes to `SettingsService.get`, so the form shows what the
 * app actually uses before the first save.
 */
export interface SettingField {
    storage: { group: string; key: string };
    type: SettingValueType;
    fallback: string | number | boolean;
    schema: SchemaTypes;
}

interface SettingsGroupDefinition {
    fields: Record<string, SettingField>;
    validator: { validate(data: unknown): Promise<{ values: Record<string, unknown> }> };
}

function defineGroup(fields: Record<string, SettingField>): SettingsGroupDefinition {
    const properties: Record<string, SchemaTypes> = {};
    for (const [key, field] of Object.entries(fields)) {
        properties[key] = (field.schema as unknown as { optional(): SchemaTypes }).optional();
    }
    const compiled = vine.compile(vine.object({ values: vine.object(properties) }));
    return { fields, validator: compiled as unknown as SettingsGroupDefinition["validator"] };
}

/**
 * Registry behind `GET/PATCH /api/v1/admin/settings/:group` for the settings groups without a
 * bespoke screen. Only keys with a live consumer are listed — an editable field that changes
 * nothing is worse than no field:
 *
 * - `products.low_stock_threshold_default` → admin product list / detail low-stock flag
 *   (`products_controller#transformerOptions`).
 * - `tax.prices_include_tax` → cart totals + order creation treat catalog prices as gross
 *   (`cart_view_builder`, `order_factory`).
 * - The payment callback base and return URLs (`PaymentUrls`) are not here on purpose: they are
 *   platform-managed (automatic per tenant, seeded for dev shops); an owner could only break checkout.
 * - `notifications.*` → per (message type × channel) toggles read by the messaging engine
 *   (`isNotificationEnabled`) plus the SMS quiet-hours window (`readQuietHours`).
 * - `returns.*` → whether shoppers may request returns and the window (days after delivery) they
 *   have to do it (`readReturnPolicy`).
 * - `checkout.guest_auto_account` → whether a guest buyer verifies their mobile at checkout and is
 *   signed up by the purchase (`readCheckoutSettings`, `POST /checkout/verify-phone`).
 * - `merchandising.*` → whether the deals rail / page and the home collection rails fall back to
 *   automatic products when nothing curated is live (`readMerchandisingSettings`).
 * - `recommendations.personalization` → whether the shop's personal recommendations ("Deals for
 *   you" and later the personal cards) may run; default on (D-Q3), still subject to the platform
 *   rollout (`isPersonalizationActive`).
 * - `blog.comments_moderation` → whether a shopper's new blog comment waits for a moderator (`hold`,
 *   the default) or shows at once (`publish`) (`readCommentModeration`).
 *
 * The shop's SMS account (provider, API key, sender line, OTP template) has its own screen and
 * endpoint (`/admin/settings/sms`) because the API key is a secret.
 */
export const SETTINGS_GROUPS = {
    products: defineGroup({
        low_stock_threshold_default: {
            storage: { group: "inventory", key: "low_stock_threshold_default" },
            type: "number",
            fallback: DEFAULT_LOW_STOCK_THRESHOLD,
            schema: vine.number().withoutDecimals().min(0).max(1_000_000),
        },
    }),
    tax: defineGroup({
        prices_include_tax: {
            storage: { group: "tax", key: "prices_include_tax" },
            type: "boolean",
            fallback: true,
            schema: vine.boolean(),
        },
    }),
    notifications: defineGroup({
        ...Object.fromEntries(
            NOTIFICATION_TOGGLES.map((toggle): [string, SettingField] => [
                toggleKey(toggle.type, toggle.channel),
                {
                    storage: { group: NOTIFICATIONS_SETTINGS_GROUP, key: toggleKey(toggle.type, toggle.channel) },
                    type: "boolean",
                    fallback: toggle.fallback,
                    schema: vine.boolean(),
                },
            ]),
        ),
        [QUIET_HOURS_KEYS.enabled]: {
            storage: { group: NOTIFICATIONS_SETTINGS_GROUP, key: QUIET_HOURS_KEYS.enabled },
            type: "boolean",
            fallback: QUIET_HOURS_DEFAULTS.enabled,
            schema: vine.boolean(),
        },
        [QUIET_HOURS_KEYS.start]: {
            storage: { group: NOTIFICATIONS_SETTINGS_GROUP, key: QUIET_HOURS_KEYS.start },
            type: "string",
            fallback: QUIET_HOURS_DEFAULTS.start,
            schema: vine.string().trim().regex(HH_MM_RE),
        },
        [QUIET_HOURS_KEYS.end]: {
            storage: { group: NOTIFICATIONS_SETTINGS_GROUP, key: QUIET_HOURS_KEYS.end },
            type: "string",
            fallback: QUIET_HOURS_DEFAULTS.end,
            schema: vine.string().trim().regex(HH_MM_RE),
        },
    }),
    returns: defineGroup({
        enabled: {
            storage: { group: RETURNS_SETTINGS_GROUP, key: "enabled" },
            type: "boolean",
            fallback: RETURN_POLICY_DEFAULTS.enabled,
            schema: vine.boolean(),
        },
        window_days: {
            storage: { group: RETURNS_SETTINGS_GROUP, key: "window_days" },
            type: "number",
            fallback: RETURN_POLICY_DEFAULTS.windowDays,
            schema: vine.number().withoutDecimals().min(0).max(365),
        },
    }),
    checkout: defineGroup({
        guest_auto_account: {
            storage: { group: CHECKOUT_SETTINGS_GROUP, key: "guest_auto_account" },
            type: "boolean",
            fallback: CHECKOUT_SETTINGS_DEFAULTS.guestAutoAccount,
            schema: vine.boolean(),
        },
    }),
    merchandising: defineGroup({
        deals_fallback: {
            storage: { group: MERCHANDISING_SETTINGS_GROUP, key: "deals_fallback" },
            type: "boolean",
            fallback: MERCHANDISING_DEFAULTS.dealsFallback,
            schema: vine.boolean(),
        },
        collections_fallback: {
            storage: { group: MERCHANDISING_SETTINGS_GROUP, key: "collections_fallback" },
            type: "boolean",
            fallback: MERCHANDISING_DEFAULTS.collectionsFallback,
            schema: vine.boolean(),
        },
    }),
    recommendations: defineGroup({
        personalization: {
            storage: { group: RECOMMENDATIONS_SETTINGS_GROUP, key: "personalization" },
            type: "boolean",
            fallback: RECOMMENDATIONS_DEFAULTS.personalization,
            schema: vine.boolean(),
        },
    }),
    blog: defineGroup({
        comments_moderation: {
            storage: { group: BLOG_SETTINGS_GROUP, key: "comments_moderation" },
            type: "string",
            fallback: BLOG_SETTINGS_DEFAULTS.commentsModeration,
            schema: vine.enum(COMMENT_MODERATION_MODES),
        },
    }),
} satisfies Record<string, SettingsGroupDefinition>;

export type SettingsGroupKey = keyof typeof SETTINGS_GROUPS;

export const SETTINGS_GROUP_KEYS = Object.keys(SETTINGS_GROUPS) as SettingsGroupKey[];

/**
 * Registry groups a `staff` member may read (`settings.view`, `docs/multi-workspace.md` §4.2): the
 * ones day-to-day screens outside Settings need, none carrying a credential. The deals and collections
 * screens read `merchandising` (their fallback switch); the product quick-edit sheet reads `products`
 * (the shop's low-stock threshold). Every other group's read stays at `settings.manage`.
 */
export const STAFF_READABLE_SETTINGS_GROUPS = ["products", "merchandising"] as const satisfies readonly SettingsGroupKey[];

/** Registry groups whose read needs `settings.manage`. */
export const MANAGED_SETTINGS_GROUP_KEYS = SETTINGS_GROUP_KEYS.filter(
    (key) => !(STAFF_READABLE_SETTINGS_GROUPS as readonly SettingsGroupKey[]).includes(key),
);

export function isSettingsGroupKey(value: string): value is SettingsGroupKey {
    return Object.hasOwn(SETTINGS_GROUPS, value);
}
