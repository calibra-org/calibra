import { NAV_GROUP_IDS, type NavGroupId } from "./nav-config";

/**
 * The sidebar's saved group state (spec §6.11.3). Pure helpers shared by the server layout (which
 * reads the cookie so the first paint already matches) and the client store (which writes both the
 * per-user localStorage entry and the cookie mirror). No `"use client"`: the layout imports it.
 */

/** Cookie mirror of the closed set, read by the authenticated layout. */
export const NAV_STATE_COOKIE = "raayti-admin-nav";

/** Per-user localStorage key. The version suffix lets a future shape change ignore old entries. */
export function navStorageKey(userId: number | string): string {
    return `raayti-admin-nav.v1:${userId}`;
}

function isGroupId(value: unknown): value is NavGroupId {
    return typeof value === "string" && (NAV_GROUP_IDS as readonly string[]).includes(value);
}

/** Keeps the known group ids from an untrusted list, once each, in nav order. */
function cleanClosed(value: unknown): NavGroupId[] {
    if (!Array.isArray(value)) return [];
    const present = new Set(value.filter(isGroupId));
    return NAV_GROUP_IDS.filter((id) => present.has(id));
}

/**
 * The closed set the cookie carries for `userId`, or `null` when there is no cookie, it is malformed,
 * or it belongs to another user (a shared browser after a sign-out and a different sign-in).
 */
export function parseNavCookie(raw: string | undefined, userId: number | string): NavGroupId[] | null {
    if (raw === undefined || raw === "") return null;
    try {
        const parsed: unknown = JSON.parse(decodeURIComponent(raw));
        if (typeof parsed !== "object" || parsed === null) return null;
        const record = parsed as { u?: unknown; closed?: unknown };
        if (String(record.u) !== String(userId)) return null;
        return cleanClosed(record.closed);
    } catch {
        return null;
    }
}

/** The cookie value for a closed set: URI-encoded JSON `{ u, closed }`. */
export function serializeNavCookie(userId: number | string, closed: readonly NavGroupId[]): string {
    return encodeURIComponent(JSON.stringify({ u: userId, closed: cleanClosed([...closed]) }));
}

/** The closed set stored in localStorage (`{ "closed": [...] }`), or `null` when absent or malformed. */
export function parseNavStorage(raw: string | null): NavGroupId[] | null {
    if (raw === null || raw === "") return null;
    try {
        const parsed: unknown = JSON.parse(raw);
        if (typeof parsed !== "object" || parsed === null) return null;
        return cleanClosed((parsed as { closed?: unknown }).closed);
    } catch {
        return null;
    }
}

export function serializeNavStorage(closed: readonly NavGroupId[]): string {
    return JSON.stringify({ closed: cleanClosed([...closed]) });
}

/**
 * Per-visit open states that win over the saved ones: the user's toggles, and the groups the route
 * auto-opened. They are never saved.
 */
export type NavOverrides = Partial<Record<NavGroupId, boolean>>;

/**
 * Applies a route change to the overrides. Entering a group (its id becomes the active group, by a
 * link, the palette or the back button) opens it for the rest of the visit, so leaving it again never
 * closes it, and a toggle the user made inside a group sticks while they stay in it. Returns the same
 * object when nothing changes, so callers can skip a state update.
 */
export function enterGroup(
    overrides: NavOverrides,
    previous: NavGroupId | undefined,
    next: NavGroupId | undefined,
): NavOverrides {
    if (next === undefined || next === previous || overrides[next] === true) return overrides;
    return { ...overrides, [next]: true };
}

/**
 * Whether a group shows open (spec §6.11.3): this visit's override first (the user's toggle, or an
 * auto-open by the route), then the route itself, then the saved state, and open by default.
 */
export function isGroupOpen(
    id: NavGroupId,
    {
        overrides,
        savedClosed,
        activeGroup,
    }: { overrides: NavOverrides; savedClosed: readonly NavGroupId[]; activeGroup: NavGroupId | undefined },
): boolean {
    const override = overrides[id];
    if (override !== undefined) return override;
    if (activeGroup === id) return true;
    return !savedClosed.includes(id);
}

/** The saved closed set after the user opened or closed `id`. */
export function toggleSaved(savedClosed: readonly NavGroupId[], id: NavGroupId, open: boolean): NavGroupId[] {
    const rest = savedClosed.filter((candidate) => candidate !== id);
    return cleanClosed(open ? rest : [...rest, id]);
}
