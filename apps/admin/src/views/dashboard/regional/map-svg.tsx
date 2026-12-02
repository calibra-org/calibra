"use client";

import type { Locale } from "@raayti/shared/i18n";
import { motion, useReducedMotion } from "motion/react";
import { memo, useEffect, useRef } from "react";

import { IRAN_COUNTRY_PROVINCES, IRAN_COUNTRY_VIEWBOX, type IranProvincePath } from "#/vendor/iran-map";

import { contrastTextColor } from "./contrast";
import { useMapPalette } from "./map-theme";
import { ProvinceLabels } from "./province-labels";
import { SeaDecorations } from "./sea-decorations";

interface MapSvgProps {
    fillForCode: (code: string) => string;
    hoveredCode: string | null;
    onHoverChange: (code: string | null) => void;
    onPointerMove: (event: React.PointerEvent<SVGSVGElement>) => void;
    onSelect: (code: string) => void;
    locale: Locale;
    /** Optional code to dim everything else and lift the matching path (province-mode silhouette). */
    isolatedCode?: string | null;
}

/**
 * Pure SVG renderer for the Iran country map. Each `<motion.path>` carries a stable
 * `layoutId` so the consumer can morph a clicked province into a side-panel silhouette via
 * shared layout.
 *
 * After mount (and whenever the heatmap metric flips), a point-in-fill pass walks every
 * `[data-region-label]` element, samples the polygon underneath via `isPointInFill`, and writes
 * the WCAG-readable colour (black or white) into the label's `fill`. The seas use the same
 * mechanism — labels that land on the dark-blue water flip to white automatically.
 *
 * Memoised: callers pass stable callbacks, so pointer movement and unrelated parent renders skip
 * the 31 animated paths entirely.
 */
export const MapSvg = memo(function MapSvg({
    fillForCode,
    hoveredCode,
    onHoverChange,
    onPointerMove,
    onSelect,
    isolatedCode,
    locale,
}: MapSvgProps) {
    const reduce = useReducedMotion();
    const svgRef = useRef<SVGSVGElement | null>(null);
    const palette = useMapPalette();

    useEffect(() => {
        /**
         * Re-run whenever the fill resolver changes (metric flip, isolation flip — both move
         * through `fillForCode`'s closure). `metric` + `isolatedCode` are intentionally NOT in
         * the dep list because the resolver identity already changes with them.
         */
        const svg = svgRef.current;
        if (!svg) return;
        const provincePaths = svg.querySelectorAll<SVGPathElement>("[data-region-code]");
        const seaPaths = svg.querySelectorAll<SVGPathElement>("[data-region-sea]");

        /**
         * Recentre `<text>` labels (currently just قم / Qom) on their actual province polygon.
         * The upstream matrix targets the upstream's default font-size, so at our smaller
         * font the text drifts into the surrounding province, taking the wrong fill colour and
         * looking misplaced. After this step the contrast pass below samples the correct
         * polygon underneath.
         */
        const textLabels = svg.querySelectorAll<SVGTextElement>("[data-text-label-name]");
        for (const text of textLabels) {
            const name = text.getAttribute("data-text-label-name");
            if (!name) continue;
            const province = svg.querySelector<SVGPathElement>(`[data-region-name="${name}"]`);
            if (!province) continue;
            const box = province.getBBox();
            const cx = box.x + box.width / 2;
            const cy = box.y + box.height / 2;
            const fontSize = textLabelFontSize(box, text.textContent?.length ?? 1, locale === "fa");
            if (fontSize === null) {
                text.setAttribute("display", "none");
                continue;
            }
            text.removeAttribute("display");
            text.removeAttribute("transform");
            text.setAttribute("x", String(cx));
            text.setAttribute("y", String(cy));
            text.setAttribute("text-anchor", "middle");
            text.setAttribute("dominant-baseline", "middle");
            text.setAttribute("font-size", String(fontSize));
            text.setAttribute("letter-spacing", "0");
            text.setAttribute("text-rendering", "geometricPrecision");
        }

        const labels = svg.querySelectorAll<SVGGraphicsElement>("[data-region-label]");

        for (const label of labels) {
            if (label.getAttribute("display") === "none") continue;
            const box = label.getBBox();
            const point = svg.createSVGPoint();
            point.x = box.x + box.width / 2;
            point.y = box.y + box.height / 2;

            let bg: string | null = null;

            for (const sea of seaPaths) {
                if (sea.isPointInFill(point)) {
                    bg = palette.sea;
                    break;
                }
            }
            if (bg === null) {
                for (const path of provincePaths) {
                    if (path.isPointInFill(point)) {
                        const code = path.getAttribute("data-region-code");
                        bg = code ? fillForCode(code) : null;
                        break;
                    }
                }
            }

            if (bg !== null) {
                label.setAttribute("fill", contrastTextColor(bg, palette.inks));
            }
        }
    }, [fillForCode, palette.sea, palette.inks, locale]);

    return (
        <svg
            ref={svgRef}
            viewBox={IRAN_COUNTRY_VIEWBOX}
            role="img"
            aria-label="Iran provinces"
            className="h-auto w-full text-foreground"
            onPointerMove={onPointerMove}
            onPointerLeave={() => onHoverChange(null)}
        >
            <SeaDecorations locale={locale} />
            {IRAN_COUNTRY_PROVINCES.map((province) => {
                const isIsolated = isolatedCode === province.code;
                const dimmed = isolatedCode !== null && isolatedCode !== undefined && !isIsolated;
                return (
                    <ProvincePath
                        key={province.code}
                        province={province}
                        fill={dimmed ? palette.zero : fillForCode(province.code)}
                        edge={palette.edge}
                        isHovered={hoveredCode === province.code}
                        dimmed={dimmed}
                        reduce={reduce === true}
                        onHoverChange={onHoverChange}
                        onSelect={onSelect}
                    />
                );
            })}
            <ProvinceLabels locale={locale} />
        </svg>
    );
});

