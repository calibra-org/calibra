#!/usr/bin/env node
/**
 * The marketing landing's document budget (PLAN §1.5, §4 P1.10; doc 09 §2.2): reads the prerendered
 * `/` HTML of a finished `apps/marketing` build and reports its compressed size, its element count,
 * and the element count under a selector (the hero mock, one chapter shot). Measured on the built
 * output, not a Vitest render: async server components that call `getTranslations` do not render
 * in Vitest, and this is the same document a visitor downloads.
 *
 *   node scripts/perf/marketing-html.mjs [--route fa] [--file <html>] [--selector "[data-admin-mock]"]
 *                                        [--max-gzip-kb 60] [--max-elements 1500] [--max-selector-elements 500] [--json]
 *
 * `--route` names the prerendered file under `apps/marketing/.next/server/app/` (`fa` is `/`: the
 * proxy rewrites `/` to the default locale). `--selector` takes a comma list of simple selectors
 * (`tag`, `#id`, `.class`, `[attr]`, `[attr="value"]`, compounds of those; no combinators); the count
 * is every element inside a match, the match included, each counted once. A `--max-*` flag turns the
 * report into a check: exit 1 when a number is over it. Exit 2 when the build output is missing.
 * Node built-ins only.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { gzipSync, zstdCompressSync } from "node:zlib";

const ROOT = path.resolve(import.meta.dirname, "../..");
const argv = process.argv.slice(2);
const option = (name) => {
    const i = argv.findIndex((a) => a === `--${name}` || a.startsWith(`--${name}=`));
    if (i === -1) return undefined;
    return argv[i].includes("=") ? argv[i].slice(argv[i].indexOf("=") + 1) : argv[i + 1];
};
const numberOption = (name) => (option(name) === undefined ? undefined : Number(option(name)));

const route = option("route") ?? "fa";
const file = path.resolve(option("file") ?? path.join(ROOT, "apps/marketing/.next/server/app", `${route}.html`));
const selector = option("selector");

/** Elements that never have children or a closing tag. */
const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);
/** Elements whose content is text, not markup: skip to their closing tag. */
const RAW_TEXT = new Set(["script", "style", "textarea", "title"]);

/**
 * A minimal HTML tree: `{ tag, attrs, children, parent }` per element. Enough for well-formed
 * framework output (React's server renderer); not a general-purpose parser.
 */
export function parseHtml(html) {
    const root = { tag: "#root", attrs: {}, children: [], parent: null };
    let current = root;
    let i = 0;
    while (i < html.length) {
        const lt = html.indexOf("<", i);
        if (lt === -1) break;
        if (html.startsWith("<!--", lt)) {
            const end = html.indexOf("-->", lt + 4);
            i = end === -1 ? html.length : end + 3;
            continue;
        }
        if (html[lt + 1] === "!" || html[lt + 1] === "?") {
            i = html.indexOf(">", lt) + 1 || html.length;
            continue;
        }
        if (html[lt + 1] === "/") {
            const end = html.indexOf(">", lt);
            const tag = html
                .slice(lt + 2, end)
                .trim()
                .toLowerCase();
            let node = current;
            while (node !== root && node.tag !== tag) node = node.parent;
            if (node !== root) current = node.parent;
            i = end + 1;
            continue;
        }
        const tagMatch = /^<([a-zA-Z][\w:-]*)/.exec(html.slice(lt, lt + 64));
        if (!tagMatch) {
            i = lt + 1;
            continue;
        }
        const tag = tagMatch[1].toLowerCase();
        const end = findTagEnd(html, lt + tagMatch[0].length);
        const attrText = html.slice(lt + tagMatch[0].length, end);
        const selfClosing = attrText.trimEnd().endsWith("/");
        const node = { tag, attrs: parseAttrs(attrText), children: [], parent: current };
        current.children.push(node);
        i = end + 1;
        if (RAW_TEXT.has(tag)) {
            const close = html.toLowerCase().indexOf(`</${tag}`, i);
            i = close === -1 ? html.length : html.indexOf(">", close) + 1;
        } else if (!VOID.has(tag) && !selfClosing) {
            current = node;
        }
    }
    return root;
}

