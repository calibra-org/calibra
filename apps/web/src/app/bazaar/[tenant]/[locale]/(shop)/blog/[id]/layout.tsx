import type { ReactNode } from "react";

/**
 * Under Cache Components each dynamic segment needs one build-time value; the placeholder renders the
 * template's not-found page. Real posts render on their first request and are then cached per URL,
 * tagged `post:{id}`, `postrefs`, `posts` (and the catalog tags of their product blocks). The proxy
 * resolved the slug, so this route only ever sees the id of a live post.
 */
export function generateStaticParams(): { id: string }[] {
    return [{ id: "__shell__" }];
}

export default function PostLayout({ children }: { children: ReactNode }) {
    return children;
}
