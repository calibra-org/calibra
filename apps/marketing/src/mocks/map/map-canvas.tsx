"use client";

import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from "react";

/** The simplified province geometry (`scripts/simplify-iran-map.mjs`), a same-origin static file. */
const GEOMETRY_URL = "/data/iran-provinces.json";

/** Fetch the geometry once the map is this close to the viewport (PLAN §3.1 row 8: within 600px). */
const PREFETCH_MARGIN = "600px";

/** The zoom control's buttons: a lucide glyph as one path, drawn like `HeroIcon` (`svg[data-g]`). */
const ZOOM_GLYPH = "mx-1.5 size-3.5";

interface Geometry {
    viewBox: string;
    provinces: { id: string; d: string }[];
}

interface MapCanvasProps {
    /** Each province with orders: its ramp step (1–5) and fill rank; the rest stay `--map-zero`. */
    fills: Readonly<Record<string, { step: number; rank: number }>>;
    viewBox: string;
    /** The province names drawn on the map (`map.css` `.map-label`), each placed by its `--x`/`--y`. */
    labels: readonly { code: string; name: string; style: CSSProperties }[];
    /** The zoom control at rest: its percentage and the minus / plus glyph paths. */
    zoom: { label: string; minus: string; plus: string };
    /** The server-rendered overlays over the country (the pin and the tooltip). */
    children: ReactNode;
}

function ZoomGlyph({ d }: { d: string }) {
    return (
        <svg viewBox="0 0 24 24" data-g="" className={ZOOM_GLYPH}>
            <path d={d} />
        </svg>
    );
}

/**
 * Chapter 4's map well and its island: the server HTML holds only an empty box of the map's aspect
 * ratio and the overlays it is handed (pin, tooltip). Once the box comes within 600px of the
 * viewport, the 31 province paths are fetched from `public/data/iran-provinces.json` (≤ 12 KB gzip)
 * and drawn in one `<svg>`, together with the ranked provinces' names and the admin's zoom control
 * (both shown from 1024 up, `map.css`). The paths, names and control stay out of the page's HTML
 * (the HTML budget, `AGENTS.md` "Budgets"); the names fade in with the fill anyway, so they arrive
 * with the country they label. Each path carries its ramp step and fill rank; the colours and the
 * staggered fill are `map.css`, read from the shot's `data-seen`, so a map that arrives after the
 * script started simply shows the state reached.
 */
export function MapCanvas({ fills, viewBox, labels, zoom, children }: MapCanvasProps) {
    const box = useRef<HTMLDivElement>(null);
    const [geometry, setGeometry] = useState<Geometry | null>(null);
    const [, , width = 1, height = 1] = viewBox.split(" ").map(Number);

    useEffect(() => {
        const element = box.current;
        if (element === null) return;
        let cancelled = false;
        const observer = new IntersectionObserver(
            (entries) => {
                if (!entries.some((entry) => entry.isIntersecting)) return;
                observer.disconnect();
                fetch(GEOMETRY_URL)
                    .then((response) => (response.ok ? (response.json() as Promise<Geometry>) : null))
                    .then((data) => {
                        if (!cancelled && data !== null) setGeometry(data);
                    })
                    .catch(() => undefined);
            },
            { rootMargin: PREFETCH_MARGIN },
        );
        observer.observe(element);
        return () => {
            cancelled = true;
            observer.disconnect();
        };
    }, []);

    return (
        <div className="map-area relative">
            <div ref={box} className="map-box relative" style={{ aspectRatio: `${width} / ${height}` }}>
                <div className="map-canvas">
                    {geometry === null ? null : (
                        <svg viewBox={viewBox} aria-hidden="true">
                            {geometry.provinces.map((province) => {
                                const fill = fills[province.id];
                                return (
                                    <path
                                        key={province.id}
                                        d={province.d}
                                        data-step={fill?.step ?? 0}
                                        style={fill === undefined ? undefined : ({ "--i": fill.rank } as CSSProperties)}
                                    />
                                );
                            })}
                        </svg>
                    )}
                </div>
                {geometry === null
                    ? null
                    : labels.map((label) => (
                          <span key={label.code} className="map-label" style={label.style}>
                              {label.name}
                          </span>
                      ))}
                {children}
            </div>
            {geometry === null ? null : (
                <span className="map-zoom absolute end-2 top-2 flex h-9 items-center gap-1 rounded-md border border-border bg-background p-1 text-muted-foreground">
                    <ZoomGlyph d={zoom.minus} />
                    <span className="px-2 text-micro tabular-nums">{zoom.label}</span>
                    <ZoomGlyph d={zoom.plus} />
                </span>
            )}
        </div>
    );
}
