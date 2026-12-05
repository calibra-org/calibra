import * as arrowRight from "lucide-react/icons/arrow-right";
import * as badgePercent from "lucide-react/icons/badge-percent";
import * as bell from "lucide-react/icons/bell";
import * as box from "lucide-react/icons/box";
import * as calendarDays from "lucide-react/icons/calendar-days";
import * as chartColumn from "lucide-react/icons/chart-column";
import * as check from "lucide-react/icons/check";
import * as chevronDown from "lucide-react/icons/chevron-down";
import * as chevronLeft from "lucide-react/icons/chevron-left";
import * as chevronRight from "lucide-react/icons/chevron-right";
import * as circleCheck from "lucide-react/icons/circle-check";
import * as clock from "lucide-react/icons/clock";
import * as creditCard from "lucide-react/icons/credit-card";
import * as download from "lucide-react/icons/download";
import * as eye from "lucide-react/icons/eye";
import * as gripVertical from "lucide-react/icons/grip-vertical";
import * as info from "lucide-react/icons/info";
import * as layoutDashboard from "lucide-react/icons/layout-dashboard";
import * as lock from "lucide-react/icons/lock";
import * as menu from "lucide-react/icons/menu";
import * as minus from "lucide-react/icons/minus";
import * as monitor from "lucide-react/icons/monitor";
import * as packageIcon from "lucide-react/icons/package";
import * as palette from "lucide-react/icons/palette";
import * as plus from "lucide-react/icons/plus";
import * as receiptText from "lucide-react/icons/receipt-text";
import * as redo2 from "lucide-react/icons/redo-2";
import * as refreshCw from "lucide-react/icons/refresh-cw";
import * as history from "lucide-react/icons/rotate-ccw-clock";
import * as search from "lucide-react/icons/search";
import * as settings from "lucide-react/icons/settings";
import * as shieldCheck from "lucide-react/icons/shield-check";
import * as shoppingBag from "lucide-react/icons/shopping-bag";
import * as smartphone from "lucide-react/icons/smartphone";
import * as store from "lucide-react/icons/store";
import * as trendingDown from "lucide-react/icons/trending-down";
import * as trendingUp from "lucide-react/icons/trending-up";
import * as truck from "lucide-react/icons/truck";
import * as undo2 from "lucide-react/icons/undo-2";
import * as userPlus from "lucide-react/icons/user-plus";
import * as wallet from "lucide-react/icons/wallet";
import * as x from "lucide-react/icons/x";

/**
 * Lucide glyphs as one `<path>` each, for markup where every element counts (the hero mock's DOM
 * budget, PLAN §P2: ≤ 500 nodes). A lucide icon is an `<svg>` with two to ten shape children; the
 * same outline drawn as a single path is two nodes. Stroked with no fill, a path of several subpaths
 * paints exactly what the separate shapes did (same caps, joins and widths per subpath).
 *
 * The shape data is read from each icon module's `__iconData` export, the source lucide-react's own
 * components render, so the outlines follow the installed lucide version. That export is untyped
 * (the per-icon declarations only type the default component), and an alias module (`history`)
 * re-exports only the component, so each import names the canonical icon (`rotate-ccw-clock`).
 * `glyph-paths.test.ts` fails if a future lucide stops shipping the data.
 */

type Attrs = Record<string, string | number | undefined>;
type IconNode = readonly (readonly [string, Attrs])[];
interface IconModule {
    __iconData?: { node: IconNode };
}

const n = (value: string | number | undefined) => Number(value ?? 0);

/** A rounded (or square) rect as path data, clockwise from the top edge's start. */
function rectPath(attrs: Attrs): string {
    const [left, top, width, height] = [n(attrs.x), n(attrs.y), n(attrs.width), n(attrs.height)];
    const rx = Math.min(n(attrs.rx ?? attrs.ry), width / 2);
    const ry = Math.min(n(attrs.ry ?? attrs.rx), height / 2);
    if (rx === 0 || ry === 0) return `M${left} ${top}h${width}v${height}h${-width}Z`;
    const arc = (dx: number, dy: number) => `a${rx} ${ry} 0 0 1 ${dx} ${dy}`;
    return [
        `M${left + rx} ${top}`,
        `h${width - 2 * rx}`,
        arc(rx, ry),
        `v${height - 2 * ry}`,
        arc(-rx, ry),
        `h${-(width - 2 * rx)}`,
        arc(-rx, -ry),
        `v${-(height - 2 * ry)}`,
        arc(rx, -ry),
        "Z",
    ].join("");
}

