import { coverRatio } from "#/lib/blog/cover";
import type { StorefrontPost } from "#/lib/data";

import { PostImage } from "./body/post-image";

/**
 * A post's cover: the page's largest picture, so it loads first (`priority`). Cropped to fill
 * (16:9, or the picture's own wider ratio up to 21:9), full bleed on phones and a rounded banner from
 * `sm`, centred on the reading axis but wider than the text.
 */
export function PostCover({ cover }: { cover: NonNullable<StorefrontPost["cover"]> }) {
    return (
        <figure
            className="relative -mx-4 overflow-hidden bg-muted media-shimmer sm:mx-0 sm:rounded-banner"
            style={{ aspectRatio: String(coverRatio(cover.width, cover.height)) }}
        >
            <PostImage
                src={cover.url}
                alt={cover.alt ?? ""}
                width={cover.width}
                height={cover.height}
                sizes="(min-width: 1280px) 64rem, 100vw"
                priority
                className="absolute inset-0 size-full object-cover"
            />
        </figure>
    );
}
