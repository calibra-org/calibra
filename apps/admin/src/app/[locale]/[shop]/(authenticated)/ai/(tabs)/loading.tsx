"use client";

import { usePathname } from "#/lib/i18n/navigation";
import { AiSectionBodySkeleton, aiSectionFor } from "#/views/ai/ai-section-chrome";

/**
 * Shown on a tab click while the tab streams in; also the boundary the router prefetches up to.
 * `loading.tsx` never wraps its own segment's `layout.tsx`, which holds the section header and the
 * tabs, so only the content skeletons, in the shape of the tab being opened.
 */
export default function Loading() {
    return <AiSectionBodySkeleton section={aiSectionFor(usePathname())} />;
}
