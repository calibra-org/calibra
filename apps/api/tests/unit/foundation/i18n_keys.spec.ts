import app from "@adonisjs/core/services/app";
import { test } from "@japa/runner";
import { readdir, readFile, stat } from "node:fs/promises";
import { join, relative } from "node:path";

import { ORDER_STATUS_VALUES } from "#enums/order_status";

/**
 * Static guard for the i18n key bug class: `@adonisjs/i18n`'s fs loader namespaces every entry by
 * its file name, so a key in `resources/lang/<locale>/messages.json` resolves only as
 * `messages.<path>`. A call like `ctx.i18n.t("errors.auth.invalid_credentials")` silently falls back
 * to its English default (or the raw key) in every locale. This suite scans the source for every
 * key literal and asserts it exists in BOTH catalogs, so neither a missing prefix nor a missing
 * translation can ship again.
 */
const SCAN_DIRS = ["app", "start", "commands", "providers"];
const LOCALES = ["en", "fa"] as const;

/** `i18n.t("…")` / `i18n?.t('…')` / ``i18n.t(`…`)`` — the first argument, across line breaks. */
const T_CALL_RE = /\bi18n\??\.t\(\s*(["'`])((?:(?!\1)[^\n])*)\1/g;

/**
 * A key-shaped literal anywhere (code-to-key maps, multi-line `t(` calls). Bare `errors.…` literals
 * are matched too so a map entry missing the `messages.` prefix fails instead of slipping past.
 */
const KEY_LITERAL_RE = /["'`]((?:messages\.[A-Za-z0-9_]+|errors)(?:\.[A-Za-z0-9_]+)+)["'`]/g;

/** Notification keys are stored without the namespace and rendered as `messages.<key>`. */
const NOTIFICATION_KEY_RE = /\b(?:titleKey|bodyKey):\s*(["'`])([^"'`$]+)\1/g;

async function walkTsFiles(dir: string): Promise<string[]> {
    const out: string[] = [];
    let names: string[];
    try {
        names = await readdir(dir);
    } catch {
        return out;
    }
    for (const name of names) {
        const full = join(dir, name);
        const info = await stat(full);
        if (info.isDirectory()) {
            out.push(...(await walkTsFiles(full)));
        } else if (name.endsWith(".ts")) {
            out.push(full);
        }
    }
    return out;
}

function flatten(node: unknown, prefix: string, into: Set<string>): Set<string> {
    if (node && typeof node === "object") {
        for (const [key, value] of Object.entries(node)) flatten(value, `${prefix}.${key}`, into);
    } else {
        into.add(prefix);
    }
    return into;
}

/**
 * Every `<file>.json` under `resources/lang/<locale>/`, flattened under its file-name namespace
 * (`messages.*`, `errors.*`) the same way the fs loader does.
 */
async function loadCatalogs(): Promise<Record<(typeof LOCALES)[number], Set<string>>> {
    const entries = await Promise.all(
        LOCALES.map(async (locale) => {
            const dir = app.makePath("resources", "lang", locale);
            const keys = new Set<string>();
            for (const name of (await readdir(dir)).filter((n) => n.endsWith(".json"))) {
                const raw = await readFile(join(dir, name), "utf8");
                flatten(JSON.parse(raw), name.slice(0, -".json".length), keys);
            }
            return [locale, keys] as const;
        }),
    );
    return Object.fromEntries(entries) as Record<(typeof LOCALES)[number], Set<string>>;
}

interface KeyRef {
    key: string;
    /** True when the literal interpolates `${…}`; only its static prefix is checked. */
    dynamic: boolean;
    where: string;
}

async function collectKeyRefs(): Promise<KeyRef[]> {
    const refs: KeyRef[] = [];
    const root = app.makePath();
    for (const sub of SCAN_DIRS) {
        for (const file of await walkTsFiles(join(root, sub))) {
            const rel = relative(root, file);
            const source = await readFile(file, "utf8");
            const lineOf = (index: number) => source.slice(0, index).split("\n").length;
            for (const match of source.matchAll(T_CALL_RE)) {
                const literal = match[2]!;
                const where = `${rel}:${lineOf(match.index!)}`;
                const templateAt = literal.indexOf("${");
                refs.push(
                    templateAt >= 0
                        ? { key: literal.slice(0, templateAt), dynamic: true, where }
                        : { key: literal, dynamic: false, where },
                );
            }
            for (const match of source.matchAll(KEY_LITERAL_RE)) {
                refs.push({ key: match[1]!, dynamic: false, where: `${rel}:${lineOf(match.index!)}` });
            }
            for (const match of source.matchAll(NOTIFICATION_KEY_RE)) {
                refs.push({ key: `messages.${match[2]!}`, dynamic: false, where: `${rel}:${lineOf(match.index!)}` });
            }
        }
    }
    return refs;
}

/** Reads the `CouponIneligibilityReason` union members straight from the source (it is type-only). */
async function couponIneligibilityReasons(): Promise<string[]> {
    const source = await readFile(app.makePath("app", "services", "discounter_service.ts"), "utf8");
    const block = /export type CouponIneligibilityReason\s*=([^;]+);/.exec(source)?.[1] ?? "";
    return [...block.matchAll(/"([a-z_]+)"/g)].map((m) => m[1]!);
}

test.group("i18n keys resolve in every catalog (static guard)", () => {
    test("every literal i18n key in the API source exists in en + fa", async ({ assert }) => {
        const catalogs = await loadCatalogs();
        const refs = await collectKeyRefs();
        assert.isAbove(refs.length, 20, "scanner found suspiciously few i18n keys — did the regex break?");

        const missing: string[] = [];
        for (const { key, dynamic, where } of refs) {
            for (const locale of LOCALES) {
                const keys = catalogs[locale];
                const ok = dynamic ? [...keys].some((k) => k.startsWith(key)) : keys.has(key);
                if (!ok) missing.push(`${where}  [${locale}] ${key}${dynamic ? "…" : ""}`);
            }
        }

        assert.deepEqual(
            missing,
            [],
            `i18n keys that don't resolve. Keys must carry the "messages." file prefix and exist in both catalogs:\n${missing.join("\n")}`,
        );
    });

    test("every runtime-built key (coupon reasons, order statuses, notifications) exists in en + fa", async ({ assert }) => {
        const catalogs = await loadCatalogs();
        const reasons = await couponIneligibilityReasons();
        assert.isAbove(reasons.length, 5, "could not parse CouponIneligibilityReason");

        const expected = [
            ...[...reasons, "not_found", "not_applied"].map((r) => `messages.errors.coupons.${r}`),
            ...ORDER_STATUS_VALUES.map((s) => `messages.order.status.${s}`),
            ...["import_finished", "import_failed", "export_finished", "export_failed"].flatMap((k) => [
                `messages.notifications.${k}.title`,
                `messages.notifications.${k}.body`,
            ]),
        ];

        const missing = LOCALES.flatMap((locale) =>
            expected.filter((key) => !catalogs[locale].has(key)).map((key) => `[${locale}] ${key}`),
        );
        assert.deepEqual(missing, []);
    });

    test("framework exception identifiers (auth 401, limiter 429) exist in en + fa", async ({ assert }) => {
        const catalogs = await loadCatalogs();
        const expected = ["errors.E_UNAUTHORIZED_ACCESS", "errors.E_INVALID_CREDENTIALS", "errors.E_TOO_MANY_REQUESTS"];
        const missing = LOCALES.flatMap((locale) =>
            expected.filter((key) => !catalogs[locale].has(key)).map((key) => `[${locale}] ${key}`),
        );
        assert.deepEqual(missing, []);
    });

    test("en and fa catalogs carry the same key set", async ({ assert }) => {
        const { en, fa } = await loadCatalogs();
        assert.deepEqual(
            [...en].filter((k) => !fa.has(k)),
            [],
            "keys present in en but missing from fa",
        );
        assert.deepEqual(
            [...fa].filter((k) => !en.has(k)),
            [],
            "keys present in fa but missing from en",
        );
    });
});
