import type { Metadata } from "next";

import { DefaultArchiveRoute, defaultArchiveMetadata } from "#/components/blog/archive-route";

type Params = Promise<{ locale: string; id: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
    return defaultArchiveMetadata("tag", await params);
}

/** `/blog/tag/{slug}` on the default template (the proxy rewrites the slug to the id): its first page. */
export default async function BlogTagPage({ params }: { params: Params }) {
    return <DefaultArchiveRoute kind="tag" params={await params} />;
}
