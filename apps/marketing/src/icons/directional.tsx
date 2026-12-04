import { ArrowLeft, ArrowRight, ChevronLeft, ChevronRight, type LucideProps } from "lucide-react";

/**
 * Logical (writing-direction-aware) icon aliases, re-implemented from
 * `packages/panel-kit/src/icons/directional.tsx` because marketing never imports panel-kit. Each
 * alias renders the LTR-side-pointing lucide icon tagged `data-rtl-flip`; the `[data-rtl-flip]` rule
 * in `styles/globals.css` mirrors it under `dir="rtl"`. A «←» glyph in copy is never a substitute:
 * arrows are icons (`messages/fa.test.ts`).
 */

/** Logical "start" chevron — back / previous / collapse. */
export function ChevronStart(props: LucideProps) {
    return <ChevronLeft data-rtl-flip {...props} />;
}

/** Logical "end" chevron — forward / next / expand. */
export function ChevronEnd(props: LucideProps) {
    return <ChevronRight data-rtl-flip {...props} />;
}

/** Logical "start" arrow — back / return. */
export function ArrowStart(props: LucideProps) {
    return <ArrowLeft data-rtl-flip {...props} />;
}

/** Logical "end" arrow — forward / continue (the hero's «ببینید چطور کار می‌کند» link). */
export function ArrowEnd(props: LucideProps) {
    return <ArrowRight data-rtl-flip {...props} />;
}
