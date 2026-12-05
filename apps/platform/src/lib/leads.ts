import type { PillTone } from "#/components/StatusPill";
import type { LeadStatus } from "#/lib/types";

/** Instagram's username alphabet: letters, digits, `.` and `_`, at most 30 characters. */
const HANDLE = /^[A-Za-z0-9._]{1,30}$/;
const PROFILE_URL = /^(?:https?:\/\/)?(?:www\.)?instagram\.com\/([^/?#\s]+)\/?(?:[?#].*)?$/i;

/**
 * The Instagram username in a lead's «نام فروشگاه یا آیدی اینستاگرام» answer, or `null` when it reads
 * as a shop name. Only an explicit `@handle` or an instagram.com profile link counts: a bare Latin
 * word ("danehodam") is as likely a shop name, so it stays text.
 */
export function instagramHandle(shopName: string | null | undefined): string | null {
    const value = shopName?.trim() ?? "";
    if (value.startsWith("@")) {
        const handle = value.slice(1);
        return HANDLE.test(handle) ? handle : null;
    }
    const match = PROFILE_URL.exec(value);
    if (match !== null && HANDLE.test(match[1])) return match[1];
    return null;
}

/** The CTAs the marketing form reports as `source_ref`; anything else is shown as the raw code. */
export const LEAD_REFS = ["hero", "header", "final", "start", "faq"] as const;
export type LeadRef = (typeof LEAD_REFS)[number];

export function isKnownRef(ref: string | null | undefined): ref is LeadRef {
    return (LEAD_REFS as readonly string[]).includes(ref ?? "");
}

const STATUS_TONE: Record<LeadStatus, PillTone> = {
    new: "info",
    contacted: "warning",
    converted: "success",
    spam: "neutral",
};

/** Dot tone for a lead status: new → info, contacted → warning (in progress), converted → success, spam → muted. */
export function leadStatusTone(status: LeadStatus): PillTone {
    return STATUS_TONE[status];
}

/** A note as the API stores it: trimmed, and empty means none. */
export function normalizeNote(note: string): string | null {
    const trimmed = note.trim();
    return trimmed === "" ? null : trimmed;
}