/** An ellipse (a circle when `rx` = `ry`) as two half arcs. */
function ellipsePath(cx: number, cy: number, rx: number, ry: number): string {
    return `M${cx - rx} ${cy}a${rx} ${ry} 0 1 0 ${2 * rx} 0a${rx} ${ry} 0 1 0 ${-2 * rx} 0Z`;
}

/** A points list (`polyline`, `polygon`) as moves and lines. */
function pointsPath(points: string, closed: boolean): string {
    const values = points
        .trim()
        .split(/[\s,]+/)
        .map(Number);
    const pairs: string[] = [];
    for (let index = 0; index + 1 < values.length; index += 2) pairs.push(`${values[index]} ${values[index + 1]}`);
    return `M${pairs.join("L")}${closed ? "Z" : ""}`;
}

/**
 * A path's data made safe to follow another subpath. A leading relative `m` counts as absolute only
 * at the very start of a path; joined after another shape it would move relative to that shape's end
 * point. `M0 0` first pins it to the origin; a bare moveto paints nothing, not even a round cap.
 */
function absoluteStart(d: string): string {
    return d.startsWith("m") ? `M0 0${d}` : d;
}

/** One lucide shape as path data. */
function shapePath(tag: string, attrs: Attrs): string {
    switch (tag) {
        case "path":
            return absoluteStart(String(attrs.d ?? "").trim());
        case "rect":
            return rectPath(attrs);
        case "circle":
            return ellipsePath(n(attrs.cx), n(attrs.cy), n(attrs.r), n(attrs.r));
        case "ellipse":
            return ellipsePath(n(attrs.cx), n(attrs.cy), n(attrs.rx), n(attrs.ry));
        case "line":
            return `M${n(attrs.x1)} ${n(attrs.y1)}L${n(attrs.x2)} ${n(attrs.y2)}`;
        case "polyline":
            return pointsPath(String(attrs.points ?? ""), false);
        case "polygon":
            return pointsPath(String(attrs.points ?? ""), true);
        default:
            throw new Error(`glyph-paths: unsupported lucide shape <${tag}>`);
    }
}

/** A lucide icon module's shapes joined into one path's data. */
export function glyphPath(icon: unknown): string {
    const data = (icon as IconModule).__iconData;
    if (data === undefined) throw new Error("glyph-paths: lucide icon module has no __iconData");
    return data.node.map(([tag, attrs]) => shapePath(tag, attrs)).join("");
}

/**
 * The glyphs the hero and the chapter mocks draw. Direction-bearing ones are stored as lucide draws them (pointing
 * left-to-right); the caller marks them `data-rtl-flip`, as the logical aliases in `directional.tsx` do.
 */
export const GLYPH_PATHS = {
    arrowEnd: glyphPath(arrowRight),
    badgePercent: glyphPath(badgePercent),
    barChart: glyphPath(chartColumn),
    bell: glyphPath(bell),
    box: glyphPath(box),
    calendar: glyphPath(calendarDays),
    check: glyphPath(check),
    chevronDown: glyphPath(chevronDown),
    chevronEnd: glyphPath(chevronRight),
    chevronStart: glyphPath(chevronLeft),
    circleCheck: glyphPath(circleCheck),
    clock: glyphPath(clock),
    creditCard: glyphPath(creditCard),
    download: glyphPath(download),
    eye: glyphPath(eye),
    gripVertical: glyphPath(gripVertical),
    history: glyphPath(history),
    info: glyphPath(info),
    layoutDashboard: glyphPath(layoutDashboard),
    lock: glyphPath(lock),
    menu: glyphPath(menu),
    minus: glyphPath(minus),
    monitor: glyphPath(monitor),
    package: glyphPath(packageIcon),
    palette: glyphPath(palette),
    plus: glyphPath(plus),
    receipt: glyphPath(receiptText),
    redo: glyphPath(redo2),
    refresh: glyphPath(refreshCw),
    search: glyphPath(search),
    settings: glyphPath(settings),
    shieldCheck: glyphPath(shieldCheck),
    shoppingBag: glyphPath(shoppingBag),
    smartphone: glyphPath(smartphone),
    store: glyphPath(store),
    trendingDown: glyphPath(trendingDown),
    trendingUp: glyphPath(trendingUp),
    truck: glyphPath(truck),
    undo: glyphPath(undo2),
    userPlus: glyphPath(userPlus),
    wallet: glyphPath(wallet),
    x: glyphPath(x),
} as const;

export type GlyphName = keyof typeof GLYPH_PATHS;

/** Glyphs that point along the writing direction: drawn with `data-rtl-flip`. */
export const DIRECTIONAL_GLYPHS: ReadonlySet<GlyphName> = new Set<GlyphName>(["arrowEnd", "chevronEnd", "chevronStart"]);
