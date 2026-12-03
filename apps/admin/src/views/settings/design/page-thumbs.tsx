import type { CSSProperties, ReactNode } from "react";

import { cn } from "#/lib/utils";

/**
 * Small wireframes of the storefront's page types for the Shop design page's tiles: the same paper,
 * shade and line tokens as the empty-state drawings (`--illo-*`, so both themes work), with the
 * shop's own brand colour on the parts it paints (hero, buy button, active filter), so the tiles
 * read as this shop rather than a generic template. Decorative (`aria-hidden`); the tile's text
 * carries the meaning.
 */
export type PageThumbKind = "home" | "product" | "listing" | "content";

const SHADE = "fill-illo-shade";

function Frame({ brand, children }: { brand: string | null; children: ReactNode }) {
    const style: CSSProperties | undefined = brand ? { color: brand } : undefined;
    return (
        <svg
            viewBox="0 0 160 100"
            className={cn("h-auto w-full rtl:-scale-x-100", brand ? null : "text-illo-accent")}
            style={style}
            aria-hidden="true"
            focusable="false"
        >
            <rect x="0" y="0" width="160" height="100" rx="6" className="fill-illo-paper" />
            <rect x="8" y="7" width="22" height="5" rx="2" fill="currentColor" />
            <rect x="96" y="7" width="56" height="5" rx="2.5" className={SHADE} />
            {children}
        </svg>
    );
}

function Home() {
    return (
        <>
            <rect x="8" y="18" width="144" height="34" rx="4" fill="currentColor" opacity="0.85" />
            <rect x="16" y="28" width="46" height="5" rx="2" className="fill-illo-paper" />
            <rect x="16" y="37" width="28" height="4" rx="2" className="fill-illo-paper" opacity="0.7" />
            {[8, 45, 82, 119].map((x) => (
                <g key={x}>
                    <rect x={x} y="58" width="33" height="24" rx="3" className={SHADE} />
                    <rect x={x} y="85" width="24" height="3.5" rx="1.75" className={SHADE} />
                </g>
            ))}
        </>
    );
}

function Product() {
    return (
        <>
            <rect x="8" y="18" width="70" height="66" rx="4" className={SHADE} />
            <rect x="86" y="20" width="58" height="5" rx="2" className={SHADE} />
            <rect x="86" y="29" width="40" height="4" rx="2" className={SHADE} opacity="0.7" />
            <rect x="86" y="42" width="30" height="6" rx="2" className={SHADE} />
            <rect x="86" y="70" width="66" height="12" rx="3" fill="currentColor" />
        </>
    );
}

function Listing() {
    return (
        <>
            <rect x="8" y="18" width="34" height="66" rx="4" className={SHADE} opacity="0.6" />
            <rect x="13" y="24" width="20" height="4" rx="2" fill="currentColor" />
            <rect x="13" y="32" width="24" height="3.5" rx="1.75" className={SHADE} />
            <rect x="13" y="39" width="18" height="3.5" rx="1.75" className={SHADE} />
            {[50, 84, 118].flatMap((x) =>
                [18, 52].map((y) => <rect key={`${x}-${y}`} x={x} y={y} width="30" height="30" rx="3" className={SHADE} />),
            )}
        </>
    );
}

function Content() {
    return (
        <>
            <rect x="34" y="20" width="92" height="7" rx="3" fill="currentColor" />
            {[34, 41, 48, 55].map((y, i) => (
                <rect key={y} x="34" y={y} width={i === 3 ? 60 : 92} height="3.5" rx="1.75" className={SHADE} />
            ))}
            <rect x="34" y="66" width="92" height="16" rx="3" className={SHADE} opacity="0.6" />
        </>
    );
}

const BODIES: Record<PageThumbKind, () => ReactNode> = { home: Home, product: Product, listing: Listing, content: Content };

export function PageThumb({ kind, brand }: { kind: PageThumbKind; brand: string | null }) {
    const Body = BODIES[kind];
    return (
        <Frame brand={brand}>
            <Body />
        </Frame>
    );
}
