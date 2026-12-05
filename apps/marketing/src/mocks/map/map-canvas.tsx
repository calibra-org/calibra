"use client";

import { type CSSProperties, useEffect, useRef, useState } from "react";

/** The simplified province geometry (`scripts/simplify-iran-map.mjs`), a same-origin static file. */
const GEOMETRY_URL = "/data/iran-provinces.json";

/** Fetch the geometry once the map is this close to the viewport (PLAN §3.1 row 8: within 600px). */
const PREFETCH_MARGIN = "600px";

interface Geometry {
    viewBox: string;
    provinces: { id: string; d: string }[];
}

interface MapCanvasProps {
    /** Each province with orders: its ramp step (1–5) and fill rank; the rest stay `--map-zero`. */
    fills: Readonly<Record<string, { step: number; rank: number }>>;
    viewBox: string;
}

/**
 * Chapter 4's map island: an empty box of the map's aspect ratio in the server HTML, then, once it
 * comes within 600px of the viewport, the 31 province paths fetched from
 * `public/data/iran-provinces.json` (≤ 12 KB gzip) and drawn in one `<svg>`. The paths stay out of
 * the page's HTML and JavaScript. Each path carries its ramp step and fill rank; the colours and the
 * staggered fill are `map.css`, read from the shot's `data-seen`, so a map that arrives after the
 * script started simply shows the state reached. No strings, no data beyond the fills it is handed.
 */
export function MapCanvas({ fills, viewBox }: MapCanvasProps) {
    const box = useRef<HTMLDivElement>(null);
    const [geometry, setGeometry] = useState<Geometry | null>(null);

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
        <div ref={box} className="map-canvas">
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
    );
}
