"use client";

import { logoUrl, providerBrand } from "@calibra/shared/provider-logos";

import { cn } from "../../ui";

/**
 * A provider's mark from the shared third-party logo registry (`@calibra/shared/provider-logos`):
 * a social network's single-colour glyph painted in the text colour, or a trust seal's artwork.
 * Local assets only; decorative (the provider's name is always written beside it).
 */
export function BrandMark({ code, className }: { code: string; className?: string }) {
    const brand = providerBrand(code);
    if (!brand?.logo) return null;
    const src = logoUrl(brand.logo);
    if (brand.style === "mono") {
        const mask = `url("${src}") center / contain no-repeat`;
        return (
            <span aria-hidden="true" className={cn("block shrink-0 bg-current", className)} style={{ mask, WebkitMask: mask }} />
        );
    }
    return (
        // oxlint-disable-next-line nextjs/no-img-element -- a bundled local logo inside the editor's fixed-size tile; next/image adds a loader for no gain
        <img src={src} alt="" aria-hidden="true" draggable={false} className={cn("shrink-0 object-contain", className)} />
    );
}
