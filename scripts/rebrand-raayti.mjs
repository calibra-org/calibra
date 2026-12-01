#!/usr/bin/env node
// @ts-check
/**
 * `node scripts/rebrand-raayti.mjs` — the Calibra → Raayti rename codemod.
 *
 * Rewrites every tracked text file (and any tracked path) that still carries the old brand, in
 * three layers that run in a fixed order:
 *
 *   1. **Protect.** Spans that must keep the old spelling are masked first: the GitHub org/repo
 *      slug and the owner's local directory (`calibra-org`, `calibra-org/calibra`,
 *      `calibra-org-calibra`), the English word family `calibrate` / `calibration`, and any line
 *      carrying a `rebrand-raayti:keep` pragma (or the line after a `rebrand-raayti:keep-next-line`
 *      pragma).
 *   2. **Specific rules.** Copy rewrites, the production domain split (platform on raayti.ir,
 *      shops directly under raayti.com), the deploy/CI wiring for the new shop-domain variable,
 *      the Persian spellings, and two fixture special cases. Each rule is file-scoped where the
 *      text is not globally unique.
 *   3. **Generic rule.** Every remaining `calibra` in any letter case becomes `raayti` in the same
 *      case shape (`calibra` → `raayti`, `Calibra` → `Raayti`, `CALIBRA` → `RAAYTI`). A mixed-case
 *      spelling the script has no mapping for is left alone and reported as residue.
 *   4. **Manifest order.** A `package.json` the rename touched gets its dependency maps re-sorted,
 *      because `@raayti/*` sorts elsewhere than `@calibra/*` did and sherif enforces the order.
 *
 * Every rule maps old → new and nothing maps back, and every inserting rule is guarded by the old
 * text it consumes, so a second run is a no-op. Re-run it after a branch that still uses the old
 * names merges (the `feat/pages-*` work) and it picks up only the new occurrences.
 *
 * Usage:
 *   node scripts/rebrand-raayti.mjs --dry-run   report what would change, write nothing
 *   node scripts/rebrand-raayti.mjs             apply (refuses on a dirty working tree)
 *   node scripts/rebrand-raayti.mjs --check     report residue only; exit 1 when any is found
 *                                               (wired into `pnpm run lint` as `lint:brand`)
 *
 * Flags: `--verbose` lists every changed file and every residue line; `--diff` (with `--dry-run`)
 * prints the would-be diff, narrowed by `--only <path-prefix>` (repeatable); `--allow-dirty` applies
 * on a dirty tree; `--root <dir>` points at another checkout (default: this script's repo).
 *
 * Exit codes: 0 clean, 1 residue (an occurrence outside the allowlist that no rule maps, or in
 * `--check` mode any occurrence at all, including one left in a generated file that still needs
 * regenerating), 2 usage or environment error.
 *
 * Skipped on purpose: `pnpm-lock.yaml` and `packages/sdk/src/generated/` (regenerate them),
 * `node_modules`, `.next`, `dist`, `.turbo`, `.claude/worktrees`, binary files, and this script and
 * its design doc (`docs/rebrand-raayti.md`), which have to name the old brand.
 *
 * Mapping, exclusions and the follow-up procedure: `docs/rebrand-raayti.md`.
 */

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));

/** Zero-width non-joiner, used in Persian compounds (رایتی‌ها). */
const ZWNJ = "\u200c";
/** First-strong isolate + pop-directional isolate: plain-text `<bdi>` for a Latin host in fa copy. */
const FSI = "\u2068";
const PDI = "\u2069";

const FA_NEW = "رایتی";
/** The correct old spelling plus the two misspellings found in the repo. */
const FA_OLD = "(?:کالیبرا|کلیبرا|کلیربا)";
/** Persian has no `\b`; a word ends where the next character is not an Arabic-script letter. */
const FA_END = "(?![\\u0600-\\u06FF])";

/** Paths (repo-relative, `/`-separated) never read or written. */
const SKIP_PATH = [
    /(^|\/)node_modules\//,
    /(^|\/)\.next\//,
    /(^|\/)dist\//,
    /(^|\/)\.turbo\//,
    /^\.claude\/worktrees\//,
    /^\.git\//,
];

/** Generated files: not rewritten, regenerated instead. Residue in them is reported as a reminder. */
const GENERATED = [
    { re: /^pnpm-lock\.yaml$/, regenerate: "pnpm install" },
    {
        re: /^packages\/sdk\/src\/generated\//,
        regenerate: "pnpm --filter @raayti/sdk codegen (after the OpenAPI YAML is renamed)",
    },
];

/** This codemod and its design doc must keep naming the old brand. */
const SELF = new Set(["scripts/rebrand-raayti.mjs", "docs/rebrand-raayti.md"]);

const BINARY_EXT =
    /\.(png|jpe?g|gif|webp|avif|ico|icns|bmp|tiff?|pdf|zip|gz|tgz|br|zst|woff2?|ttf|otf|eot|mp[34]|webm|mov|wasm|xlsx|docx|pptx|sqlite|db)$/i;

/**
 * Spans that keep the old spelling. Masked before any rule runs and restored afterwards.
 * Order matters: the pragma lines are taken first so a whole protected line is one span.
 *
 * @type {{ id: string, re: RegExp, reason: string }[]}
 */
const PROTECT = [
    {
        id: "pragma:keep-next-line",
        re: /^.*rebrand-raayti:keep-next-line.*\n.*$/gm,
        reason: "a `rebrand-raayti:keep-next-line` pragma protects the line after it",
    },
    {
        id: "pragma:keep",
        re: /^.*rebrand-raayti:keep(?!-next-line).*$/gm,
        reason: "a `rebrand-raayti:keep` pragma protects its own line",
    },
    {
        id: "github-org-and-local-dir",
        re: /calibra-org(?:[/-]calibra(?![A-Za-z0-9_]))?/gi,
        reason: "GitHub org/repo slug and the owner's local directory (git identity routing) await the owner's decision",
    },
    {
        id: "english-calibrate",
        re: /\b(?:re|un|mis|Re|Un)?(?:[Cc]alibrat|CALIBRAT)(?:e|ed|es|ing|ion|ions|or|ors|E|ED|ES|ING|ION|IONS|OR|ORS)\b/g,
        reason: "the English word family calibrate / calibrated / calibration (word-bounded, so `__calibraTenantLookup` is not caught)",
    },
];

