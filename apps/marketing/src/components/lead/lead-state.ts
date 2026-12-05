/**
 * What a lead submit came to, shared by the server action (`src/app/[locale]/actions/lead.ts`), the
 * form island and the `/start` result page, whose `?s=` carries the same words.
 *
 * - `idle`: nothing sent yet.
 * - `ok`: the API took the number; `masked` is its receipt in Persian digits (`۰۹۱۲****۵۶۷`).
 * - `invalid`: not an Iranian mobile (checked here first, then by the API's 422).
 * - `down`: the API did not answer, answered 429 (the visitor's IP is over its hourly budget) or 5xx.
 */
export type LeadStatus = "idle" | "ok" | "invalid" | "down";

export interface LeadState {
    status: LeadStatus;
    masked?: string;
}

export const LEAD_IDLE: LeadState = { status: "idle" };

/** The result words `/start?s=` accepts; anything else reads as no result. */
export function readLeadStatus(value: string | undefined): Exclude<LeadStatus, "idle"> | null {
    return value === "ok" || value === "invalid" || value === "down" ? value : null;
}

/** The CTAs a lead can come from (`source_ref`); the inline form at `#start` is `final`. */
export const LEAD_REFS = ["hero", "header", "menu", "final", "footer", "contact", "notFound", "start"] as const;
export type LeadRef = (typeof LEAD_REFS)[number];

export function readLeadRef(value: unknown): LeadRef | null {
    return typeof value === "string" && (LEAD_REFS as readonly string[]).includes(value) ? (value as LeadRef) : null;
}

/** The form's field names, one list for the markup and the action. */
export const LEAD_FIELDS = {
    phone: "phone",
    shop: "shop_name",
    ref: "ref",
    /** The honeypot: hidden from people, filled by naive bots; the API drops those silently. */
    website: "website",
    /** When the form hydrated (ms since epoch), added by the island; absent without JS, which the API treats as "no check". */
    startedAt: "form_started_at",
    /** `1`, added by the island on submit: the action then answers with state instead of redirecting. */
    js: "js",
} as const;

/** The flash cookie that carries a failed no-JS submit's values to `/start` (the server action sets it). */
export const LEAD_FLASH_COOKIE = "mk_lead_flash";

/** The field caps (the inputs' `maxLength`): the flash never carries more than a field can hold. */
const FLASH_CAPS = { phone: 32, shop: 120 } as const;

/** The submitted values as the flash cookie's JSON, capped; `null` when there is nothing to keep. */
export function encodeLeadFlash(values: { phone?: string; shop?: string }): string | null {
    const phone = values.phone?.slice(0, FLASH_CAPS.phone);
    const shop = values.shop?.slice(0, FLASH_CAPS.shop);
    if (!phone && !shop) return null;
    return JSON.stringify({ p: phone, s: shop });
}

/** The flash cookie read back: only strings, capped again; anything malformed reads as nothing. */
export function decodeLeadFlash(raw: string | undefined): { phone?: string; shop?: string } | undefined {
    if (!raw) return undefined;
    try {
        const parsed: unknown = JSON.parse(raw);
        if (!parsed || typeof parsed !== "object") return undefined;
        const { p, s } = parsed as Record<string, unknown>;
        const phone = typeof p === "string" ? p.slice(0, FLASH_CAPS.phone) : undefined;
        const shop = typeof s === "string" ? s.slice(0, FLASH_CAPS.shop) : undefined;
        return phone || shop ? { phone, shop } : undefined;
    } catch {
        return undefined;
    }
}
