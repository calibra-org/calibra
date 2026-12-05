#!/usr/bin/env node
/**
 * Builds `public/data/iran-provinces.json`, chapter 4's province map (PLAN §4 P4.6), from the admin's
 * vendored geometry (`apps/admin/src/vendor/iran-map/country.ts`, from simamojtahedi/react-iran-map,
 * MIT; the served file's notice is `public/data/ATTRIBUTION.md`, keep it beside the output).
 * Developer-run and offline; the output is committed. No dependency: the simplifier is here.
 *
 *   node apps/marketing/scripts/simplify-iran-map.mjs [--area 3] [--scale 0.6]
 *
 * 1. Each province's path is flattened to its vertices (a curve keeps its end point: the simplifier
 *    would drop the control polygon anyway).
 * 2. Vertices from different provinces that sit within 1 unit of each other are merged, so a border
 *    two provinces share is one run of identical points.
 * 3. Rings are cut into arcs at every vertex where the set of provinces sharing it changes (a border
 *    begins or ends, three provinces meet). An arc and its reverse are one arc, simplified once
 *    (Visvalingam–Whyatt, end points fixed) and reused by both neighbours, so simplification opens
 *    no gap and makes no overlap along a shared border.
 * 4. Coordinates are cropped to the country, scaled and rounded to integers; each path is written
 *    as one absolute move and relative line runs, and each province carries its area centroid `c`
 *    (where a pin or tooltip points at it).
 *
 * `--area` is the smallest triangle (in source units²) a vertex may span and survive; `--scale` maps
 * source units to output units. The defaults keep the file well under the 12 KB gzip budget
 * (`src/mocks/map/map-data.test.ts`).
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";

const ROOT = path.resolve(import.meta.dirname, "../../..");
const SOURCE = path.join(ROOT, "apps/admin/src/vendor/iran-map/country.ts");
const OUTPUT = path.join(ROOT, "apps/marketing/public/data/iran-provinces.json");

const argv = process.argv.slice(2);
const option = (name, fallback) => {
    const index = argv.indexOf(`--${name}`);
    return index === -1 ? fallback : Number(argv[index + 1]);
};
const MIN_AREA = option("area", 3);
const SCALE = option("scale", 0.6);
const SNAP = 1;

/** The 31 `{ code, path }` entries, read from the TypeScript source as text (no TS loader needed). */
function readProvinces() {
    const source = readFileSync(SOURCE, "utf8");
    const entries = [...source.matchAll(/code: "(IR-\d+)",[\s\S]*?path:\s*"([^"]+)"/g)];
    if (entries.length !== 31) throw new Error(`expected 31 provinces, found ${entries.length}`);
    return entries.map(([, id, d]) => ({ id, d }));
}

/** The absolute vertices of a single-ring path (M, L, H, V, C, S, Q, Z, absolute or relative). */
function flatten(d) {
    const tokens = d.match(/[a-zA-Z]|-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?/g) ?? [];
    const points = [];
    let index = 0;
    let command = "";
    let x = 0;
    let y = 0;
    const next = () => Number(tokens[index++]);
    while (index < tokens.length) {
        if (/[a-zA-Z]/.test(tokens[index])) command = tokens[index++];
        const relative = command === command.toLowerCase();
        const upper = command.toUpperCase();
        if (upper === "Z") continue;
        const skip = { M: 0, L: 0, H: 0, V: 0, C: 4, S: 2, Q: 2 }[upper];
        if (skip === undefined) throw new Error(`unsupported path command ${command}`);
        for (let n = 0; n < skip; n++) next();
        if (upper === "H") x = relative ? x + next() : next();
        else if (upper === "V") y = relative ? y + next() : next();
        else {
            const [dx, dy] = [next(), next()];
            x = relative ? x + dx : dx;
            y = relative ? y + dy : dy;
        }
        if (upper === "M") command = relative ? "l" : "L";
        points.push([x, y]);
    }
    return points;
}

/** Merges near-identical vertices across rings: each vertex becomes a shared point id. */
function snapAll(rings) {
    const ids = new Map();
    const coords = [];
    const cell = (value) => Math.round(value / SNAP);
    const find = ([x, y]) => {
        for (let dx = -1; dx <= 1; dx++) {
            for (let dy = -1; dy <= 1; dy++) {
                const id = ids.get(`${cell(x) + dx},${cell(y) + dy}`);
                if (id !== undefined && Math.hypot(coords[id][0] - x, coords[id][1] - y) <= SNAP) return id;
            }
        }
        coords.push([x, y]);
        ids.set(`${cell(x)},${cell(y)}`, coords.length - 1);
        return coords.length - 1;
    };
    const snapped = rings.map((ring) => {
        const ids = ring.map(find).filter((id, i, all) => i === 0 || id !== all[i - 1]);
        return ids.at(-1) === ids[0] ? ids.slice(0, -1) : ids;
    });
    return { snapped, coords };
}