/**
 * @typedef {object} Rule
 * @property {string} id
 * @property {string} category
 * @property {RegExp} find global regex
 * @property {string | ((match: string, ...groups: any[]) => string)} replace
 * @property {RegExp} [files] only for repo-relative paths matching this
 */

/**
 * The case shape of a brand token, so `Calibra` maps to `Raayti` and `CALIBRA` to `RAAYTI`.
 *
 * @param {string} word
 * @returns {"lower" | "upper" | "title" | "mixed"}
 */
function shapeOf(word) {
    if (word === word.toLowerCase()) return "lower";
    if (word === word.toUpperCase()) return "upper";
    if (word[0] === word[0].toUpperCase() && word.slice(1) === word.slice(1).toLowerCase()) return "title";
    return "mixed";
}

/**
 * Renders a lowercase replacement in a case shape. Dotted hosts are title-cased per label
 * (`Raayti.Com`), matching how the tests spell mixed-case hosts.
 *
 * @param {string} lower
 * @param {"lower" | "upper" | "title" | "mixed"} shape
 * @returns {string | null} null when the shape has no defined mapping
 */
function inShape(lower, shape) {
    if (shape === "lower") return lower;
    if (shape === "upper") return lower.toUpperCase();
    if (shape === "title") {
        return lower
            .split(".")
            .map((label) => (label ? label[0].toUpperCase() + label.slice(1) : label))
            .join(".");
    }
    return null;
}

/**
 * A host rule whose replacement follows the case shape of the matched `calibra` label. A match
 * written inside a regex literal (`admin\.calibra\.app`) gets its dots escaped the same way.
 *
 * @param {string} newLower
 * @returns {(match: string) => string}
 */
function hostInShape(newLower) {
    return (match) => {
        const brand = /calibra/i.exec(match)?.[0] ?? "calibra";
        const host = inShape(newLower, shapeOf(brand));
        if (host === null) return match;
        return match.includes("\\.") ? host.replaceAll(".", "\\.") : host;
    };
}

/** Explicit mappings for mixed-case spellings the generic rule cannot shape. */
const MIXED_CASE = new Map([["CaLiBrA", "RaAyTi"]]);