/**
 * `<text>` labels in viewBox units (1080 wide). The map renders around 400px wide on desktop, so
 * a unit is about 0.37px: English names need 20+ units (about 7.5px) to stay legible. A name that
 * cannot fit its polygon at that size is hidden (`null`) and left to the hover tooltip. The Persian
 * Qom label keeps its original 7–12 range, matching the upstream glyph labels around it.
 */
const EN_LABEL_MIN = 20;
const EN_LABEL_MAX = 26;

function textLabelFontSize(box: DOMRect, glyphCount: number, persian: boolean): number | null {
    const glyphs = Math.max(1, glyphCount);
    /** About 0.6em per Latin glyph; long names shrink to the polygon's width. */
    const fitWidth = (box.width * 0.9) / (glyphs * (persian ? 0.55 : 0.6));
    if (persian) return Math.max(7, Math.min(12, Math.min(box.width, box.height) * 0.35, fitWidth));
    const size = Math.min(EN_LABEL_MAX, box.height * 0.5, fitWidth);
    return size < EN_LABEL_MIN ? null : size;
}

const REDUCED_TRANSITION = { duration: 0 };
const PATH_TRANSITION = {
    fill: { duration: 0.35, ease: "easeInOut" },
    opacity: { duration: 0.25 },
    filter: { duration: 0.15 },
    layout: { type: "spring", stiffness: 240, damping: 28 },
} as const;
const DIMMED_STYLE = { cursor: "default" };
const ACTIVE_STYLE = { cursor: "pointer" };

interface ProvincePathProps {
    province: IranProvincePath;
    fill: string;
    /** The gap colour between regions (the card colour). */
    edge: string;
    isHovered: boolean;
    dimmed: boolean;
    reduce: boolean;
    onHoverChange: (code: string | null) => void;
    onSelect: (code: string) => void;
}

/**
 * One province, memoised on primitive props so a hover change re-renders only the two paths whose
 * `isHovered` flipped. Motion's layout projection re-measures every re-rendered `layoutId` path, so
 * re-rendering all 31 on each border crossing cost a 25-60ms frame.
 */
const ProvincePath = memo(function ProvincePath({
    province,
    fill,
    edge,
    isHovered,
    dimmed,
    reduce,
    onHoverChange,
    onSelect,
}: ProvincePathProps) {
    return (
        <motion.path
            layoutId={`region-${province.code}`}
            d={province.path}
            data-region-code={province.code}
            data-region-name={province.fa}
            stroke={edge}
            strokeWidth={isHovered ? 1.5 : 0.6}
            animate={{
                fill,
                opacity: dimmed ? 0.25 : 1,
                filter: isHovered ? "brightness(1.08)" : "brightness(1)",
            }}
            transition={reduce ? REDUCED_TRANSITION : PATH_TRANSITION}
            style={dimmed ? DIMMED_STYLE : ACTIVE_STYLE}
            onPointerEnter={() => onHoverChange(province.code)}
            onClick={() => {
                if (!dimmed) onSelect(province.code);
            }}
        />
    );
});
