import type { Metadata } from "next";

import { ArchiveRoute, archiveRouteMetadata } from "#/templates/bazaar/views/blog-archive-route";

type Params = Promise<{ locale: string; id: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
    return archiveRouteMetadata("tag", await params);
}

/** `/blog/tag/{slug}` (bazaar), reached through the proxy's rewrite to the tag id: its first page of posts. */
export default async function BlogTagPage({ params }: { params: Params }) {
    return <ArchiveRoute kind="tag" params={await params} />;
}
