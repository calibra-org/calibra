import type { CollectedRefs } from "./fields";
import type { ThemeDefinition } from "./manifest";
import { checkPlainText } from "./text";
import type { Issue, MediaRef, ThemeSettings } from "./types";

/** `oklch(62% 0.15 190)` (lightness in % or 0–1) or `#rrggbb`. */
const OKLCH = /^oklch\(\s*(\d{1,3}(?:\.\d+)?%|0(?:\.\d+)?|1(?:\.0+)?)\s+(\d(?:\.\d+)?)\s+(\d{1,3}(?:\.\d+)?)\s*\)$/;
const HEX = /^#[0-9a-fA-F]{6}$/;

/** Whether a string is a brand colour the theme engine accepts. */
export function isBrandColor(value: unknown): value is string {
    return typeof value === "string" && value.length <= 48 && (OKLCH.test(value.trim()) || HEX.test(value.trim()));
}

/** Theme identity text limits (same as the old Branding settings). */
export const THEME_TEXT_LIMITS = { name: 120, tagline: 240 };

function mediaRef(raw: unknown): MediaRef | null | "invalid" {
    if (raw === null || raw === undefined) return null;
    if (typeof raw !== "object") return "invalid";
    const id = (raw as { media_id?: unknown }).media_id;
    return typeof id === "number" && Number.isInteger(id) && id > 0 ? { media_id: id } : "invalid";
}

/**
 * Checks a theme against the template's options. Every problem is a `theme_invalid` error with the
 * offending path; the returned theme falls back to the defaults for those members (read path).
 */
export function checkTheme(raw: unknown, definition: ThemeDefinition, refs: CollectedRefs, errors: Issue[]): ThemeSettings {
    const defaults = definition.defaults();
    if (raw === null || typeof raw !== "object") {
        errors.push({ code: "theme_invalid", path: ["theme"] });
        return defaults;
    }
    const input = raw as Record<string, unknown>;
    const bad = (key: string) => errors.push({ code: "theme_invalid", path: ["theme", key] });
    const pick = <T extends string>(key: string, allowed: readonly T[], fallback: T): T => {
        const value = input[key];
        if (value === undefined) return fallback;
        if (typeof value === "string" && (allowed as readonly string[]).includes(value)) return value as T;
        bad(key);
        return fallback;
    };

    const preset =
        input.preset === null || input.preset === undefined
            ? null
            : typeof input.preset === "string" && definition.presets.some((p) => p.key === input.preset)
              ? input.preset
              : (bad("preset"), null);
    let brand = defaults.brand_color;
    if (input.brand_color !== undefined) {
        if (isBrandColor(input.brand_color)) brand = input.brand_color.trim();
        else bad("brand_color");
    }
    const identityIn = (input.identity ?? {}) as Record<string, unknown>;
    const text = (key: "name" | "tagline") => {
        const value = identityIn[key] === null ? "" : identityIn[key];
        if (value === undefined) return defaults.identity[key];
        if (typeof value !== "string") {
            errors.push({ code: "theme_invalid", path: ["theme", "identity", key] });
            return defaults.identity[key];
        }
        const result = checkPlainText(value, { maxLength: THEME_TEXT_LIMITS[key] });
        if (!result.ok) {
            errors.push({ code: result.code, path: ["theme", "identity", key], params: result.params });
            return defaults.identity[key];
        }
        return result.value;
    };
    const media = (key: "logo" | "favicon") => {
        const value = mediaRef(identityIn[key]);
        if (value === "invalid") {
            errors.push({ code: "theme_invalid", path: ["theme", "identity", key] });
            return null;
        }
        if (value) refs.media.push({ id: value.media_id, path: ["theme", "identity", key] });
        return value;
    };

    return {
        preset,
        brand_color: brand,
        neutral: pick("neutral", definition.neutrals, defaults.neutral),
        corners: pick("corners", definition.corners, defaults.corners),
        fonts: pick(
            "fonts",
            definition.fonts.map((f) => f.key),
            defaults.fonts,
        ),
        identity: { name: text("name"), tagline: text("tagline"), logo: media("logo"), favicon: media("favicon") },
    };
}
