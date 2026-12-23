import { toEnglishDigits } from "@raayti/shared/digits";
import { SHOP_SLUG_MAX, SHOP_SLUG_MIN } from "@raayti/shared/shop-slug";

/**
 * The questions of opening a shop, shared by the page, its server action and the live address check.
 * The same ones the site's sign-up asks (`apps/marketing/src/lib/signup/flow.ts`). Pure.
 */

/** What a shop can say it sells: the API's `shop_kind` values, in the order the tiles are shown. */
export const SHOP_KINDS = ["fashion", "digital", "beauty", "home", "food", "jewellery", "handicraft", "other"] as const;
export type ShopKind = (typeof SHOP_KINDS)[number];

/** A form's kind; anything else (no tile chosen) is `null`. */
export function readShopKind(value: unknown): ShopKind | null {
    return (SHOP_KINDS as readonly unknown[]).includes(value) ? (value as ShopKind) : null;
}

export const SLUG_REASONS = ["invalid", "too_short", "too_long", "reserved", "blocked", "taken"] as const;
export type SlugReason = (typeof SLUG_REASONS)[number];

export interface SlugVerdict {
    slug: string;
    available: boolean;
    reason: SlugReason | null;
    suggestions: string[];
}

const SLUG = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;

/** At most three free addresses, whatever the refusal's shape. */
export function readSuggestions(value: unknown): string[] {
    return Array.isArray(value) ? value.filter((s): s is string => typeof s === "string" && SLUG.test(s)).slice(0, 3) : [];
}

/** The API's verdict on an address (`GET /signup/slug-check`), or `null` when the answer is not one. */
export function readSlugVerdict(value: unknown): SlugVerdict | null {
    if (value === null || typeof value !== "object") return null;
    const { slug, available, reason, suggestions } = value as Record<string, unknown>;
    if (typeof slug !== "string" || typeof available !== "boolean") return null;
    return {
        slug,
        available,
        reason: (SLUG_REASONS as readonly unknown[]).includes(reason) ? (reason as SlugReason) : null,
        suggestions: readSuggestions(suggestions),
    };
}

/** What is typed in the address field, tidied the way the API normalises it (spaces and dots become dashes). */
export function normaliseSlugInput(value: string): string {
    return toEnglishDigits(value)
        .trimStart()
        .toLowerCase()
        .replace(/[\s_.]+/g, "-")
        .replace(/-{2,}/g, "-")
        .slice(0, 100);
}

/** The refusal of an address nobody has to ask the API about, or `null` when it is worth asking. */
export function localSlugReason(slug: string): SlugReason | null {
    if (slug.length < SHOP_SLUG_MIN) return "too_short";
    if (slug.length > SHOP_SLUG_MAX) return "too_long";
    return SLUG.test(slug) && !/^[\d-]+$/.test(slug) ? null : "invalid";
}

/** What the address field says under itself. */
export type SlugNote =
    | { kind: "hint" }
    | { kind: "checking" }
    | { kind: "available"; adjusted: boolean }
    | { kind: "refused"; reason: SlugReason; suggestions: string[] };

interface SlugNoteInput {
    slug: string;
    checking: boolean;
    verdict: SlugVerdict | null;
    /** The name's plain address was gone, so its first free variant was filled in. */
    adjusted: boolean;
}

/** An address the API cannot judge right now says nothing: creating the shop is what decides. */
export function slugNote({ slug, checking, verdict, adjusted }: SlugNoteInput): SlugNote {
    if (slug === "") return { kind: "hint" };
    const local = localSlugReason(slug);
    if (local !== null) return { kind: "refused", reason: local, suggestions: [] };
    if (checking) return { kind: "checking" };
    if (verdict === null) return { kind: "hint" };
    if (verdict.available) return { kind: "available", adjusted };
    return { kind: "refused", reason: verdict.reason ?? "taken", suggestions: verdict.suggestions };
}