/** The `>` that ends a start tag, skipping `>` inside quoted attribute values. */
function findTagEnd(html, from) {
    let quote = null;
    for (let i = from; i < html.length; i += 1) {
        const ch = html[i];
        if (quote) {
            if (ch === quote) quote = null;
        } else if (ch === '"' || ch === "'") quote = ch;
        else if (ch === ">") return i;
    }
    return html.length;
}

function parseAttrs(text) {
    const attrs = {};
    for (const m of text.matchAll(/([^\s"'=<>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)) {
        attrs[m[1].toLowerCase()] = m[2] ?? m[3] ?? m[4] ?? "";
    }
    return attrs;
}

/** A compound simple selector (`div.a#b[data-x="y"]`) → a predicate on a node. */
function compileCompound(text) {
    const tests = [];
    const re = /([a-zA-Z][\w-]*)|#([\w-]+)|\.([\w-]+)|\[\s*([\w:-]+)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\]\s]+)))?\s*\]/g;
    let consumed = 0;
    for (const m of text.matchAll(re)) {
        consumed += m[0].length;
        if (m[1]) tests.push((n) => n.tag === m[1].toLowerCase());
        else if (m[2]) tests.push((n) => n.attrs.id === m[2]);
        else if (m[3]) tests.push((n) => (n.attrs.class ?? "").split(/\s+/).includes(m[3]));
        else {
            const value = m[5] ?? m[6] ?? m[7];
            tests.push((n) => m[4].toLowerCase() in n.attrs && (value === undefined || n.attrs[m[4].toLowerCase()] === value));
        }
    }
    if (consumed !== text.replace(/\s+/g, "").length || tests.length === 0) {
        throw new Error(`unsupported selector "${text}": use tag, #id, .class and [attr] compounds without combinators`);
    }
    return (n) => tests.every((t) => t(n));
}

function* walk(node) {
    for (const child of node.children) {
        yield child;
        yield* walk(child);
    }
}

/** Every element of the document, and the elements inside (and including) each selector match. */
export function measureHtml(html, selectorText) {
    const root = parseHtml(html);
    const all = [...walk(root)];
    const result = { elements: all.length };
    if (selectorText) {
        const predicates = selectorText.split(",").map((s) => compileCompound(s.trim()));
        const inside = new Set();
        let matches = 0;
        for (const node of all) {
            if (!predicates.some((p) => p(node))) continue;
            matches += 1;
            inside.add(node);
            for (const child of walk(node)) inside.add(child);
        }
        result.selector = { selector: selectorText, matches, elements: inside.size };
    }
    return result;
}

function main() {
    if (!existsSync(file)) {
        console.error(`${path.relative(ROOT, file)} is missing: run \`pnpm --filter @raayti/marketing build\` first`);
        process.exit(2);
    }
    const buf = readFileSync(file);
    const kb = (n) => Math.round((n / 1024) * 10) / 10;
    const report = {
        file: path.relative(ROOT, file),
        rawKb: kb(buf.length),
        gzipKb: kb(gzipSync(buf, { level: 9 }).length),
        zstdKb: kb(zstdCompressSync(buf).length),
        ...measureHtml(buf.toString("utf8"), selector),
    };

    const failures = [];
    const over = (what, now, limit) => {
        if (limit !== undefined && now > limit) failures.push(`${what}: ${now} > ${limit}`);
    };
    over("HTML gzip KB", report.gzipKb, numberOption("max-gzip-kb"));
    over("elements", report.elements, numberOption("max-elements"));
    if (report.selector) over(`elements under ${selector}`, report.selector.elements, numberOption("max-selector-elements"));

    if (argv.includes("--json")) console.log(JSON.stringify({ ...report, failures }, null, 2));
    else {
        console.log(
            `${report.file}: ${report.rawKb} KB raw, ${report.gzipKb} KB gzip, ${report.zstdKb} KB zstd, ${report.elements} elements`,
        );
        if (report.selector) {
            console.log(`  ${selector}: ${report.selector.matches} match(es), ${report.selector.elements} elements inside`);
        }
        for (const f of failures) console.error(`  over budget: ${f}`);
    }
    process.exit(failures.length === 0 ? 0 : 1);
}

if (import.meta.main) main();