/** @type {Rule[]} */
const SPECIFIC_RULES = [
    {
        id: "copy:web-powered-by-fa",
        category: "copy",
        files: /^apps\/web\/messages\/fa\.json$/,
        find: new RegExp(`قدرت${ZWNJ}گرفته از ${FA_OLD}${FA_END}`, "gu"),
        replace: `ساخته${ZWNJ}شده با ${FA_NEW}`,
    },
    {
        id: "copy:admin-variations-ready-en",
        category: "copy",
        files: /^apps\/admin\/messages\/en\.json$/,
        find: /Calibra can generate \{count\} variation\(s\) from the current attributes\./g,
        replace: "{count} variation(s) can be generated from the current attributes.",
    },
    {
        id: "copy:admin-unknown-shop-hint-fa",
        category: "copy",
        files: /^apps\/admin\/messages\/fa\.json$/,
        find: /برای نمونه yourshop\.admin\.calibra\.app\./gu,
        replace: `برای نمونه ${FSI}yourshop.admin.raayti.ir${PDI}.`,
    },
    {
        /** The inbox page is `lang="fa"`; its title names the brand in Persian. Also fixes a Latin `Raayti` left by an earlier run. */
        id: "copy:mock-sms-inbox-title-fa",
        category: "copy",
        files: /^apps\/api\/app\/services\/mock_sms\/inbox_page\.ts$/,
        find: /صندوق پیامک آزمایشی — (?:Calibra|Raayti)(?![A-Za-z])/gu,
        replace: `صندوق پیامک آزمایشی — ${FA_NEW}`,
    },
    {
        id: "copy:agents-intro",
        category: "docs",
        files: /^AGENTS\.md$/,
        find: /^This is \*\*Calibra's commerce baseline\*\*.*$/gm,
        replace:
            "This is **Raayti**, a multi-tenant commerce platform: the console and API on raayti.ir, each shop's storefront on `<slug>.raayti.com` or its own domain.",
    },
    {
        id: "copy:readme-title",
        category: "docs",
        files: /^README\.md$/,
        find: /^# Calibra Commerce$/gm,
        replace: "# Raayti",
    },
    {
        id: "copy:readme-intro",
        category: "docs",
        files: /^README\.md$/,
        find: /^The agency's headless commerce baseline\. Each client engagement starts from this repo: clone, rebrand, customise\. /gm,
        replace:
            "Raayti is a multi-tenant commerce platform: the console and API on raayti.ir, each shop's storefront on `<slug>.raayti.com` or its own domain. ",
    },
    {
        id: "copy:readme-drop-per-client-section",
        category: "docs",
        files: /^README\.md$/,
        find: /^## Customising per client\n\nCalibra forks this repo per engagement\.[\s\S]*?\n(?=## )/gm,
        replace: "",
    },
    {
        id: "domain:compose-shop-suffix",
        category: "domain-split",
        files: /^deploy\/compose\.yaml$/,
        find: /shops\.\$\{CALIBRA_DOMAIN:\?CALIBRA_DOMAIN is required\}/g,
        replace: "${RAAYTI_SHOP_DOMAIN:?RAAYTI_SHOP_DOMAIN is required}",
    },
    {
        id: "domain:compose-admin-suffix-required",
        category: "domain-split",
        files: /^deploy\/compose\.yaml$/,
        find: /ADMIN_DOMAIN_SUFFIX: admin\.\$\{CALIBRA_DOMAIN\}/g,
        replace: "ADMIN_DOMAIN_SUFFIX: admin.${RAAYTI_DOMAIN:?RAAYTI_DOMAIN is required}",
    },
    {
        id: "domain:compose-caddy-env",
        category: "domain-split",
        files: /^deploy\/compose\.yaml$/,
        find: /^([ \t]*)CALIBRA_DOMAIN: \$\{CALIBRA_DOMAIN\}$/gm,
        replace: "$1RAAYTI_DOMAIN: ${RAAYTI_DOMAIN}\n$1RAAYTI_SHOP_DOMAIN: ${RAAYTI_SHOP_DOMAIN}",
    },
    {
        id: "domain:shops-label-compose-var",
        category: "domain-split",
        find: /\.shops\.\$\{CALIBRA_DOMAIN\}/g,
        replace: ".${RAAYTI_SHOP_DOMAIN}",
    },
    {
        id: "domain:shops-label-caddy-var",
        category: "domain-split",
        find: /\.shops\.\{\$CALIBRA_DOMAIN\}/g,
        replace: ".{$RAAYTI_SHOP_DOMAIN}",
    },
    {
        id: "domain:caddy-shop-apex",
        category: "domain-split",
        files: /^deploy\/caddy\/Caddyfile$/,
        find: /^\{\$CALIBRA_DOMAIN\}, www\.\{\$CALIBRA_DOMAIN\} \{\n([\s\S]*?)\n\}\n/gm,
        replace: [
            "{$RAAYTI_DOMAIN}, www.{$RAAYTI_DOMAIN} {",
            "$1",
            "}",
            "",
            "# The shop domain's apex and www are not shops — send them to the platform apex.",
            "{$RAAYTI_SHOP_DOMAIN}, www.{$RAAYTI_SHOP_DOMAIN} {",
            "\timport tls-{$CADDY_TLS_MODE:dns}",
            "\timport baseline",
            "\tredir https://{$RAAYTI_DOMAIN}{uri} 302",
            "}",
            "",
        ].join("\n"),
    },
    {
        id: "domain:images-vars",
        category: "domain-split",
        files: /^\.github\/workflows\/images\.yml$/,
        find: /^([ \t]*)DOMAIN: \$\{\{ vars\.CALIBRA_DOMAIN \}\}$/gm,
        replace: "$1DOMAIN: ${{ vars.RAAYTI_DOMAIN }}\n$1SHOP_DOMAIN: ${{ vars.RAAYTI_SHOP_DOMAIN }}",
    },
    {
        id: "domain:images-vars-doc",
        category: "domain-split",
        files: /^\.github\/workflows\/images\.yml$/,
        find: /^#   vars\.CALIBRA_DOMAIN .*$/gm,
        replace: [
            "#   vars.RAAYTI_DOMAIN          platform apex baked into the Next images (api./console./admin.), e.g. raayti.ir",
            "#   vars.RAAYTI_SHOP_DOMAIN     shop apex baked into the web image (<slug>.<it>), e.g. raayti.com",
        ].join("\n"),
    },
    {
        /**
         * Every Next image needs the platform apex; only the web image bakes the shop apex, so only
         * web waits for `RAAYTI_SHOP_DOMAIN`. Also matches the first draft of this rule's output
         * (one gate requiring both variables for admin and platform too) so a tree renamed by that
         * draft converges on the same text.
         */
        id: "domain:images-gate",
        category: "domain-split",
        files: /^\.github\/workflows\/images\.yml$/,
        find: /^([ \t]*)elif (\[ "\$\{\{ matrix\.image \}\}" != "api" \] && \[ "\$\{\{ matrix\.image \}\}" != "caddy" \] && )(?:\[ -z "\$DOMAIN" \]|\{ \[ -z "\$DOMAIN" \] \|\| \[ -z "\$SHOP_DOMAIN" \]; \}); then\n([ \t]*)echo "::notice::\$\{\{ matrix\.image \}\} skipped: vars\.(?:CALIBRA_DOMAIN|RAAYTI_DOMAIN or vars\.RAAYTI_SHOP_DOMAIN) is not set \(NEXT_PUBLIC_\* would be baked empty\)"\n[ \t]*echo "skip=true" >> "\$GITHUB_OUTPUT"$/gm,
        replace: (_m, outer, condition, inner) =>
            [
                `${outer}elif ${condition}[ -z "$DOMAIN" ]; then`,
                `${inner}echo "::notice::\${{ matrix.image }} skipped: vars.RAAYTI_DOMAIN is not set (NEXT_PUBLIC_* would be baked empty)"`,
                `${inner}echo "skip=true" >> "$GITHUB_OUTPUT"`,
                `${outer}elif [ "\${{ matrix.image }}" = "web" ] && [ -z "$SHOP_DOMAIN" ]; then`,
                `${inner}echo "::notice::web skipped: vars.RAAYTI_SHOP_DOMAIN is not set (NEXT_PUBLIC_SHOPS_ROOT would be baked empty)"`,
                `${inner}echo "skip=true" >> "$GITHUB_OUTPUT"`,
            ].join("\n"),
    },
    {
        id: "domain:images-shops-root",
        category: "domain-split",
        files: /^\.github\/workflows\/images\.yml$/,
        find: /NEXT_PUBLIC_SHOPS_ROOT=shops\.\$DOMAIN/g,
        replace: "NEXT_PUBLIC_SHOPS_ROOT=$$SHOP_DOMAIN",
    },
    {
        id: "domain:images-site-url",
        category: "domain-split",
        files: /^\.github\/workflows\/images\.yml$/,
        find: /NEXT_PUBLIC_SITE_URL=https:\/\/shops\.\$DOMAIN/g,
        replace: "NEXT_PUBLIC_SITE_URL=https://$$SHOP_DOMAIN",
    },
    {
        id: "domain:deploy-warm-reads-shop-domain",
        category: "domain-split",
        files: /^deploy\/deploy\.sh$/,
        find: /(warm\(\) \{\n\s*local domain user db slugs\n\s*domain="\$\(grep '\^)CALIBRA_DOMAIN=/g,
        replace: "$1RAAYTI_SHOP_DOMAIN=",
    },
    {
        id: "domain:deploy-warm-host",
        category: "domain-split",
        files: /^deploy\/deploy\.sh$/,
        find: /`\$\{slug\}\.shops\.\$\{domain\}`/g,
        replace: "`${slug}.${domain}`",
    },
    {
        id: "domain:env-example-domains",
        category: "domain-split",
        files: /^deploy\/\.env\.production\.example$/,
        find: /^# REQUIRED\. Apex domain\. Hosts become .*\n# The admin\/web images must be BUILT .*\nCALIBRA_DOMAIN=$/gm,
        replace: [
            "# REQUIRED. Platform apex, e.g. raayti.ir. Hosts become api.<d>, console.<d>, <slug>.admin.<d>.",
            "RAAYTI_DOMAIN=",
            "# REQUIRED. Shop apex, e.g. raayti.com. Storefronts become <slug>.<d>.",
            "RAAYTI_SHOP_DOMAIN=",
            "# The admin/web images must be BUILT with the same two domains (CI vars, see .github/workflows/images.yml).",
        ].join("\n"),
    },
    {
        id: "domain:env-example-cors-note",
        category: "domain-split",
        files: /^deploy\/\.env\.production\.example$/,
        find: /beyond console \/ \*\.admin \/ \*\.shops of CALIBRA_DOMAIN\./g,
        replace: "beyond console / *.admin of RAAYTI_DOMAIN and *.RAAYTI_SHOP_DOMAIN.",
    },
    {
        id: "domain:runbook-domains",
        category: "domain-split",
        files: /^deploy\/RUNBOOK\.md$/,
        find: /^- `CALIBRA_DOMAIN` derives all hostnames[\s\S]*?resolve to "unknown shop"\.$/gm,
        replace: [
            "- `RAAYTI_DOMAIN` (the platform apex, raayti.ir) derives the api, console and `*.admin` hosts, the",
            "  API's `ADMIN_DOMAIN_SUFFIX` and the console/admin `ALLOWED_ORIGINS`. `RAAYTI_SHOP_DOMAIN` (the",
            "  shop apex, raayti.com) derives the `<slug>.raayti.com` storefront hosts, `SHOP_DOMAIN_SUFFIX` and",
            "  the storefront origins. The admin/web images must be **built** for the same domains: CI variables",
            "  `RAAYTI_DOMAIN` and `RAAYTI_SHOP_DOMAIN` feed `NEXT_PUBLIC_API_BASE_URL`, `NEXT_PUBLIC_ADMIN_ROOT`,",
            "  `NEXT_PUBLIC_SHOPS_ROOT` and `NEXT_PUBLIC_CONSOLE_URL`. If they disagree, tenant hosts",
            '  resolve to "unknown shop". Both apexes need wildcard DNS (`*.admin.raayti.ir`, `*.raayti.com`)',
            "  at a provider the Caddy DNS module supports.",
        ].join("\n"),
    },
    {
        id: "domain:caddy-header-hosts",
        category: "domain-split",
        files: /^deploy\/caddy\/Caddyfile$/,
        find: /^#   api\.\{\$CALIBRA_DOMAIN\}[\s\S]*?\(per-shop storefront\)$/gm,
        replace: [
            ["api.{$RAAYTI_DOMAIN}", "api:3333       (AdonisJS; /metrics, /health/ready, /internal/* refused)"],
            ["console.{$RAAYTI_DOMAIN}", "platform:3002  (control plane)"],
            ["*.admin.{$RAAYTI_DOMAIN}", "admin:3001     (per-shop admin panel)"],
            ["*.{$RAAYTI_SHOP_DOMAIN}", "web:3000       (per-shop storefront)"],
        ]
            .map(([host, target]) => `#   ${host.padEnd(33)}→ ${target}`)
            .join("\n"),
    },
    {
        id: "domain:caddy-files-mode-sans",
        category: "domain-split",
        files: /^deploy\/caddy\/Caddyfile$/,
        find: /apex, \*\.domain, \*\.admin\.domain, \*\.shops\.domain\)\./g,
        replace: "apex, *.domain, *.admin.domain, shop apex, *.shop-domain).",
    },
    {
        id: "domain:web-dockerfile-example",
        category: "domain-split",
        files: /^apps\/web\/Dockerfile$/,
        find: /NEXT_PUBLIC_SHOPS_ROOT=shops\.example\.ir/g,
        replace: "NEXT_PUBLIC_SHOPS_ROOT=example.com",
    },
    {
        id: "domain:runbook-architecture-note",
        category: "domain-split",
        files: /^deploy\/RUNBOOK\.md$/,
        find: /^(\| any other host \| `web` \| Custom shop domains, on-demand TLS \|\n)(?!\n`<domain>` is the platform apex)/gm,
        replace:
            "$1\n`<domain>` is the platform apex (`RAAYTI_DOMAIN`, raayti.ir); `<shop-domain>` is the shop apex\n(`RAAYTI_SHOP_DOMAIN`, raayti.com).\n",
    },
    {
        id: "domain:runbook-dns-records",
        category: "domain-split",
        files: /^deploy\/RUNBOOK\.md$/,
        find: /^\*\.shops\.<domain>     A  <vps-ip>$/gm,
        replace: [
            "<shop-domain>        A  <vps-ip>",
            "www.<shop-domain>    A  <vps-ip>",
            "*.<shop-domain>      A  <vps-ip>",
        ].join("\n"),
    },
    {
        id: "domain:runbook-wildcards",
        category: "domain-split",
        files: /^deploy\/RUNBOOK\.md$/,
        find: /The wildcards \(`\*\.admin`, `\*\.shops`\)/g,
        replace: "The wildcards (`*.admin.<domain>`, `*.<shop-domain>`)",
    },
    {
        id: "domain:runbook-cert-sans",
        category: "domain-split",
        files: /^deploy\/RUNBOOK\.md$/,
        find: /`\*\.admin\.<domain>` and `\*\.shops\.<domain>`/g,
        replace: "`*.admin.<domain>`, `<shop-domain>` and `*.<shop-domain>`",
    },
    {
        id: "domain:runbook-shop-hosts",
        category: "domain-split",
        files: /^deploy\/RUNBOOK\.md$/,
        find: /(<slug>|_acme-challenge)\.shops\.<domain>/g,
        replace: "$1.<shop-domain>",
    },
    {
        id: "domain:suffixes-doc-apexes",
        category: "domain-split",
        files: /^apps\/api\/app\/services\/platform\/domain_suffixes\.ts$/,
        find: /deployment-specific \(a client fork runs on its own apex domain\), so/g,
        replace: "deployment-specific (each deployment sets its own apexes), so",
    },
    {
        id: "domain:suffixes-doc-deploy",
        category: "domain-split",
        files: /^apps\/api\/app\/services\/platform\/domain_suffixes\.ts$/,
        find: /^( \* `NEXT_PUBLIC_ADMIN_ROOT` must carry the same values — `deploy\/` derives )all four from one domain\.$/gm,
        replace: "$1them from\n * `RAAYTI_DOMAIN` (admin) and `RAAYTI_SHOP_DOMAIN` (shops).",
    },
    {
        id: "domain:suffixes-doc-shop-example",
        category: "domain-split",
        files: /^apps\/api\/app\/services\/platform\/domain_suffixes\.ts$/,
        find: /\/\*\* The storefront subdomain suffix, e\.g\. `shops\.example\.ir`\. \*\//g,
        replace: "/** The storefront subdomain suffix, e.g. `example.com`. */",
    },
    {
        id: "domain:reserved-slug-errors",
        category: "domain-split",
        files: /^apps\/api\/app\/services\/tenant_provisioning_service\.ts$/,
        find: /(\n([ \t]*)"status",\n)(?![ \t]*"errors",)/g,
        replace: '$1$2"errors",\n',
    },
    {
        id: "domain:reference-hosts-prose",
        category: "domain-split",
        find: /reference (`?)calibra\.app\1 hosts/g,
        replace: "reference $1raayti.com$1 / $1raayti.ir$1 hosts",
    },
    {
        id: "domain:shops-host",
        category: "domain-split",
        find: /shops\\?\.calibra\\?\.app(?![A-Za-z0-9-])/gi,
        replace: hostInShape("raayti.com"),
    },
    {
        id: "domain:platform-hosts",
        category: "domain-split",
        find: /(admin|api|cdn|console)(\\?\.)(calibra\\?\.app)(?![A-Za-z0-9-])/gi,
        replace: (_m, label, dot, rest) => `${label}${dot}${hostInShape("raayti.ir")(rest)}`,
    },
    {
        id: "domain:bare-app-is-shop",
        category: "domain-split",
        find: /calibra\\?\.app(?![A-Za-z0-9-])/gi,
        replace: hostInShape("raayti.com"),
    },
    {
        id: "domain:openapi-support-url",
        category: "domain-split",
        find: /https:\/\/calibra\.dev\/support/g,
        replace: "https://raayti.ir/support",
    },
    {
        id: "domain:openapi-support-email",
        category: "domain-split",
        find: /support@calibra\.dev/g,
        replace: "support@raayti.ir",
    },
    {
        id: "domain:openapi-server",
        category: "domain-split",
        find: /https:\/\/api\.calibra\.dev/g,
        replace: "https://api.raayti.ir",
    },
    {
        id: "spin:legacy-env-marker",
        category: "spin",
        files: /^packages\/spin\/src\/commands\/local\.ts$/,
        find: /\/\*\* Legacy header marker, still honored so a stack provisioned by the old spin isn't clobbered\. \*\/\nconst LEGACY_ENV_MARKER = "Generated by scripts\/spin\.mjs";/g,
        replace: [
            "/** Legacy header markers, still honored so a stack provisioned by an older spin isn't clobbered. */",
            "const LEGACY_ENV_MARKERS = [",
            '    "Generated by scripts/spin.mjs",',
            "    /** rebrand-raayti:keep-next-line — env files written before the Raayti rename carry the old package name. */",
            '    "Generated by @calibra/spin",',
            "];",
        ].join("\n"),
    },
    {
        /**
         * The legacy shared dev-ui containers only ever existed under the old name; naming them
         * `raayti-dev-ui` would describe containers that never existed, so the comment drops the brand.
         * Also fixes the text an earlier run produced.
         */
        id: "spin:legacy-dev-ui-comment",
        category: "spin",
        files: /^packages\/spin\/src\/core\/ports\.ts$/,
        find: /legacy shared `(?:calibra|raayti)-dev-ui` containers/g,
        replace: "legacy shared dev-ui containers",
    },
    {
        id: "spin:legacy-env-marker-check",
        category: "spin",
        files: /^packages\/spin\/src\/commands\/local\.ts$/,
        find: /!head\.includes\(LEGACY_ENV_MARKER\)/g,
        replace: "!LEGACY_ENV_MARKERS.some((marker) => head.includes(marker))",
    },
    {
        id: "persian:indefinite",
        category: "persian",
        find: new RegExp(`${FA_OLD}یی${FA_END}`, "gu"),
        replace: `${FA_NEW}${ZWNJ}ای`,
    },
    {
        id: "persian:plural",
        category: "persian",
        find: new RegExp(`${FA_OLD}${ZWNJ}?ها${FA_END}`, "gu"),
        replace: `${FA_NEW}${ZWNJ}ها`,
    },
    {
        id: "persian:ezafe",
        category: "persian",
        find: new RegExp(`${FA_OLD}ی${FA_END}`, "gu"),
        replace: FA_NEW,
    },
    {
        id: "persian:bare",
        category: "persian",
        find: new RegExp(`${FA_OLD}${FA_END}`, "gu"),
        replace: FA_NEW,
    },
    {
        id: "fixture:latin-fa-slug",
        category: "fixture",
        find: /\bkalibra\b/g,
        replace: "raayti-fa",
    },
    {
        id: "fixture:mixed-case",
        category: "fixture",
        find: new RegExp([...MIXED_CASE.keys()].join("|"), "g"),
        replace: (m) => MIXED_CASE.get(m) ?? m,
    },
];

/** @type {Rule} */
const GENERIC_RULE = {
    id: "generic:calibra",
    category: "generic",
    find: /calibra/gi,
    replace: (m) => inShape("raayti", shapeOf(m)) ?? m,
};

/**
 * Anything still matching after masking is residue. `raayti.app` (also regex-escaped) is listed
 * too: no such domain exists, so it only appears where a `.app` host slipped past the domain split.
 */
const RESIDUE = new RegExp(`calibra|${FA_OLD}|\\bkalibra\\b|raayti\\\\?\\.app(?![A-Za-z0-9-])`, "giu");

const MASK_OPEN = "\uE000";
const MASK_CLOSE = "\uE001";

/** Distinct protected spans seen while applying, listed with `--verbose` for review. */
const keptSamples = new Set();

/**
 * @param {string} text
 * @param {Map<string, number>} [kept] counts protected spans by id
 * @returns {{ text: string, spans: string[] }}
 */
function mask(text, kept) {
    /** @type {string[]} */
    const spans = [];
    let out = text;
    for (const p of PROTECT) {
        out = out.replace(p.re, (m) => {
            if (!/calibra/i.test(m)) return m;
            spans.push(m);
            if (kept) {
                kept.set(p.id, (kept.get(p.id) ?? 0) + 1);
                keptSamples.add(
                    `${p.id}: ${m
                        .trim()
                        .replace(/\s*\n\s*/g, " ⏎ ")
                        .slice(0, 160)}`,
                );
            }
            return `${MASK_OPEN}${spans.length - 1}${MASK_CLOSE}`;
        });
    }
    return { text: out, spans };
}

/**
 * @param {string} text
 * @param {string[]} spans
 */
function unmask(text, spans) {
    return text.replace(new RegExp(`${MASK_OPEN}(\\d+)${MASK_CLOSE}`, "g"), (_m, i) => spans[Number(i)]);
}

/**
 * Expands a `String.prototype.replace` template (`$$`, `$&`, `$1`…`$99`) against one match's
 * callback arguments. Expanding here, instead of re-running the regex on the bare match, keeps
 * lookaheads that read past the match working.
 *
 * @param {string} template
 * @param {any[]} args the replace-callback arguments: match, groups…, offset, input
 */
function expand(template, args) {
    const groups = args.slice(
        1,
        args.findIndex((a, i) => i > 0 && typeof a === "number"),
    );
    return template.replace(/\$(\$|&|\d{1,2})/g, (token, key) => {
        if (key === "$") return "$";
        if (key === "&") return String(args[0]);
        const value = groups[Number(key) - 1];
        return value === undefined ? token : String(value);
    });
}

/**
 * @param {string} text masked text
 * @param {Rule[]} rules
 * @param {string} path
 * @param {Map<string, number>} [hits]
 */
function applyRules(text, rules, path, hits) {
    let out = text;
    for (const rule of rules) {
        if (rule.files && !rule.files.test(path)) continue;
        rule.find.lastIndex = 0;
        out = out.replace(rule.find, (...args) => {
            const match = /** @type {string} */ (args[0]);
            const next = typeof rule.replace === "function" ? rule.replace(...args) : expand(rule.replace, args);
            if (next !== match && hits) hits.set(rule.id, (hits.get(rule.id) ?? 0) + 1);
            return next;
        });
    }
    return out;
}

/**
 * The full transform of one text. Specific rules see the protected spans masked; the text is then
 * re-masked so protections the specific rules just inserted (a keep pragma) hold for the generic rule.
 *
 * @param {string} text
 * @param {string} path
 * @param {{ hits?: Map<string, number>, kept?: Map<string, number>, pathMode?: boolean }} [stats]
 */
function transform(text, path, stats = {}) {
    const first = mask(text);
    const afterSpecific = unmask(applyRules(first.text, stats.pathMode ? [] : SPECIFIC_RULES, path, stats.hits), first.spans);
    const second = mask(afterSpecific, stats.kept);
    const out = unmask(applyRules(second.text, [GENERIC_RULE], path, stats.hits), second.spans);
    if (stats.pathMode || out === text || !PACKAGE_JSON.test(path)) return out;
    return sortDependencyMaps(out);
}

/** Workspace manifests whose dependency maps sherif requires in alphabetical order. */
const PACKAGE_JSON = /(^|\/)package\.json$/;
const DEPENDENCY_MAPS = ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"];

/**
 * Re-sorts a manifest's dependency maps after the rename: `@calibra/*` sat between `@base-ui/*` and
 * `@dnd-kit/*`, `@raayti/*` belongs after `@playwright/*`, and sherif's `unordered-dependencies` rule
 * rejects the old order. Only canonical 4-space JSON (every manifest in the repo) is rewritten, so the output
 * keeps the file's formatting byte for byte apart from the moved lines.
 *
 * @param {string} text
 */
function sortDependencyMaps(text) {
    let manifest;
    try {
        manifest = JSON.parse(text);
    } catch {
        return text;
    }
    if (`${JSON.stringify(manifest, null, 4)}\n` !== text) return text;
    for (const key of DEPENDENCY_MAPS) {
        const deps = manifest[key];
        if (!deps || typeof deps !== "object") continue;
        manifest[key] = Object.fromEntries(Object.entries(deps).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
    }
    return `${JSON.stringify(manifest, null, 4)}\n`;
}

/**
 * Residue lines in a text: occurrences outside the protected spans.
 *
 * @param {string} text
 * @returns {{ line: number, col: number, match: string, excerpt: string }[]}
 */
function findResidue(text) {
    const { text: masked, spans } = mask(text);
    /** @type {{ line: number, col: number, match: string, excerpt: string }[]} */
    const found = [];
    masked.split("\n").forEach((line, i) => {
        for (const m of line.matchAll(RESIDUE)) {
            found.push({
                line: i + 1,
                col: (m.index ?? 0) + 1,
                match: m[0],
                excerpt: unmask(line, spans).trim().slice(0, 160),
            });
        }
    });
    return found;
}

/**
 * @param {string} path
 * @returns {string} the renamed path (segments only; protections apply)
 */
function transformPath(path) {
    return transform(path, path, { pathMode: true });
}

/**
 * @param {string} root
 * @param {string[]} args
 */
function git(root, args) {
    return execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
}

/**
 * @param {string} abs
 * @returns {string | null} the UTF-8 text, or null when the file is binary or not valid UTF-8
 */
function readText(abs) {
    const buf = readFileSync(abs);
    if (buf.includes(0)) return null;
    const text = buf.toString("utf8");
    if (!Buffer.from(text, "utf8").equals(buf)) return null;
    return text;
}

/**
 * @param {string} dir
 * @param {string} root
 */
function removeEmptyDirs(dir, root) {
    let current = dir;
    while (current.startsWith(root) && current !== root && existsSync(current) && readdirSync(current).length === 0) {
        rmdirSync(current);
        current = dirname(current);
    }
}

function parseArgs(argv) {
    const opts = {
        mode: "apply",
        verbose: false,
        diff: false,
        /** @type {string[]} */ only: [],
        allowDirty: false,
        root: resolve(SCRIPT_DIR, ".."),
    };
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        if (a === "--dry-run") opts.mode = "dry-run";
        else if (a === "--check") opts.mode = "check";
        else if (a === "--verbose" || a === "-v") opts.verbose = true;
        else if (a === "--allow-dirty") opts.allowDirty = true;
        else if (a === "--diff") opts.diff = true;
        else if (a === "--only") opts.only.push(argv[++i] ?? "");
        else if (a === "--root") opts.root = resolve(argv[++i] ?? ".");
        else if (a === "--help" || a === "-h") {
            process.stdout.write(
                [
                    "Usage: node scripts/rebrand-raayti.mjs [--dry-run | --check] [--verbose] [--allow-dirty] [--root <dir>]",
                    "",
                    "  (no flag)     apply every rename to the working tree (content + git mv), then report residue",
                    "  --dry-run     compute everything, write nothing, and prove a second run would be a no-op",
                    "  --check       report every remaining occurrence outside the allowlist (generated files too); exit 1 when any",
                    "  --verbose     list every changed file and every residue line",
                    "  --diff        with --dry-run: print the would-be diff of every changed file",
                    "  --only <pfx>  limit the run to paths starting with <pfx> (repeatable)",
                    "  --allow-dirty apply even when the working tree has uncommitted changes",
                    "  --root <dir>  run against another checkout (default: the repo holding this script)",
                    "",
                    "Mapping, exclusions and procedure: docs/rebrand-raayti.md",
                    "",
                ].join("\n"),
            );
            process.exit(0);
        } else {
            process.stderr.write(`Unknown argument: ${a} (see --help)\n`);
            process.exit(2);
        }
    }
    if (opts.diff && opts.mode !== "dry-run") {
        process.stderr.write("--diff only works with --dry-run\n");
        process.exit(2);
    }
    return opts;
}

/**
 * Prints the unified diff between a tracked file and its would-be content.
 *
 * @param {string} root
 * @param {string} diffDir scratch directory for the would-be copy
 * @param {string} path repo-relative
 * @param {string} next
 */
function printDiff(root, diffDir, path, next) {
    const copy = join(diffDir, "next");
    writeFileSync(copy, next);
    try {
        execFileSync("git", ["diff", "--no-index", "--no-color", "--", join(root, path), copy], { encoding: "utf8" });
    } catch (error) {
        const out = /** @type {{ stdout?: string }} */ (error).stdout ?? "";
        process.stdout.write(
            out
                .replace(/^diff --git .*$/m, `diff ${path}`)
                .replace(/^--- .*$/m, `--- a/${path}`)
                .replace(/^\+\+\+ .*$/m, `+++ b/${path}`),
        );
    }
}

/**
 * The workspace a path belongs to (`apps/web`, `packages/sdk`) or its top-level entry.
 *
 * @param {string} path
 */
function areaOf(path) {
    const parts = path.split("/");
    return /^(apps|packages|toolings)$/.test(parts[0]) && parts.length > 2 ? parts.slice(0, 2).join("/") : parts[0];
}

/**
 * @param {Map<string, number>} map
 * @param {string} title
 */
function printCounts(map, title) {
    if (map.size === 0) return;
    process.stdout.write(`\n${title}\n`);
    const width = Math.max(...[...map.keys()].map((k) => k.length));
    for (const [k, v] of [...map.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))) {
        process.stdout.write(`  ${k.padEnd(width)}  ${v}\n`);
    }
}

function main() {
    const opts = parseArgs(process.argv.slice(2));
    const root = opts.root;
    if (!existsSync(join(root, ".git"))) {
        process.stderr.write(`Not a git checkout: ${root}\n`);
        process.exit(2);
    }

    if (opts.mode === "apply" && !opts.allowDirty && git(root, ["status", "--porcelain"]).trim() !== "") {
        process.stderr.write(
            "Working tree is dirty. Commit or stash first so the rename lands as one reviewable diff (or pass --allow-dirty).\n",
        );
        process.exit(2);
    }

    const tracked = git(root, ["ls-files", "-z"])
        .split("\0")
        .filter(Boolean)
        .filter((p) => opts.only.length === 0 || opts.only.some((prefix) => p.startsWith(prefix)));
    const diffDir = opts.diff ? mkdtempSync(join(tmpdir(), "rebrand-raayti-")) : null;

    /** @type {Map<string, number>} */ const hits = new Map();
    /** @type {Map<string, number>} */ const kept = new Map();
    /** @type {Map<string, number>} */ const byArea = new Map();
    /** @type {{ path: string, line: number, col: number, match: string, excerpt: string }[]} */
    const residue = [];
    /** @type {Map<string, number>} */ const generatedResidue = new Map();
    /** @type {string[]} */ const changedFiles = [];
    /** @type {{ from: string, to: string }[]} */ const renames = [];
    /** @type {string[]} */ const notIdempotent = [];
    /** @type {string[]} */ const skipped = [];
    let scanned = 0;

    for (const path of tracked) {
        if (SKIP_PATH.some((re) => re.test(path)) || SELF.has(path)) continue;
        const abs = join(root, path);
        if (!existsSync(abs)) continue;

        const generated = GENERATED.find((g) => g.re.test(path));
        if (generated) {
            const text = BINARY_EXT.test(path) ? null : readText(abs);
            const n = text ? findResidue(text).length : 0;
            if (n > 0) generatedResidue.set(path, n);
            continue;
        }

        const newPath = transformPath(path);
        if (newPath !== path) {
            renames.push({ from: path, to: newPath });
            if (transformPath(newPath) !== newPath) notIdempotent.push(`path ${path}`);
        }
        if (findResidue(newPath).length > 0) {
            residue.push({ path, line: 0, col: 0, match: "(path)", excerpt: newPath });
        }

        if (BINARY_EXT.test(path)) continue;
        const text = readText(abs);
        if (text === null) continue;
        if (text.includes(MASK_OPEN) || text.includes(MASK_CLOSE)) {
            skipped.push(`${path} (contains the codemod's private-use mask characters)`);
            continue;
        }
        scanned++;

        if (opts.mode === "check") {
            for (const r of findResidue(text)) residue.push({ path, ...r });
            continue;
        }

        const fileHits = new Map();
        const next = transform(text, path, { hits: fileHits, kept });
        if (next !== text) {
            changedFiles.push(path);
            let total = 0;
            for (const [id, n] of fileHits) {
                hits.set(id, (hits.get(id) ?? 0) + n);
                total += n;
            }
            const area = areaOf(path);
            byArea.set(area, (byArea.get(area) ?? 0) + total);
            if (transform(next, newPath) !== next) notIdempotent.push(path);
            if (opts.mode === "apply") writeFileSync(abs, next);
            if (diffDir) printDiff(root, diffDir, path, next);
        }
        for (const r of findResidue(next)) residue.push({ path, ...r });
    }

    if (opts.mode === "apply") {
        for (const { from, to } of renames) {
            const target = join(root, to);
            if (existsSync(target)) {
                residue.push({ path: from, line: 0, col: 0, match: "(rename target exists)", excerpt: to });
                continue;
            }
            mkdirSync(dirname(target), { recursive: true });
            git(root, ["mv", "--", from, to]);
            removeEmptyDirs(dirname(join(root, from)), root);
        }
    }

    if (diffDir) rmSync(diffDir, { recursive: true, force: true });

    const label = { apply: "applied", "dry-run": "dry run (nothing written)", check: "check (read only)" }[opts.mode];
    process.stdout.write(`rebrand-raayti — ${label}\n`);
    process.stdout.write(`  root            ${root}\n`);
    process.stdout.write(`  text files      ${scanned} scanned\n`);
    if (opts.mode !== "check") {
        process.stdout.write(`  files changed   ${changedFiles.length}\n`);
        process.stdout.write(`  replacements    ${[...hits.values()].reduce((a, b) => a + b, 0)}\n`);
        process.stdout.write(`  path renames    ${renames.length}\n`);
        process.stdout.write(
            `  idempotent      ${notIdempotent.length === 0 ? "yes (a second run changes nothing)" : `NO — ${notIdempotent.length} file(s) change again`}\n`,
        );
        printCounts(hits, "Replacements by rule:");
        printCounts(byArea, "Replacements by area:");
        printCounts(kept, "Kept on purpose (protected spans):");
        if (opts.verbose && keptSamples.size > 0) {
            process.stdout.write("\nProtected spans:\n");
            for (const sample of [...keptSamples].sort()) process.stdout.write(`  ${sample}\n`);
        }
        if (renames.length > 0) {
            process.stdout.write("\nPath renames:\n");
            for (const r of renames) process.stdout.write(`  ${r.from} -> ${r.to}\n`);
        }
        if (opts.verbose && changedFiles.length > 0) {
            process.stdout.write("\nChanged files:\n");
            for (const f of changedFiles) process.stdout.write(`  ${f}\n`);
        }
        if (notIdempotent.length > 0) {
            process.stdout.write("\nNot idempotent:\n");
            for (const f of notIdempotent) process.stdout.write(`  ${f}\n`);
        }
    }

    if (skipped.length > 0) {
        process.stdout.write("\nSkipped:\n");
        for (const s of skipped) process.stdout.write(`  ${s}\n`);
    }

    if (generatedResidue.size > 0) {
        process.stdout.write("\nGenerated files still carrying the old name (regenerate, do not edit):\n");
        for (const [p, n] of generatedResidue) {
            const how = GENERATED.find((g) => g.re.test(p))?.regenerate ?? "";
            process.stdout.write(`  ${p}  ${n}  → ${how}\n`);
        }
    }

    const residueTitle =
        opts.mode === "check" ? "Residue (old brand outside the allowlist)" : "Unmapped residue (no rule covers it)";
    if (residue.length > 0) {
        const files = new Set(residue.map((r) => r.path));
        process.stdout.write(`\n${residueTitle}: ${residue.length} occurrence(s) in ${files.size} file(s)\n`);
        const shown = opts.verbose ? residue : residue.slice(0, 40);
        for (const r of shown) process.stdout.write(`  ${r.path}:${r.line}:${r.col}  ${r.match}  │ ${r.excerpt}\n`);
        if (shown.length < residue.length) process.stdout.write(`  … ${residue.length - shown.length} more (--verbose)\n`);
    } else {
        process.stdout.write(`\n${residueTitle}: none\n`);
    }

    if (opts.mode === "apply") {
        process.stdout.write(
            [
                "",
                "Next: pnpm install && pnpm --filter @raayti/sdk codegen && pnpm format:fix,",
                "then the hand edits and local-dev steps in docs/rebrand-raayti.md.",
                "",
            ].join("\n"),
        );
    }

    /** `--check` also fails on a generated file that still carries the old name: it needs regenerating. */
    const staleGenerated = opts.mode === "check" && generatedResidue.size > 0;
    process.exit(residue.length > 0 || notIdempotent.length > 0 || staleGenerated ? 1 : 0);
}

main();
