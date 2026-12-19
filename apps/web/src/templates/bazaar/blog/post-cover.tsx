import { coverRatio } from "#/lib/blog/cover";
import type { StorefrontPost } from "#/lib/data";

import { cn } from "../lib/cn";

import { PostImage } from "./body/post-image";

/** Below this width-to-height ratio a cover is a product shot (square or tall), not a banner. */
const BANNER_MIN_RATIO = 1.4;

/**
 * A post's cover inside the article sheet: the page's largest picture, so it loads first
 * (`priority`). A banner-shaped picture fills a 16:9 frame (up to 21:9 when wider); a product shot,
 * square or tall, sits whole in a 2:1 frame on the white surface instead of being cropped to a
 * slice of the product. A hairline frame keeps a white shot from melting into the page.
 */
export function PostCover({ cover }: { cover: NonNullable<StorefrontPost["cover"]> }) {
    const shot =
        cover.width !== null && cover.height !== null && cover.height > 0 && cover.width / cover.height < BANNER_MIN_RATIO;
    return (
        <figure
            className={cn(
                "relative overflow-hidden rounded-card media-shimmer",
                shot ? "border border-divider bg-surface" : "bg-muted",
            )}
            style={{ aspectRatio: shot ? "2" : String(coverRatio(cover.width, cover.height)) }}
        >
            <PostImage
                src={cover.url}
                alt={cover.alt ?? ""}
                width={cover.width}
                height={cover.height}
                sizes="(min-width: 1024px) 50rem, 100vw"
                priority
                className={cn("absolute inset-0 size-full", shot ? "object-contain p-4 sm:p-6" : "object-cover")}
            />
        </figure>
    );
}
