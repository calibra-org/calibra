import { cn } from "@calibra/shared";
import { ImageOff } from "lucide-react";
import Image from "next/image";

/**
 * A product image from the shop's media bucket, through `next/image` (resized + lazy by default).
 * Renders a neutral placeholder when the product has no image. The bucket host must be in
 * `images.remotePatterns` (`NEXT_PUBLIC_MEDIA_URL` in production; `localhost` in the spin).
 */
export function ProductImage({
    src,
    alt,
    sizes,
    priority = false,
    className,
}: {
    src: string | null | undefined;
    alt: string;
    sizes: string;
    priority?: boolean;
    className?: string;
}) {
    if (!src) {
        return (
            <div className={cn("grid size-full place-items-center bg-muted text-muted-foreground", className)}>
                <ImageOff aria-hidden="true" className="size-8 opacity-60" />
                <span className="sr-only">{alt}</span>
            </div>
        );
    }
    return <Image src={src} alt={alt} fill sizes={sizes} priority={priority} className={cn("object-cover", className)} />;
}
