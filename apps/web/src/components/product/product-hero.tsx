"use client";

import { type ComponentProps, type ReactNode, useCallback, useState } from "react";

import { Gallery, type GalleryImage } from "#/components/product/gallery";
import { PurchasePanel } from "#/components/product/purchase-panel";

/**
 * The top of the product page: gallery beside the (server-rendered) title block and the purchase
 * panel. Lives client-side only so a picked variation can swap the gallery to its own image.
 */
export function ProductHero({
    images,
    name,
    panel,
    children,
    footer,
}: {
    images: GalleryImage[];
    name: string;
    panel: Omit<ComponentProps<typeof PurchasePanel>, "onVariationImage">;
    children: ReactNode;
    footer?: ReactNode;
}) {
    const [focus, setFocus] = useState<number | null>(null);
    const onVariationImage = useCallback((mediaId: number | null) => setFocus(mediaId), []);
    return (
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] lg:gap-12">
            <Gallery images={images} name={name} focusMediaId={focus} />
            <div className="space-y-6">
                {children}
                <div className="rounded-(--radius-card) border border-border bg-surface p-5 shadow-(--shadow-card) sm:p-6">
                    <PurchasePanel {...panel} onVariationImage={onVariationImage} />
                </div>
                {footer}
            </div>
        </div>
    );
}
