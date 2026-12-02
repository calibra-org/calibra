import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

/**
 * A source-level walk of the admin's import graph, for tests only: which message namespaces can a
 * route's CLIENT components ask for? From an entry (a page or layout), server modules are followed
 * through their imports; the moment a module is `"use client"` (or is imported by one), every
 * `useTranslations("…")` literal in it (and every `namespace="…"` prop, which `SubTabs` hands to
 * `useTranslations`) and everything it imports counts. Dynamic imports (`import("…")`,
 * `next/dynamic`) and `@raayti/panel-kit` (raw TS source) are followed too. Pure Node, no bundler.
 * The storefront has its own copy (`apps/web/src/lib/i18n/client-graph.ts`).
 */

const IMPORT_RE = /(?:import|export)\s+(?:type\s+)?(?:[^"';]*?\sfrom\s+)?["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g;
const TRANSLATIONS_RE = /useTranslations\(\s*["']([^"']+)["']\s*\)/g;
const NAMESPACE_PROP_RE = /\bnamespace="([^"]+)"/g;
const BARE_TRANSLATIONS_RE = /useTranslations\(\s*\)/;
const PANEL_KIT = "@raayti/panel-kit";
const EXTENSIONS = ["", ".ts", ".tsx", "/index.ts", "/index.tsx"];

export interface ClientNamespaceReport {
    /** Every namespace a client module reachable from the entries asks for. */
    namespaces: Set<string>;
    /** Client modules calling `useTranslations()` with no namespace (they need the whole catalog). */
    unscoped: string[];
}

export function createClientGraph(srcDir: string, panelKitSrc: string) {
    const sources = new Map<string, string>();
    const read = (file: string) => {
        let text = sources.get(file);
        if (text === undefined) {
            text = readFileSync(file, "utf8");
            sources.set(file, text);
        }
        return text;
    };

    const resolve = (specifier: string, from: string): string | null => {
        let base: string;
        if (specifier.startsWith("#/")) base = path.join(srcDir, specifier.slice(2));
        else if (specifier.startsWith("./") || specifier.startsWith("../")) base = path.resolve(path.dirname(from), specifier);
        else if (specifier === PANEL_KIT) base = path.join(panelKitSrc, "index");
        else if (specifier.startsWith(`${PANEL_KIT}/`)) base = path.join(panelKitSrc, specifier.slice(PANEL_KIT.length + 1));
        else return null;
        /** panel-kit's `./motion`, `./cn` and `./contrast` exports live under `src/lib/`. */
        const bases = specifier.startsWith(`${PANEL_KIT}/`) ? [base, path.join(panelKitSrc, "lib", path.basename(base))] : [base];
        for (const candidateBase of bases) {
            for (const suffix of EXTENSIONS) {
                const candidate = candidateBase + suffix;
                if (/\.(ts|tsx)$/.test(candidate) && existsSync(candidate)) return candidate;
            }
        }
        return null;
    };

    const imports = (file: string): string[] => {
        const out: string[] = [];
        for (const match of read(file).matchAll(IMPORT_RE)) {
            const specifier = match[1] ?? match[2];
            if (!specifier) continue;
            if (/^import\s+type\s/.test(match[0]) || /^export\s+type\s/.test(match[0])) continue;
            const target = resolve(specifier, file);
            if (target && !target.endsWith(".test.ts")) out.push(target);
        }
        return out;
    };

    const isClient = (file: string) => /^\s*(?:\/\*[\s\S]*?\*\/\s*)?["']use client["']/.test(read(file));

    /** The namespaces the client side of `entries` can request. */
    function clientNamespaces(entries: readonly string[]): ClientNamespaceReport {
        const namespaces = new Set<string>();
        const unscoped: string[] = [];
        const seenServer = new Set<string>();
        const seenClient = new Set<string>();
        const visit = (file: string, client: boolean) => {
            const asClient = client || isClient(file);
            const seen = asClient ? seenClient : seenServer;
            if (seen.has(file)) return;
            seen.add(file);
            if (asClient) {
                const text = read(file);
                for (const match of text.matchAll(TRANSLATIONS_RE)) namespaces.add(match[1]!);
                for (const match of text.matchAll(NAMESPACE_PROP_RE)) namespaces.add(match[1]!);
                if (BARE_TRANSLATIONS_RE.test(text)) unscoped.push(file);
            }
            for (const target of imports(file)) visit(target, asClient);
        };
        for (const entry of entries) visit(entry, false);
        return { namespaces, unscoped };
    }

    return { clientNamespaces };
}

/** Whether `namespace` (e.g. `bazaar.home.hero`) is covered by one of `provided` (e.g. `bazaar.home`). */
export function isCovered(namespace: string, provided: readonly string[]): boolean {
    return provided.some((path) => namespace === path || namespace.startsWith(`${path}.`));
}
