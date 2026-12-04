#!/usr/bin/env node
/**
 * Builds the landing's display face, `src/fonts/estedad/estedad-600.woff2`, from the upstream
 * Estedad release (PLAN §4 P1.5). A local tool, not part of any build: the committed `.woff2` is what
 * `src/lib/fonts.ts` loads, so nothing here runs in CI.
 *
 *   node apps/marketing/scripts/build-estedad-subset.mjs [--work <dir>]
 *
 * Needs `uvx` (it runs fonttools 4.60.1, `varLib.instancer` and `pyftsubset`, without installing
 * them) and network access to GitHub. Source: Estedad 8.5, the variable `Estedad[wght].ttf` of the
 * release zip, and `OFL.txt` from the same tag; both are pinned by sha256 below. Estedad is under the
 * SIL Open Font License 1.1 with no Reserved Font Name, so a subset may keep the name.
 *
 * Output (one static instance, one file):
 * - `estedad-600.woff2`: the weight axis pinned at 600 (README decision C2: one static weight is
 *   smaller and safer than the variable font), cut to what a display line draws: the Persian copy
 *   ranges the storefront's Vazirmatn build defines (`FA_RANGES`, imported, so the two families
 *   cover the same letters), Basic Latin, «», the no-break space and the general punctuation block
 *   (dashes, quotes, ellipsis). The rest of Latin-1 and the Arabic-only letters stay out: Arabic-only
 *   glyphs alone would push the file past its 30 KB budget, and a character the file lacks falls
 *   through to Vazirmatn, the next family in `--font-display`.
 * - `ranges.json`: the face's `unicode-range`; `src/lib/fonts.ts` repeats it as a literal
 *   (`next/font` accepts only literals) and `src/lib/fonts.test.ts` checks they match.
 * - `OFL.txt`: the licence, next to the file.
 *
 * Layout features are cut to what Persian shaping and display setting need (joining forms, required
 * ligatures, marks, kerning, contextual alternates); stylistic sets and Latin case features go.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { FA_RANGES, toUnicodeRange } from "../../web/scripts/build-vazirmatn-subset.mjs";

const VERSION = "8.5";
const ZIP_URL = `https://github.com/aminabedi68/Estedad/releases/download/${VERSION}/Estedad-v${VERSION}.zip`;
const ZIP_SHA256 = "e780f2c9527e9d9f673b61f1e093c17d6e217c1e4be15a957bb287e13344728e";
const OFL_URL = `https://raw.githubusercontent.com/aminabedi68/Estedad/${VERSION}/OFL.txt`;
const OFL_SHA256 = "b0672e6521cd32ca77db2127e23c134719efb0e5d0cf11c2dfc2b23d05b365ce";
const FONTTOOLS = "fonttools[woff]==4.60.1";
const WEIGHT = 600;
/** The file's budget (PLAN §4 P1.5); the three critical fonts together stay ≤ 84 KB. */
const MAX_BYTES = 30 * 1024;

/** What a display line draws besides Persian letters: Basic Latin, NBSP, «», general punctuation. */
const DISPLAY_EXTRA_RANGES = [
    [0x0020, 0x007e],
    [0x00a0, 0x00a0],
    [0x00ab, 0x00ab],
    [0x00bb, 0x00bb],
    [0x2010, 0x2027],
    [0x2039, 0x203a],
];

/** OpenType features Persian shaping and display setting need; everything else is dropped. */
const FEATURES = ["ccmp", "locl", "isol", "init", "medi", "fina", "rlig", "liga", "calt", "kern", "mark", "mkmk", "curs"];

const inRanges = (ranges, cp) => ranges.some(([a, b]) => cp >= a && cp <= b);

function run(cmd, argv) {
    return execFileSync(cmd, argv, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
}

/** Downloads `url` to `file` and fails unless its sha256 is `expected`. */
function fetchPinned(url, file, expected) {
    run("curl", ["-sSfL", "-o", file, url]);
    const sha = createHash("sha256").update(readFileSync(file)).digest("hex");
    if (sha !== expected) throw new Error(`unexpected ${path.basename(file)}: sha256 ${sha}`);
}

function main() {
    const args = process.argv.slice(2);
    const work = args.includes("--work") ? args[args.indexOf("--work") + 1] : path.join(tmpdir(), "estedad-subset");
    const outDir = path.resolve(import.meta.dirname, "../src/fonts/estedad");
    mkdirSync(work, { recursive: true });
    mkdirSync(outDir, { recursive: true });

    const zip = path.join(work, `Estedad-v${VERSION}.zip`);
    fetchPinned(ZIP_URL, zip, ZIP_SHA256);
    fetchPinned(OFL_URL, path.join(outDir, "OFL.txt"), OFL_SHA256);
    /** `unzip` reads `[…]` as a wildcard, so the brackets are escaped. */
    run("unzip", ["-o", "-q", zip, `Estedad-v${VERSION}/Estedad\\[wght\\].ttf`, "-d", work]);
    const source = path.join(work, `Estedad-v${VERSION}`, "Estedad[wght].ttf");

    const instance = path.join(work, `Estedad-${WEIGHT}.ttf`);
    run("uvx", ["--from", FONTTOOLS, "fonttools", "varLib.instancer", source, `wght=${WEIGHT}`, "--static", "-o", instance]);

    const cmap = JSON.parse(
        run("uvx", [
            "--from",
            FONTTOOLS,
            "python",
            "-c",
            "import json,sys; from fontTools.ttLib import TTFont; print(json.dumps(sorted(TTFont(sys.argv[1]).getBestCmap())))",
            instance,
        ]),
    );
    const codePoints = cmap.filter((cp) => inRanges(FA_RANGES, cp) || inRanges(DISPLAY_EXTRA_RANGES, cp));
    const range = toUnicodeRange(codePoints);
    const file = path.join(outDir, `estedad-${WEIGHT}.woff2`);
    run("uvx", [
        "--from",
        FONTTOOLS,
        "pyftsubset",
        instance,
        `--unicodes=${range.replaceAll("U+", "")}`,
        `--layout-features=${FEATURES.join(",")}`,
        "--flavor=woff2",
        "--no-hinting",
        "--desubroutinize",
        `--output-file=${file}`,
    ]);
    const bytes = statSync(file).size;
    console.log(`${path.basename(file)}: ${codePoints.length} characters, ${bytes} bytes`);
    if (bytes > MAX_BYTES) throw new Error(`${path.basename(file)} is ${bytes} bytes, over the ${MAX_BYTES}-byte budget`);
    writeFileSync(
        path.join(outDir, "ranges.json"),
        `${JSON.stringify({ version: VERSION, weight: WEIGHT, display: range }, null, 4)}\n`,
    );
}

if (import.meta.main) main();
