import type { ReactNode } from "react";

/**
 * Under Cache Components each dynamic segment needs one build-time value; the placeholder renders the
 * template's not-found page. The proxy rewrote the category's slug to its id after checking the signed
 * posts index, so a real request only ever names a category with an archive. Each archive page is then
 * cached per URL, tagged `posts` + `posttax`.
 */
export function generateStaticParams(): { id: string }[] {
    return [{ id: "__shell__" }];
}

export default function BlogCategoryLayout({ children }: { children: ReactNode }) {
    return children;
}
