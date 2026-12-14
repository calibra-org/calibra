import type { Metadata } from "next";

import { ArchiveRoute, archiveRouteMetadata } from "#/templates/bazaar/views/blog-archive-route";

type Params = Promise<{ locale: string; id: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
    return archiveRouteMetadata("category", await params);
}

/** `/blog/category/{slug}` (bazaar), reached through the proxy's rewrite to the category id: its first page of posts. */
export default async function BlogCategoryPage({ params }: { params: Params }) {
    return <ArchiveRoute kind="category" params={await params} />;
}
