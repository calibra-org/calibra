"use client";

import dynamic from "next/dynamic";

import { cn } from "#/lib/utils";

/**
 * Same box as the icon, so the slot never changes size while the icon's chunk loads (and when a
 * name cannot be loaded it simply stays empty).
 */
function GlyphPlaceholder({ className }: { className?: string }) {
    return <span aria-hidden="true" className={cn("inline-block shrink-0", className)} />;
}

/**
 * `lucide-react/dynamic` is only reached through this lazy boundary: the catalogue map (one lazy
 * import per icon) loads the first time a picked icon renders, and each icon is its own chunk.
 */
const DynamicIcon = dynamic(() => import("#/icons/dynamic").then((m) => m.DynamicIcon), {
    ssr: false,
    loading: () => <GlyphPlaceholder className="size-4" />,
});

/** A lucide icon by its kebab-case name, as picked for a category. Decorative. */
export function CategoryIconGlyph({ name, className }: { name: string; className?: string }) {
    return (
        <DynamicIcon
            name={name as never}
            aria-hidden="true"
            className={cn("size-4 shrink-0", className)}
            fallback={() => <GlyphPlaceholder className={cn("size-4", className)} />}
        />
    );
}