/** The area of the triangle a, b, c. */
const area = (a, b, c) => Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2;

/** Visvalingam–Whyatt: drops the vertex spanning the smallest triangle until all span ≥ MIN_AREA. */
function simplify(points) {
    const kept = [...points];
    while (kept.length > 2) {
        let smallest = Infinity;
        let at = -1;
        for (let i = 1; i < kept.length - 1; i++) {
            const value = area(kept[i - 1], kept[i], kept[i + 1]);
            if (value < smallest) [smallest, at] = [value, i];
        }
        if (smallest >= MIN_AREA) break;
        kept.splice(at, 1);
    }
    return kept;
}

/** Cuts each ring into arcs at topology changes, simplifies each arc once, and rebuilds the rings. */
function simplifyTopology(snapped, coords) {
    const owners = new Map();
    snapped.forEach((ring, r) => {
        for (const id of ring) owners.set(id, (owners.get(id) ?? new Set()).add(r));
    });
    const signature = (id) => [...owners.get(id)].sort((a, b) => a - b).join(",");
    const arcs = new Map();
    return snapped.map((ring) => {
        const n = ring.length;
        const locked = ring.map((id, i) => {
            const own = signature(id);
            return owners.get(id).size > 2 || own !== signature(ring[(i + n - 1) % n]) || own !== signature(ring[(i + 1) % n]);
        });
        if (!locked.includes(true)) locked[0] = true;
        const start = locked.indexOf(true);
        const out = [];
        let from = start;
        do {
            let to = (from + 1) % n;
            while (!locked[to]) to = (to + 1) % n;
            const ids = [];
            for (let i = from; ; i = (i + 1) % n) {
                ids.push(ring[i]);
                if (i === to) break;
            }
            const forward = ids.join(" ");
            const backward = [...ids].reverse().join(" ");
            const key = forward < backward ? forward : backward;
            if (!arcs.has(key)) {
                const canonical = key === forward ? ids : [...ids].reverse();
                arcs.set(key, simplify(canonical.map((id) => coords[id])));
            }
            const arc = key === forward ? arcs.get(key) : [...arcs.get(key)].reverse();
            out.push(...arc.slice(0, -1));
            from = to;
        } while (from !== start);
        return out;
    });
}

/** One absolute move, then relative line runs (`M12 40l3-2 5 1…z`). */
function toPath(points) {
    let d = "";
    let [px, py] = [0, 0];
    points.forEach(([x, y], i) => {
        if (i === 0) d += `M${x} ${y}l`;
        else if (x !== px || y !== py) {
            const dx = x - px;
            const dy = y - py;
            d += `${i > 1 && dx >= 0 ? " " : ""}${dx}${dy >= 0 ? " " : ""}${dy}`;
        }
        [px, py] = [x, y];
    });
    return `${d}z`;
}

const provinces = readProvinces();
const { snapped, coords } = snapAll(provinces.map((province) => flatten(province.d)));
const rings = simplifyTopology(snapped, coords);
const all = rings.flat();
const minX = Math.min(...all.map((p) => p[0]));
const minY = Math.min(...all.map((p) => p[1]));
const width = Math.ceil((Math.max(...all.map((p) => p[0])) - minX) * SCALE);
const height = Math.ceil((Math.max(...all.map((p) => p[1])) - minY) * SCALE);
const project = ([x, y]) => [Math.round((x - minX) * SCALE), Math.round((y - minY) * SCALE)];

/** A ring's area centroid (shoelace), rounded like the path. */
function centroid(points) {
    let [a, cx, cy] = [0, 0, 0];
    points.forEach(([x0, y0], i) => {
        const [x1, y1] = points[(i + 1) % points.length];
        const cross = x0 * y1 - x1 * y0;
        a += cross;
        cx += (x0 + x1) * cross;
        cy += (y0 + y1) * cross;
    });
    return [Math.round(cx / (3 * a)), Math.round(cy / (3 * a))];
}

const json = JSON.stringify({
    viewBox: `0 0 ${width} ${height}`,
    provinces: provinces.map((province, i) => {
        const points = rings[i].map(project);
        return { id: province.id, c: centroid(points), d: toPath(points) };
    }),
});
writeFileSync(OUTPUT, `${json}\n`);
console.log(
    `${path.relative(ROOT, OUTPUT)}: ${all.length} vertices, ${(json.length / 1024).toFixed(1)} KB raw, ${(gzipSync(json).length / 1024).toFixed(1)} KB gzip`,
);
