import type { StorefrontPost } from "#/lib/data";

import { PostImage } from "./body/post-image";

/**
 * A post's cover above its body: the largest picture of the page, so it loads first (`priority`).
 * Capped in height and letterboxed on the muted ground, so a tall picture (a product shot) never
 * pushes the body below the fold.
 */
export function PostCover({ cover }: { cover: NonNullable<StorefrontPost["cover"]> }) {
    return (
        <figure className="mx-auto w-full max-w-4xl overflow-hidden rounded-card bg-muted">
            <PostImage
                src={cover.url}
                alt={cover.alt ?? ""}
                width={cover.width}
                height={cover.height}
                sizes="(min-width: 1024px) 56rem, 100vw"
                priority
                className="max-h-[min(70svh,32rem)] object-contain"
            />
        </figure>
    );
}
