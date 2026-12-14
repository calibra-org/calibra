import { readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";

import en from "../../../messages/en.json";
import fa from "../../../messages/fa.json";

import {
    activeGroupId,
    activeNavId,
    activeReportId,
    allNavLinks,
    ANALYTICS_REPORTS,
    NAV_FOOTER,
    NAV_GROUPS,
    NAV_TOP,
} from "./nav-config";
import { pathMatches, SETTINGS_TABS } from "./settings-tabs";

/**
 * Guards the sidebar contract (spec §6.11): its shape, and that every page under the authenticated
 * layout lights exactly one nav link, so no route becomes unreachable or leaves the sidebar dark.
 */

const AUTH_ROOT = join(__dirname, "../../app/[locale]/[shop]/(authenticated)");

/** Sample values for dynamic segments, so a route pattern becomes a concrete path. */
const SAMPLE_PARAMS: Record<string, string> = { id: "42", group: "general", code: "zarinpal" };

/** Every `page.tsx` under the authenticated layout as its URL segments, route groups dropped. */
function authenticatedPages(): string[][] {
    const pages: string[][] = [];
    const walk = (dir: string) => {
        for (const entry of readdirSync(dir)) {
            const full = join(dir, entry);
            if (statSync(full).isDirectory()) walk(full);
            else if (entry === "page.tsx") {
                pages.push(
                    relative(AUTH_ROOT, dir)
                        .split(sep)
                        .filter((segment) => segment !== "" && !/^\(.*\)$/.test(segment)),
                );
            }
        }
    };
    walk(AUTH_ROOT);
    return pages;
}

const pages = authenticatedPages();

/** Each page as a concrete path, its dynamic segments filled with sample values. */
function authenticatedRoutes(): string[] {
    return pages
        .map((segments) => {
            const filled = segments.map((segment) => {
                const param = /^\[(.+)\]$/.exec(segment)?.[1];
                return param === undefined ? segment : (SAMPLE_PARAMS[param] ?? "x");
            });
            return `/${filled.join("/")}`;
        })
        .sort();
}

/** True when some page renders `href` (a dynamic segment matches any value). */
function pageExists(href: string): boolean {
    const parts = href.split("/").filter(Boolean);
    return pages.some(
        (segments) =>
            segments.length === parts.length &&
            segments.every((segment, index) => /^\[.+\]$/.test(segment) || segment === parts[index]),
    );
}

/**
 * Pages that intentionally light no link. The print routes (invoice, packing slip) are exempt as
 * print documents; they currently resolve to Orders, which is fine either way. The subscription
 * page is reached only from the trial-ended banner (PLAN 8.6), and the notifications page from the
 * top bar's bell.
 */
const HIDDEN_ROUTES = new Set(["/notifications", "/orders/42/invoice", "/orders/42/packing-slip", "/subscription"]);

/** Every link whose longest matching prefix ties for the best, to prove the winner is unique. */
function bestMatches(pathname: string): string[] {
    let bestLength = -1;
    let ids: string[] = [];
    for (const link of allNavLinks()) {
        const lengths = [link.href, ...(link.match ?? [])].filter((prefix) => pathMatches(pathname, prefix)).map((p) => p.length);
        if (lengths.length === 0) continue;
        const length = Math.max(...lengths);
        if (length > bestLength) {
            bestLength = length;
            ids = [link.id];
        } else if (length === bestLength) ids.push(link.id);
    }
    return ids;
}

const routes = authenticatedRoutes();

describe("nav structure", () => {
    it("has 9 level-1 icons, none repeated", () => {
        const icons = [...NAV_TOP, ...NAV_GROUPS, ...NAV_FOOTER].map((row) => row.icon);
        expect(icons).toHaveLength(9);
        expect(new Set(icons).size).toBe(9);
    });

    /**
     * The blog group holds only «همهٔ نوشته‌ها» until its categories and tags screens land (blog
     * WP13); no nav entry ships before the screen it opens.
     */
    const SINGLE_CHILD_UNTIL_WP13: ReadonlySet<string> = new Set(["blog"]);

    it("gives every group at least two children, no href, and children without icons", () => {
        for (const group of NAV_GROUPS) {
            expect(group.children.length, group.id).toBeGreaterThanOrEqual(SINGLE_CHILD_UNTIL_WP13.has(group.id) ? 1 : 2);
            expect("href" in group, group.id).toBe(false);
            for (const child of group.children) expect("icon" in child, child.id).toBe(false);
        }
    });

    it("keeps link ids and hrefs unique", () => {
        const links = allNavLinks();
        expect(new Set(links.map((link) => link.id)).size).toBe(links.length);
        expect(new Set(links.map((link) => link.href)).size).toBe(links.length);
    });

    it("points every link, report and settings tab at a real page", () => {
        const targets = [...allNavLinks(), ...ANALYTICS_REPORTS, ...SETTINGS_TABS].map((link) => link.href);
        for (const href of targets) expect(pageExists(href), href).toBe(true);
    });

    it("keeps Shop design out of the settings rail and in Online store", () => {
        expect(SETTINGS_TABS.map((tab) => tab.href)).not.toContain("/design");
        expect(NAV_GROUPS.find((group) => group.id === "onlineStore")?.children.map((child) => child.id)).toContain("design");
    });

    it.each([
        ["fa", fa],
        ["en", en],
    ] as const)("has every label and count string in %s", (_locale, messages) => {
        const nav = messages.Nav as Record<string, unknown>;
        const keys = [
            ...allNavLinks().flatMap((link) => [link.labelKey, link.paletteLabelKey]),
            ...NAV_GROUPS.map((group) => group.labelKey),
            ...ANALYTICS_REPORTS.flatMap((report) => [report.labelKey, report.paletteLabelKey]),
            "main",
            "reports",
            "pendingInGroup",
        ].filter((key): key is string => key !== undefined);
        for (const key of keys) expect(typeof nav[key], key).toBe("string");
        const counts = nav.counts as Record<string, string>;
        for (const link of allNavLinks()) {
            if (link.count !== undefined) expect(counts[link.count], link.count).toContain("{count}");
        }
    });
});

describe("active link", () => {
    it("finds the authenticated pages", () => {
        expect(routes.length).toBeGreaterThan(40);
    });

    it.each(routes.filter((route) => !HIDDEN_ROUTES.has(route)))("%s lights exactly one link", (route) => {
        expect(activeNavId(route), route).toBeDefined();
        expect(bestMatches(route), route).toHaveLength(1);
    });

    it("lists only real routes as intentionally hidden", () => {
        for (const route of HIDDEN_ROUTES) expect(routes, route).toContain(route);
    });

    it.each([
        ["/dashboard", "dashboard"],
        ["/analytics", "analytics"],
        ["/analytics/stock", "analytics"],
        ["/orders/new", "orders"],
        ["/orders/42", "orders"],
        ["/customers/42", "customers"],
        ["/products", "products"],
        ["/products/new", "products"],
        ["/products/42", "products"],
        ["/products/import", "products"],
        ["/products/import/history", "products"],
        ["/products/export/history", "products"],
        ["/products/categories", "categories"],
        ["/products/attributes/42", "attributes"],
        ["/products/reviews", "reviews"],
        ["/media/42", "media"],
        ["/coupons/new", "coupons"],
        ["/marketing/collections/42", "collections"],
        ["/design", "design"],
        ["/pages/new", "pages"],
        ["/templates", "templates"],
        ["/settings", "settings"],
        ["/settings/returns", "settings"],
        ["/tax/rates", "settings"],
        ["/shipping/methods", "settings"],
        ["/payments/zarinpal", "settings"],
        ["/messages", "settings"],
        ["/ai", "ai"],
        ["/ai/approvals/mpl_x", "ai"],
    ])("%s lights %s", (pathname, id) => {
        expect(activeNavId(pathname)).toBe(id);
    });

    it("never matches a bare string prefix", () => {
        expect(activeNavId("/productsx")).toBeUndefined();
        expect(activeNavId("/profile")).toBeUndefined();
    });

    it("names the group that holds the active link", () => {
        expect(activeGroupId("/returns/42")).toBe("sales");
        expect(activeGroupId("/products/tags")).toBe("catalog");
        expect(activeGroupId("/design")).toBe("onlineStore");
        expect(activeGroupId("/templates")).toBe("onlineStore");
        expect(activeGroupId("/dashboard")).toBeUndefined();
        expect(activeGroupId("/settings/general")).toBeUndefined();
    });
});

describe("analytics report tabs", () => {
    it("covers every analytics page with exactly one report tab", () => {
        const analyticsPages = routes.filter((route) => pathMatches(route, "/analytics"));
        expect(analyticsPages).toHaveLength(ANALYTICS_REPORTS.length);
        for (const route of analyticsPages) expect(activeReportId(route), route).toBeDefined();
        expect(new Set(analyticsPages.map(activeReportId)).size).toBe(ANALYTICS_REPORTS.length);
    });

    it("lights the overview only on the section root", () => {
        expect(activeReportId("/analytics")).toBe("overview");
        expect(activeReportId("/analytics/revenue")).toBe("revenue");
        expect(activeReportId("/dashboard")).toBeUndefined();
    });
});
