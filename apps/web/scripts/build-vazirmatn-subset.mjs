#!/usr/bin/env node
/**
 * Builds the storefront's Vazirmatn files (`src/fonts/vazirmatn/`) from the upstream release
 * (docs/performance-round-2.md, B1). A local tool, not part of any build: the committed `.woff2`
 * files are what `src/lib/fonts.ts` loads, so nothing here runs in CI.
 *
 *   node apps/web/scripts/build-vazirmatn-subset.mjs [--work <dir>]
 *
 * Needs `uvx` (it runs fonttools 4.60.1, `pyftsubset` and `varLib.instancer`, without installing
 * them) and network access to GitHub. Source: Vazirmatn v33.003, the variable `Vazirmatn[wght].ttf`
 * of the release zip (sha256 checked below), under the SIL Open Font License 1.1 with no Reserved
 * Font Name, so a subset may keep the name; `OFL.txt` is copied next to the files.
 *
 * Output, all on the weight axis clamped to 400–900 (nothing in the storefront draws lighter, and
 * the axis range shrinks every glyph's variation data), every OpenType layout feature kept:
 * - `vazirmatn-fa.woff2`: what Persian copy needs (the letters, harakat, ZWNJ / bidi marks, Persian
 *   and Arabic digits, Persian punctuation and number separators). Preloaded.
 * - `vazirmatn-latin.woff2`: Google Fonts' `latin` range (Basic Latin, Latin-1, general punctuation).
 *   Preloaded: prices, SKUs and brand names are Latin.
 * - `vazirmatn-rest.woff2`: every other character the font has (the rest of the Arabic block for
 *   Arabic, Urdu and Pashto names, presentation forms, Latin Extended). Not preloaded; a browser
 *   downloads it only when a page draws one of its characters (`unicode-range`).
 * - `ranges.json`: the three `unicode-range` values; `src/lib/fonts.ts` repeats them as literals
 *   (`next/font` accepts only literals) and `src/lib/fonts.test.ts` checks they match.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const VERSION = "v33.003";
const ZIP_URL = `https://github.com/rastikerdar/vazirmatn/releases/download/${VERSION}/vazirmatn-${VERSION}.zip`;
const ZIP_SHA256 = "0a9afd41967e6f57096a56a181a23f81a2b999b62f1f2a4e4b26736580854fdb";
const FONTTOOLS = "fonttools[woff]==4.60.1";

/** Persian copy: letters, harakat, digits, punctuation, separators, joiners and bidi marks. */
export const FA_RANGES = [
    [0x060c, 0x060c],
    [0x061b, 0x061b],
    [0x061f, 0x061f],
    [0x0621, 0x063a],
    [0x0640, 0x0655],
    [0x0660, 0x066d],
    [0x0670, 0x0670],
    [0x067e, 0x067e],
    [0x0686, 0x0686],
    [0x0698, 0x0698],
    [0x06a9, 0x06a9],
    [0x06af, 0x06af],
    [0x06c0, 0x06c0],
    [0x06cc, 0x06cc],
    [0x06f0, 0x06f9],
    [0x200c, 0x200f],
];

/** Google Fonts' `latin` subset (what `next/font/google` preloaded before). */
export const LATIN_RANGES = [
    [0x0000, 0x00ff],
    [0x0131, 0x0131],
    [0x0152, 0x0153],
    [0x02bb, 0x02bc],
    [0x02c6, 0x02c6],
    [0x02da, 0x02da],
    [0x02dc, 0x02dc],
    [0x0304, 0x0304],
    [0x0308, 0x0308],
    [0x0329, 0x0329],
    [0x2000, 0x200b],
    [0x2010, 0x206f],
    [0x20ac, 0x20ac],
    [0x2122, 0x2122],
    [0x2191, 0x2191],
    [0x2193, 0x2193],
    [0x2212, 0x2212],
    [0x2215, 0x2215],
    [0xfeff, 0xfeff],
    [0xfffd, 0xfffd],
];

const inRanges = (ranges, cp) => ranges.some(([a, b]) => cp >= a && cp <= b);

/** Code points → the shortest `unicode-range` list (`U+600-60C`). */
export function toUnicodeRange(codePoints) {
    const sorted = [...new Set(codePoints)].sort((a, b) => a - b);
    const parts = [];
    for (let i = 0; i < sorted.length;) {
        let j = i;
        while (j + 1 < sorted.length && sorted[j + 1] === sorted[j] + 1) j += 1;
        const hex = (n) => n.toString(16).toUpperCase();
        parts.push(i === j ? `U+${hex(sorted[i])}` : `U+${hex(sorted[i])}-${hex(sorted[j])}`);
        i = j + 1;
    }
    return parts.join(",");
}

function run(cmd, argv) {
    return execFileSync(cmd, argv, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
}

function main() {
    const args = process.argv.slice(2);
    const work = args.includes("--work") ? args[args.indexOf("--work") + 1] : path.join(tmpdir(), "vazirmatn-subset");
    const outDir = path.resolve(import.meta.dirname, "../src/fonts/vazirmatn");
    mkdirSync(work, { recursive: true });
    mkdirSync(outDir, { recursive: true });

    const zip = path.join(work, `vazirmatn-${VERSION}.zip`);
    run("curl", ["-sSfL", "-o", zip, ZIP_URL]);
    const sha = createHash("sha256").update(readFileSync(zip)).digest("hex");
    if (sha !== ZIP_SHA256) throw new Error(`unexpected release archive: sha256 ${sha}`);
    /** `unzip` reads `[…]` as a wildcard, so the brackets are escaped. */
    run("unzip", ["-o", "-q", zip, "fonts/variable/Vazirmatn\\[wght\\].ttf", "OFL.txt", "-d", work]);
    const source = path.join(work, "fonts/variable/Vazirmatn[wght].ttf");
    copyFileSync(path.join(work, "OFL.txt"), path.join(outDir, "OFL.txt"));

    const clamped = path.join(work, "Vazirmatn-400-900.ttf");
    run("uvx", ["--from", FONTTOOLS, "fonttools", "varLib.instancer", source, "wght=400:900", "-o", clamped]);

    const cmap = JSON.parse(
        run("uvx", [
            "--from",
            FONTTOOLS,
            "python",
            "-c",
            "import json,sys; from fontTools.ttLib import TTFont; print(json.dumps(sorted(TTFont(sys.argv[1]).getBestCmap())))",
            clamped,
        ]),
    );
    const fa = cmap.filter((cp) => inRanges(FA_RANGES, cp));
    const latin = cmap.filter((cp) => !inRanges(FA_RANGES, cp) && inRanges(LATIN_RANGES, cp));
    const rest = cmap.filter((cp) => !inRanges(FA_RANGES, cp) && !inRanges(LATIN_RANGES, cp));
    const files = { fa, latin, rest };
    const ranges = {};
    for (const [name, codePoints] of Object.entries(files)) {
        ranges[name] = toUnicodeRange(codePoints);
        const file = path.join(outDir, `vazirmatn-${name}.woff2`);
        run("uvx", [
            "--from",
            FONTTOOLS,
            "pyftsubset",
            clamped,
            `--unicodes=${ranges[name].replaceAll("U+", "")}`,
            "--layout-features=*",
            "--flavor=woff2",
            "--no-hinting",
            "--desubroutinize",
            `--output-file=${file}`,
        ]);
        console.log(`${path.basename(file)}: ${codePoints.length} characters, ${statSync(file).size} bytes`);
    }
    writeFileSync(path.join(outDir, "ranges.json"), `${JSON.stringify({ version: VERSION, ...ranges }, null, 4)}\n`);
}

if (import.meta.main) main();
