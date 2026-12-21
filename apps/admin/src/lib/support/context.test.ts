import { describe, expect, it } from "vitest";

import { captureContext, contextChipKeys, describeBrowser, failedRequestLabel, withoutContextKey } from "./context";

const CHROME_ANDROID =
    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
const SAFARI_IOS =
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
const EDGE_WINDOWS =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0";

/** The context a ticket carries, shown as removable chips (`docs/support.md` §2 step 8). */
describe("describeBrowser", () => {
    it.each([
        [CHROME_ANDROID, "Chrome 131 · Android"],
        [SAFARI_IOS, "Safari 18 · iOS"],
        [EDGE_WINDOWS, "Edge 131 · Windows"],
    ])("%s → %s", (agent, label) => {
        expect(describeBrowser(agent)).toBe(label);
    });

    it("returns null without a user agent and a clipped raw string for an unknown one", () => {
        expect(describeBrowser(null)).toBeNull();
        expect(describeBrowser("x".repeat(200))).toHaveLength(120);
    });
});

describe("captureContext", () => {
    const readings = {
        page: "/orders/12?tab=notes#top",
        role: "owner",
        plan: "Pro",
        userAgent: CHROME_ANDROID,
        screen: { width: 390, height: 844 },
        appBuild: null,
        locale: "fa",
        timezone: "Asia/Tehran",
        failedRequests: [
            { request_id: "r1", status: 502, code: null, method: "POST", path: "/orders/12/refund", at: "2026-12-21T08:00:00Z" },
        ],
    };

    it("keeps the path without its query, and lists the chips in reading order", () => {
        const context = captureContext(readings);
        expect(context.page).toBe("/orders/12");
        expect(context.screen).toBe("390×844");
        expect(context.app_build).toBeUndefined();
        expect(contextChipKeys(context)).toEqual(["page", "role", "plan", "browser", "screen", "failed_requests"]);
    });

    it("removes one chip and nothing else", () => {
        const context = withoutContextKey(captureContext(readings), "failed_requests");
        expect(context.failed_requests).toBeUndefined();
        expect(context.page).toBe("/orders/12");
        expect(context.locale).toBe("fa");
    });

    it("labels a failed call as status, method and path", () => {
        expect(failedRequestLabel(readings.failedRequests[0]!)).toBe("502 · POST /orders/12/refund");
        expect(failedRequestLabel({ request_id: null, status: null, code: null, method: null, path: null, at: "" })).toBe("");
    });
});
