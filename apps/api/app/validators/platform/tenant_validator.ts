import vine from "@vinejs/vine";

import { availableTemplateKeys } from "#services/storefront_templates";

/** A storefront template this deployment serves (`#services/storefront_templates`). */
const TEMPLATE_KEY = () => vine.enum(availableTemplateKeys());

/**
 * Tenant slug: lowercase alphanumerics joined by single dashes, never all digits (a numeric reference
 * is a tenant id). Matches `TenantProvisioningService`.
 */
const SLUG_RE = /^(?!\d+$)[a-z0-9]+(-[a-z0-9]+)*$/;

/**
 * Provision a new shop. The control-plane form is a thin wrapper over
 * `TenantProvisioningService.provision` (RULE B) — slug reservation + format are re-checked there,
 * and the owner contact requirement (email OR phone) is enforced in the controller since VineJS
 * can't express "at least one of" cleanly.
 */
export const createTenantValidator = vine.compile(
    vine.object({
        slug: vine.string().trim().toLowerCase().minLength(2).maxLength(40).regex(SLUG_RE),
        name: vine.string().trim().minLength(1).maxLength(120),
        plan_key: vine.string().trim().minLength(1).maxLength(48),
        currency_code: vine.string().trim().minLength(3).maxLength(8),
        primary_locale: vine.string().trim().minLength(2).maxLength(8).optional(),
        template_key: TEMPLATE_KEY().optional(),
        owner_email: vine.string().trim().email().maxLength(254).optional(),
        owner_phone: vine.string().trim().maxLength(32).optional(),
        /** Email the owner a set-password invite. Defaults to true when an owner email is present. */
        send_invite: vine.boolean().optional(),
        /** Subscription terms; each falls back to the plan / owner when omitted. */
        billing_cycle: vine.enum(["monthly", "yearly"] as const).optional(),
        trial_days: vine.number().withoutDecimals().min(0).max(90).optional(),
        price_override: vine.number().withoutDecimals().min(0).nullable().optional(),
        billing_email: vine.string().trim().email().maxLength(254).nullable().optional(),
        billing_name: vine.string().trim().maxLength(200).nullable().optional(),
        billing_phone: vine.string().trim().maxLength(32).nullable().optional(),
        /** One-off setup fee in Rial minor units; defaults to the plan's. 0 skips the setup invoice. */
        setup_fee: vine.number().withoutDecimals().min(0).optional(),
    }),
);

/** Reason-gated owner credential rotation (audited; the reason never includes the secret). */
export const resetOwnerCredentialsValidator = vine.compile(
    vine.object({
        reason: vine.string().trim().minLength(3).maxLength(500),
    }),
);

/** Add an owner to a shop from the console (sign-in is by email; a one-time password is returned). */
export const addShopOwnerValidator = vine.compile(
    vine.object({
        email: vine.string().trim().email().maxLength(254),
        display_name: vine.string().trim().maxLength(120).nullable().optional(),
    }),
);

/** Update a shop's profile. All optional — the controller writes only surfaced keys; `status` is rejected upstream. */
export const updateTenantValidator = vine.compile(
    vine.object({
        name: vine.string().trim().minLength(1).maxLength(120).optional(),
        plan_key: vine.string().trim().minLength(1).maxLength(48).optional(),
        template_key: TEMPLATE_KEY().optional(),
        currency_code: vine.string().trim().minLength(3).maxLength(8).optional(),
    }),
);

/** Impersonation must say why (audited on `tenant_impersonation_events` + `platform_audit_log`). */
export const impersonateValidator = vine.compile(
    vine.object({
        reason: vine.string().trim().minLength(3).maxLength(300),
        target_user_id: vine.number().withoutDecimals().optional(),
    }),
);
