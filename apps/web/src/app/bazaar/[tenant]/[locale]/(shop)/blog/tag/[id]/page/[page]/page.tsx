import type { Metadata } from "next";

import { ArchiveRoute, archiveRouteMetadata } from "#/templates/bazaar/views/blog-archive-route";

type Params = Promise<{ locale: string; id: string; page: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
    return archiveRouteMetadata("tag", await params);
}

/**
 * `/blog/tag/{slug}/page/{n}` (bazaar): a later page of the tag's posts. Page 1 is a 301 to the
 * archive and a page past the end a 404, both in the proxy.
 */
export default async function BlogTagListPage({ params }: { params: Params }) {
    return <ArchiveRoute kind="tag" params={await params} />;
}
