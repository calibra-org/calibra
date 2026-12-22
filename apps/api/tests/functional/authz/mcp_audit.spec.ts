import router from "@adonisjs/core/services/router";
import { test } from "@japa/runner";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { MCP_ROUTE_POLICY } from "#authz/mcp_policy";

const API_ROOT = resolve(import.meta.dirname, "../../..");

/**
 * Services that write their own audit rows, keyed by the identifier a controller calls them through,
 * with the file that must call `recordAudit` (`docs/mcp.md` §4.9.4). A controller method that calls one
 * of these counts as audited. Add a service here only when every write it performs is audited.
 */
export const AUDITED_SERVICES: Readonly<Record<string, string>> = {
    auditPage: "app/services/pages/page_service.ts",
    auditComposer: "app/services/composer/editor_context.ts",
    auditPost: "app/services/posts/post_service.ts",
    createSalesInvoice: "app/services/sales_invoices/invoice_service.ts",
    updateSalesInvoice: "app/services/sales_invoices/invoice_service.ts",
};

type Constructor = { prototype: Record<string, unknown>; name: string };

interface WriteHandler {
    route: string;
    controller: Constructor | null;
    method: string;
}

/** A controller class, or the class behind a lazy `() => import(…)` reference. */
async function controllerOf(reference: unknown): Promise<Constructor | null> {
    if (typeof reference !== "function") return null;
    if (reference.prototype !== undefined) return reference as unknown as Constructor;
    const loaded = (await (reference as () => Promise<{ default?: unknown }>)()).default;
    return typeof loaded === "function" ? (loaded as unknown as Constructor) : null;
}

/** Every write route of the policy with its controller class and method (`router.toJSON()`). */
async function writeHandlers(): Promise<WriteHandler[]> {
    const byName = new Map(
        Object.values(router.toJSON())
            .flat()
            .filter((route) => route.name !== undefined)
            .map((route) => [route.name as string, route]),
    );
    const writes = Object.entries(MCP_ROUTE_POLICY).filter(([, entry]) => entry.access === "write");
    return Promise.all(
        writes.map(async ([name]) => {
            const handler = byName.get(name)?.handler;
            if (!handler || typeof handler === "function" || !Array.isArray(handler.reference)) {
                return { route: name, controller: null, method: "" };
            }
            return { route: name, controller: await controllerOf(handler.reference[0]), method: handler.method };
        }),
    );
}

/**
 * The source of `method` plus every `this.<helper>(…)` it reaches on the same class, so a write that
 * audits through a private helper still counts.
 */
function methodSource(controller: Constructor, method: string): string {
    const seen = new Set<string>();
    const queue = [method];
    const parts: string[] = [];
    while (queue.length > 0) {
        const name = queue.shift() as string;
        if (seen.has(name)) continue;
        seen.add(name);
        const fn = controller.prototype[name];
        if (typeof fn !== "function") continue;
        const source = String(fn);
        parts.push(source);
        for (const match of source.matchAll(/this\.([A-Za-z_$][\w$]*)\s*\(/g)) queue.push(match[1]);
    }
    return parts.join("\n");
}

function audits(source: string): boolean {
    if (/\brecordAudit\s*\(/.test(source)) return true;
    return Object.keys(AUDITED_SERVICES).some((service) => new RegExp(`\\b${service}\\s*[.(]`).test(source));
}

/**
 * Every grant write leaves an attributable audit row (`docs/mcp.md` §4.9.4, §4.9.6): each `access:
 * "write"` entry of MCP_ROUTE_POLICY resolves to a controller method that calls `recordAudit` itself,
 * through a helper on its class, or through a service in AUDITED_SERVICES.
 */
test.group("authz / mcp audit", () => {
    test("every AUDITED_SERVICES file calls recordAudit", ({ assert }) => {
        const silent = Object.entries(AUDITED_SERVICES)
            .filter(([, file]) => !/\brecordAudit\s*\(/.test(readFileSync(resolve(API_ROOT, file), "utf8")))
            .map(([service, file]) => `${service} (${file})`);
        assert.deepEqual(silent, [], `AUDITED_SERVICES entries whose file never calls recordAudit:\n  ${silent.join("\n  ")}`);
    });

    test("every write route of the MCP policy records an audit row", async ({ assert }) => {
        const handlers = await writeHandlers();
        assert.isAbove(handlers.length, 20);

        const unresolved = handlers.filter((handler) => handler.controller === null).map((handler) => handler.route);
        assert.deepEqual(
            unresolved,
            [],
            `Write routes without a [Controller, "method"] handler:\n  ${unresolved.join("\n  ")}\n→ bind each to a controller method`,
        );

        const silent = handlers
            .filter((handler) => handler.controller !== null)
            .filter((handler) => !audits(methodSource(handler.controller as Constructor, handler.method)))
            .map((handler) => `${handler.route} → ${(handler.controller as Constructor).name}.${handler.method}`);
        assert.deepEqual(
            silent,
            [],
            `Write routes whose controller method records no audit row:\n  ${silent.join("\n  ")}\n→ call recordAudit (app/services/admin_audit_log_service.ts) once per changed entity, or route the write through a service listed in AUDITED_SERVICES`,
        );
    });
});
