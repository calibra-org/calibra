import vine from "@vinejs/vine";

import { SHOP_KINDS } from "#services/samples/sample_kinds";

/**
 * Bodies of the self-serve signup endpoints (`/api/v1/signup*`). Only shapes are checked here:
 * phones are loose strings (people type `۰۹۱۲…`, `0912 …`, `+98912…`) that the services normalise
 * and answer with `E_PHONE_INVALID`, and slugs are normalised and judged by the slug policy, which
 * explains its refusal (`invalid | too_short | too_long | reserved | blocked | taken`).
 */

/** E2 `GET /api/v1/signup/slug-check?slug=`. */
export const signupSlugCheckValidator = vine.compile(
    vine.object({
        slug: vine.string().trim().minLength(1).maxLength(100),
    }),
);

/**
 * E3 `POST /api/v1/signup/otp`. `website` is the honeypot and `form_started_at` the render time in
 * Unix seconds or milliseconds; either one tripping is a silent 200 with nothing sent.
 */
export const signupOtpValidator = vine.compile(
    vine.object({
        phone: vine.string().trim().minLength(1).maxLength(32),
        website: vine.string().maxLength(500).optional().nullable(),
        form_started_at: vine.number().min(0).optional().nullable(),
    }),
);

/** E4 `POST /api/v1/signup/otp/verify`. */
export const signupVerifyValidator = vine.compile(
    vine.object({
        phone: vine.string().trim().minLength(1).maxLength(32),
        code: vine.string().trim().minLength(1).maxLength(12),
    }),
);

const utmValue = vine.string().trim().maxLength(64).optional().nullable();

/**
 * E5 `POST /api/v1/signup` (with an `Idempotency-Key` header, a UUID minted once per verification).
 * `accept_terms` must be literally `true`. The owner phone is never part of the body: it comes from
 * the verification token's row. A password is optional (the owner signs in by phone); given, it is at
 * least 10 characters. `shop_kind` is what the shop sells (skipped: absent or null) and `with_samples`
 * asks for sample products and orders of that kind (`docs/samples.md`).
 */
export const signupCreateValidator = vine.compile(
    vine.object({
        verification_token: vine.string().trim().minLength(1).maxLength(100),
        shop_name: vine.string().trim().minLength(2).maxLength(60),
        slug: vine.string().trim().minLength(1).maxLength(100),
        email: vine.string().trim().email().maxLength(254).optional().nullable(),
        password: vine.string().minLength(10).maxLength(128).optional().nullable(),
        accept_terms: vine.literal(true),
        terms_version: vine.string().trim().maxLength(16).optional().nullable(),
        shop_kind: vine.enum(SHOP_KINDS).optional().nullable(),
        with_samples: vine.boolean().optional().nullable(),
        ref: vine.string().trim().maxLength(32).optional().nullable(),
        utm: vine
            .object({
                source: utmValue,
                medium: utmValue,
                campaign: utmValue,
                term: utmValue,
                content: utmValue,
            })
            .optional()
            .nullable(),
    }),
);

/** `POST /api/v1/signup/enter`: `shop` is the slug of one of the verify answer's `existing_shops`. */
export const signupEnterValidator = vine.compile(
    vine.object({
        verification_token: vine.string().trim().minLength(1).maxLength(100),
        shop: vine.string().trim().minLength(1).maxLength(100),
    }),
);

/** The `Idempotency-Key` header: a UUID. */
export const IDEMPOTENCY_KEY_FORMAT = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
