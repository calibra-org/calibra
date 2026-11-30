import { Package } from "#/icons";
import { cn } from "#/lib/utils";

/** A review's product thumbnail (28px), or a neutral package glyph when the product has no image. */
export function ProductThumb({ src, className }: { src: string | null; className?: string }) {
    if (src === null) {
        return (
            <span
                aria-hidden="true"
                className={cn("grid size-7 shrink-0 place-items-center rounded-md bg-muted text-muted-foreground", className)}
            >
                <Package className="size-3.5" />
            </span>
        );
    }
    return (
        // oxlint-disable-next-line nextjs/no-img-element -- media bucket URL differs per environment; a 28px thumb gains nothing from next/image
        <img src={src} alt="" loading="lazy" className={cn("size-7 shrink-0 rounded-md bg-muted object-cover", className)} />
    );
}
