"use client";

import { CatalogueIcon } from "#/icons/lucide-catalogue";
import { cn } from "#/lib/utils";

/**
 * A lucide icon by its kebab-case name, as picked for a category. Decorative. Drawn from the
 * lazily loaded catalogue (one chunk for every icon, shared with the picker); until it arrives,
 * and for a name lucide no longer has, an empty box of the same size holds the slot.
 */
export function CategoryIconGlyph({ name, className }: { name: string; className?: string }) {
    return (
        <CatalogueIcon
            name={name}
            aria-hidden="true"
            className={cn("size-4 shrink-0", className)}
            fallback={<span aria-hidden="true" className={cn("inline-block size-4 shrink-0", className)} />}
        />
    );
}
