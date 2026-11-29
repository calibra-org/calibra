import vine from "@vinejs/vine";
import type { SchemaTypes } from "@vinejs/vine/types";

import type { SettingValueType } from "#models/setting";
import { NOTIFICATION_TOGGLES, NOTIFICATIONS_SETTINGS_GROUP, toggleKey } from "#services/messaging/notification_settings";
import { DEFAULT_CALLBACK_BASE, DEFAULT_RETURN_FAILED, DEFAULT_RETURN_SUCCESS } from "#services/payment_service";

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

const httpUrl = () =>
    vine
        .string()
        .trim()
        .maxLength(500)
        .url({ require_protocol: true, protocols: ["http", "https"], require_tld: false });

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
 * - `advanced.*` → payment callback + return URLs (`payment_service`) and the per-shop SMS sender
 *   (`resolveSmsFrom`).
 * - `notifications.*` → per (message type × channel) toggles read by the messaging engine
 *   (`isNotificationEnabled`) plus the shop's pre-approved OTP SMS template name.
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
    advanced: defineGroup({
        checkout_return_url_success: {
            storage: { group: "general", key: "checkout_return_url_success" },
            type: "string",
            fallback: DEFAULT_RETURN_SUCCESS,
            schema: httpUrl(),
        },
        checkout_return_url_failed: {
            storage: { group: "general", key: "checkout_return_url_failed" },
            type: "string",
            fallback: DEFAULT_RETURN_FAILED,
            schema: httpUrl(),
        },
        payment_callback_base_url: {
            storage: { group: "payments", key: "callback_base_url" },
            type: "string",
            fallback: DEFAULT_CALLBACK_BASE,
            schema: httpUrl(),
        },
        sms_from_number: {
            storage: { group: "sms", key: "from_number" },
            type: "string",
            fallback: "",
            schema: vine
                .string()
                .trim()
                .maxLength(32)
                .regex(/^(\+?[0-9]{3,31})?$/),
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
        sms_template_otp: {
            storage: { group: "sms", key: "template_otp" },
            type: "string",
            fallback: "",
            schema: vine
                .string()
                .trim()
                .maxLength(120)
                .regex(/^[A-Za-z0-9_.-]*$/),
        },
    }),
} satisfies Record<string, SettingsGroupDefinition>;

export type SettingsGroupKey = keyof typeof SETTINGS_GROUPS;

export const SETTINGS_GROUP_KEYS = Object.keys(SETTINGS_GROUPS) as SettingsGroupKey[];

export function isSettingsGroupKey(value: string): value is SettingsGroupKey {
    return Object.hasOwn(SETTINGS_GROUPS, value);
}
