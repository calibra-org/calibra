import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { createClientGraph, isCovered } from "#/lib/i18n/client-graph";
import { CONSOLE_ROOT_MESSAGES, CONSOLE_SHELL_MESSAGES } from "#/lib/i18n/client-namespaces";

/** Vitest runs from the app root (`apps/admin`). */
const SRC = path.join(process.cwd(), "src");
const TREE = path.join(SRC, "app/[locale]");
const PANEL_KIT = path.resolve(process.cwd(), "../../packages/panel-kit/src");

const ROUTE_FILE = /^(page|layout|loading|error|not-found|template)\.tsx$/;

function files(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
        const full = path.join(dir, name);
        if (statSync(full).isDirectory()) return files(full);
        return ROUTE_FILE.test(name) ? [full] : [];
    });
}

/** The namespaces a route file ships itself: every `<ClientMessages namespaces={[…]}>` literal in it. */
function ownNamespaces(file: string): string[] {
    const text = readFileSync(file, "utf8");
    return [...text.matchAll(/<ClientMessages\s+namespaces=\{\[([^\]]*)\]\}/g)].flatMap((m) =>
        [...m[1]!.matchAll(/"([^"]+)"/g)].map((n) => n[1]!),
    );
}

/** Everything the browser holds for a route file: the root set, the shell set (signed-in and print routes), every layout above it, and its own. */
function provided(file: string): string[] {
    const out: string[] = [...CONSOLE_ROOT_MESSAGES, ...ownNamespaces(file)];
    if (/[\\/]\((authenticated|print)\)[\\/]/.test(file)) out.push(...CONSOLE_SHELL_MESSAGES);
    let dir = path.dirname(file);
    while (dir.startsWith(TREE)) {
        const layout = path.join(dir, "layout.tsx");
        if (existsSync(layout)) out.push(...ownNamespaces(layout));
        if (dir === TREE) break;
        dir = path.dirname(dir);
    }
    return out;
}

describe("console client messages", () => {
    const graph = createClientGraph(SRC, PANEL_KIT);
    const catalog = JSON.parse(readFileSync(path.join(process.cwd(), "messages/fa.json"), "utf8")) as Record<string, unknown>;

    it("every route file's client components find their namespaces in the messages shipped to them", () => {
        const missing: string[] = [];
        for (const file of files(TREE)) {
            const { namespaces, unscoped } = graph.clientNamespaces([file]);
            expect(unscoped, `useTranslations() without a namespace needs the whole catalog: ${unscoped.join(", ")}`).toEqual([]);
            const have = provided(file);
            for (const namespace of namespaces) {
                if (!isCovered(namespace, have)) missing.push(`${path.relative(TREE, file)}: ${namespace}`);
            }
        }
        expect(missing, "add these to the page's <ClientMessages namespaces> (or the shell set in client-namespaces.ts)").toEqual(
            [],
        );
    });

    it("the root and the shell ship their sets", () => {
        expect(readFileSync(path.join(TREE, "layout.tsx"), "utf8")).toMatch(/pickMessages\([^;]*CONSOLE_ROOT_MESSAGES\)/);
        expect(readFileSync(path.join(TREE, "(authenticated)/layout.tsx"), "utf8")).toContain(
            "<ClientMessages namespaces={CONSOLE_SHELL_MESSAGES}>",
        );
    });

    it("every shipped namespace exists in the catalog", () => {
        const resolve = (dotted: string) =>
            dotted.split(".").reduce<unknown>((v, k) => (v as Record<string, unknown>)?.[k], catalog);
        const listed = [...CONSOLE_ROOT_MESSAGES, ...CONSOLE_SHELL_MESSAGES, ...files(TREE).flatMap(ownNamespaces)];
        expect(listed.filter((n) => resolve(n) === undefined)).toEqual([]);
    });

    it("never ships the whole catalog, and keeps page copy out of the shell", () => {
        const shell: readonly string[] = CONSOLE_SHELL_MESSAGES;
        for (const heavy of ["Infra", "ShopDetail", "Tenants", "Billing", "Subscriptions"]) {
            expect(shell, `${heavy} is page copy, not shell copy`).not.toContain(heavy);
        }
    });
});
