#!/usr/bin/env node
/**
 * Writes `src/lib/tenant/shop-icon-glyphs.ts`: every letter a shop's automatic tab icon can show, as
 * an SVG path centred by its own shape. A tab icon cannot load a web font, and a system font would
 * draw a different letter on every device (and sit «م» or «ا» off centre), so the shapes are baked.
 *
 *   node apps/web/scripts/build-shop-icon-glyphs.mjs
 *
 * A local tool, run by hand when the font or the letters change. Needs `uvx` (fonttools and
 * HarfBuzz, not installed). Source: the committed Estedad 800 subset (SIL OFL 1.1).
 */
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const LETTERS = "ءآأؤئابةتثجحخدذرزسشصضطظعغفقلمنهوپچژکگیABCDEFGHIJKLMNOPQRSTUVWXYZ۰۱۲۳۴۵۶۷۸۹0123456789";

/** The tile is 64 units; a letter fills at most `WIDTH` × `HEIGHT` of it, and a small one («ء», «د») is never blown up past `MAX_SCALE`. */
const python = `
import io, json, sys
import uharfbuzz as hb
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.boundsPen import BoundsPen
font = TTFont(sys.argv[1]); order = font.getGlyphOrder(); glyphs = font.getGlyphSet(); em = font["head"].unitsPerEm
WIDTH, HEIGHT, MAX_SCALE = 48, 40, 58 / em
font.flavor = None; raw = io.BytesIO(); font.save(raw)
shaper = hb.Font(hb.Face(raw.getvalue()))
out = {}
for char in sys.argv[2]:
    # Shaped, not looked up: a dotted letter is a body and its dots, placed by the font's own rules.
    buffer = hb.Buffer(); buffer.add_str(char); buffer.guess_segment_properties(); hb.shape(shaper, buffer)
    parts, x = [], 0
    for info, pos in zip(buffer.glyph_infos, buffer.glyph_positions):
        assert info.codepoint, f"the font has no {char}"
        parts.append((glyphs[order[info.codepoint]], x + pos.x_offset, pos.y_offset)); x += pos.x_advance
    bounds = BoundsPen(glyphs)
    for glyph, dx, dy in parts: glyph.draw(TransformPen(bounds, (1, 0, 0, 1, dx, dy)))
    x0, y0, x1, y1 = bounds.bounds
    scale = min(WIDTH / (x1 - x0), HEIGHT / (y1 - y0), MAX_SCALE)
    pen = SVGPathPen(glyphs, ntos=lambda v: f"{v:.1f}".rstrip("0").rstrip("."))
    left, top = 32 - scale * (x0 + x1) / 2, 32 + scale * (y0 + y1) / 2
    for glyph, dx, dy in parts: glyph.draw(TransformPen(pen, (scale, 0, 0, -scale, left + scale * dx, top - scale * dy)))
    out[char] = pen.getCommands()
print(json.dumps(out, ensure_ascii=False))
`;
const glyphs = JSON.parse(
    execFileSync(
        "uvx",
        [
            "--from",
            "fonttools[woff]==4.60.1",
            "--with",
            "uharfbuzz==0.51.6",
            "python",
            "-c",
            python,
            at("../../marketing/src/fonts/estedad/estedad-800.woff2"),
            LETTERS,
        ],
        { encoding: "utf8" },
    ),
);
const rows = Object.entries(glyphs).map(([char, d]) => `    ${JSON.stringify(char)}: ${JSON.stringify(d)},`);
writeFileSync(
    at("../src/lib/tenant/shop-icon-glyphs.ts"),
    `/** Written by \`scripts/build-shop-icon-glyphs.mjs\`; never edit by hand. Letter shapes on a 64-unit tile (Estedad, SIL OFL 1.1). */
export const SHOP_ICON_GLYPHS: Readonly<Record<string, string>> = {\n${rows.join("\n")}\n};\n`,
);
