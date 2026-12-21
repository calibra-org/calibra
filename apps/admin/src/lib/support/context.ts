import type { FailedRequest } from "#/lib/queries/query-errors";

/**
 * «اطلاعات پیوست‌شده» (`docs/support.md` §2 step 8): what a new ticket attaches about where the
 * member was, shown as removable chips before sending. Pure: the sheet feeds it the browser's
 * readings, so the rules (which keys, how they read, what a removed chip drops) are unit tested.
 * The API keeps only these keys and cleans every value again (`context_capture.ts`).
 */

export const CONTEXT_KEYS = ["page", "role", "plan", "browser", "screen", "app_build", "failed_requests"] as const;
export type ContextKey = (typeof CONTEXT_KEYS)[number];

export interface SupportContext {
    page?: string;
    role?: string;
    plan?: string;
    browser?: string;
    screen?: string;
    app_build?: string;
    locale?: string;
    timezone?: string;
    failed_requests?: FailedRequest[];
}

export interface ContextReadings {
    /** The shop-relative path the member was on when the sheet opened (no query string). */
    page: string | null;
    role: string | null;
    plan: string | null;
    userAgent: string | null;
    screen: { width: number; height: number } | null;
    appBuild: string | null;
    locale: string;
    timezone: string | null;
    failedRequests: readonly FailedRequest[];
}

/** A user agent reduced to "Browser version · OS", the part a support agent reads. */
export function describeBrowser(userAgent: string | null): string | null {
    if (!userAgent) return null;
    const browsers: Array<[RegExp, string]> = [
        [/Edg\/(\d+)/, "Edge"],
        [/OPR\/(\d+)/, "Opera"],
        [/SamsungBrowser\/(\d+)/, "Samsung Internet"],
        [/Firefox\/(\d+)/, "Firefox"],
        [/Chrome\/(\d+)/, "Chrome"],
        [/Version\/(\d+)[\d.]* .*Safari/, "Safari"],
    ];
    const systems: Array<[RegExp, string]> = [
        [/Android/, "Android"],
        [/iPhone|iPad|iPod/, "iOS"],
        [/Windows/, "Windows"],
        [/Mac OS X/, "macOS"],
        [/Linux/, "Linux"],
    ];
    const browser = browsers.find(([pattern]) => pattern.test(userAgent));
    const system = systems.find(([pattern]) => pattern.test(userAgent))?.[1] ?? null;
    const name = browser ? `${browser[1]} ${browser[0].exec(userAgent)?.[1] ?? ""}`.trim() : null;
    if (name === null && system === null) return userAgent.slice(0, 120);
    return [name, system].filter((part) => part !== null).join(" · ");
}

/** The context a new ticket starts with, before the member removes anything. */
export function captureContext(readings: ContextReadings): SupportContext {
    const context: SupportContext = { locale: readings.locale };
    if (readings.page) context.page = readings.page.split(/[?#]/)[0];
    if (readings.role) context.role = readings.role;
    if (readings.plan) context.plan = readings.plan;
    const browser = describeBrowser(readings.userAgent);
    if (browser) context.browser = browser;
    if (readings.screen) context.screen = `${readings.screen.width}×${readings.screen.height}`;
    if (readings.appBuild) context.app_build = readings.appBuild;
    if (readings.timezone) context.timezone = readings.timezone;
    if (readings.failedRequests.length > 0) context.failed_requests = [...readings.failedRequests];
    return context;
}

/** The chips the sheet lists, in reading order; `locale` and `timezone` ride along unlisted. */
export function contextChipKeys(context: SupportContext): ContextKey[] {
    return CONTEXT_KEYS.filter((key) => {
        const value = context[key];
        return Array.isArray(value) ? value.length > 0 : typeof value === "string" && value.length > 0;
    });
}

/** The context without one chip (the member removed it). */
export function withoutContextKey(context: SupportContext, key: ContextKey): SupportContext {
    const next = { ...context };
    delete next[key];
    return next;
}

/** A failed call as one short line: «۵۰۲ · POST /orders/12/refund». */
export function failedRequestLabel(entry: FailedRequest): string {
    return [entry.status === null ? null : String(entry.status), [entry.method, entry.path].filter(Boolean).join(" ") || null]
        .filter((part) => part !== null)
        .join(" · ");
}
