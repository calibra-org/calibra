/**
 * The share card, `public/og/home.png`. Written by `scripts/render-og.mjs`; do not edit by hand.
 * `version` is the first 12 hex digits of the PNG's sha256, `src/lib/metadata.test.ts` checks it and
 * the size against the file.
 */
export const ogImage = {
    path: "/og/home.png",
    version: "bc769c37662c",
    width: 1200,
    height: 630,
} as const;
