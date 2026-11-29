import { cn } from "@calibra/shared";
import { ImageOff } from "lucide-react";
import Image from "next/image";

/**
 * A product image from the shop's media bucket, through `next/image` (resized + lazy by default).
 *
 * Product shots are usually photographed on white, so by default the image is `contain`ed with a
 * little breathing room and — in light mode — multiplied onto the recessed tile behind it, which
 * dissolves the photo's white backdrop into the tile so every card reads as one consistent surface.
 * Dark mode drops the blend (it would muddy the photo) and rounds the image instead. `cover` is for
 * imagery that should bleed to the edges (hero tiles). Renders a quiet placeholder when there is no
 * image.
 */
export function ProductImage({
    src,
    alt,
    sizes,
    priority = false,
    fit = "contain",
    className,
}: {
    src: string | null | undefined;
    alt: string;
    sizes: string;
    priority?: boolean;
    fit?: "contain" | "cover";
    className?: string;
}) {
    if (!src) {
        return (
            <div className={cn("grid size-full place-items-center text-muted-foreground", className)}>
                <ImageOff aria-hidden="true" className="size-7 opacity-50" />
                <span className="sr-only">{alt}</span>
            </div>
        );
    }
    return (
        <Image
            src={src}
            alt={alt}
            fill
            sizes={sizes}
            loading={priority ? "eager" : "lazy"}
            fetchPriority={priority ? "high" : undefined}
            className={cn(
                fit === "contain"
                    ? "object-contain p-[7%] mix-blend-multiply dark:mix-blend-normal dark:rounded-[inherit]"
                    : "object-cover",
                className,
            )}
        />
    );
}
