import type { StatusTone } from "#/components/StatusBadge";
import type { AdminBanner, AdminBannerCreate, AdminBannerUpdate, BannerPlacementKey } from "#/lib/queries/banners";

/** Pure helpers behind the Banners screen: draft ↔ wire mapping, link hint, schedule fields, status tone. */

export type BannerLocale = "fa" | "en";
export const BANNER_LOCALES: readonly BannerLocale[] = ["fa", "en"];

export interface BannerCopy {
    alt: string;
    title: string;
    subtitle: string;
    cta: string;
}

/** A local date + time pair as the form edits it (`YYYY-MM-DD`, `HH:mm`); empty date = no bound. */
export interface ScheduleField {
    date: string;
    time: string;
}

export interface BannerImageValue {
    id: number;
    url: string;
}

export interface BannerDraft {
    id: number | null;
    placement: BannerPlacementKey;
    desktop: BannerImageValue | null;
    mobile: BannerImageValue | null;
    link: string;
    isActive: boolean;
    startsAt: ScheduleField;
    endsAt: ScheduleField;
    copy: Record<BannerLocale, BannerCopy>;
}

const EMPTY_COPY: BannerCopy = { alt: "", title: "", subtitle: "", cta: "" };

function pad(value: number): string {
    return String(value).padStart(2, "0");
}

/** Splits an ISO instant into the operator's local date + time; `null` → empty field. */
export function isoToSchedule(iso: string | null | undefined): ScheduleField {
    if (!iso) return { date: "", time: "" };
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return { date: "", time: "" };
    return {
        date: `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`,
        time: `${pad(date.getHours())}:${pad(date.getMinutes())}`,
    };
}

/**
 * Joins a local date + time back into an ISO instant. An empty date means "no bound" (`null`); a
 * missing time defaults to the start of the day.
 */
export function scheduleToIso(field: ScheduleField): string | null {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(field.date)) return null;
    const time = /^\d{2}:\d{2}$/.test(field.time) ? field.time : "00:00";
    const date = new Date(`${field.date}T${time}:00`);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/** True when both bounds are set and the end is not after the start (the API refuses it too). */
export function isInvertedWindow(startsAt: ScheduleField, endsAt: ScheduleField): boolean {
    const start = scheduleToIso(startsAt);
    const end = scheduleToIso(endsAt);
    return start !== null && end !== null && Date.parse(end) <= Date.parse(start);
}

/**
 * Client-side hint for the link field, mirroring the API rule: empty (not a link), a shop path
 * starting with a single `/`, or an absolute http(s) URL. The API stays the authority.
 */
export function isPlausibleLink(raw: string): boolean {
    const value = raw.trim();
    if (value.length === 0) return true;
    if (/\s/.test(value)) return false;
    if (value.startsWith("/")) return !value.startsWith("//") && !value.startsWith("/\\");
    try {
        const url = new URL(value);
        return (url.protocol === "https:" || url.protocol === "http:") && url.hostname.length > 0;
    } catch {
        return false;
    }
}

export function isExternalLink(link: string | null | undefined): boolean {
    return typeof link === "string" && /^https?:\/\//i.test(link);
}

export function emptyDraft(placement: BannerPlacementKey): BannerDraft {
    return {
        id: null,
        placement,
        desktop: null,
        mobile: null,
        link: "",
        isActive: true,
        startsAt: { date: "", time: "" },
        endsAt: { date: "", time: "" },
        copy: { fa: { ...EMPTY_COPY }, en: { ...EMPTY_COPY } },
    };
}

export function draftFromBanner(banner: AdminBanner): BannerDraft {
    const copy = { fa: { ...EMPTY_COPY }, en: { ...EMPTY_COPY } };
    for (const row of banner.translations) {
        copy[row.locale] = {
            alt: row.alt,
            title: row.title ?? "",
            subtitle: row.subtitle ?? "",
            cta: row.cta_label ?? "",
        };
    }
    return {
        id: banner.id,
        placement: banner.placement,
        desktop: banner.desktop_media ? { id: banner.desktop_media.id, url: banner.desktop_media.preview_url } : null,
        mobile: banner.mobile_media ? { id: banner.mobile_media.id, url: banner.mobile_media.preview_url } : null,
        link: banner.link_url ?? "",
        isActive: banner.is_active,
        startsAt: isoToSchedule(banner.starts_at),
        endsAt: isoToSchedule(banner.ends_at),
        copy,
    };
}

function translationsOf(draft: BannerDraft) {
    return BANNER_LOCALES.map((locale) => ({
        locale,
        alt: draft.copy[locale].alt.trim(),
        title: draft.copy[locale].title.trim(),
        subtitle: draft.copy[locale].subtitle.trim(),
        cta_label: draft.copy[locale].cta.trim(),
    }));
}

/** The full write body for a draft — the API turns empty copy into `null` and skips unchanged fields. */
export function draftToUpdate(draft: BannerDraft): AdminBannerUpdate {
    const link = draft.link.trim();
    return {
        ...(draft.desktop ? { desktop_media_id: draft.desktop.id } : {}),
        mobile_media_id: draft.mobile?.id ?? null,
        is_active: draft.isActive,
        link_url: link.length === 0 ? null : link,
        starts_at: scheduleToIso(draft.startsAt),
        ends_at: scheduleToIso(draft.endsAt),
        translations: translationsOf(draft),
    };
}

/** Create body; `null` until the required desktop artwork is chosen. */
export function draftToCreate(draft: BannerDraft): AdminBannerCreate | null {
    if (!draft.desktop) return null;
    return {
        ...draftToUpdate(draft),
        placement: draft.placement,
        desktop_media_id: draft.desktop.id,
        is_active: draft.isActive,
    };
}

export function bannerStatusTone(status: AdminBanner["status"]): StatusTone {
    switch (status) {
        case "live":
            return "success";
        case "scheduled":
            return "info";
        case "expired":
            return "neutral";
        case "inactive":
            return "neutral";
        case "missing_image":
            return "danger";
    }
}

/** CSS `aspect-ratio` for a recommended artwork size (`1800 / 500`). */
export function aspectRatioOf(size: { width: number; height: number } | null | undefined): string {
    if (!size || size.width <= 0 || size.height <= 0) return "2 / 1";
    return `${size.width} / ${size.height}`;
}
