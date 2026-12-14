import type { Metadata } from "next";

import { DefaultArchiveRoute, defaultArchiveMetadata } from "#/components/blog/archive-route";

type Params = Promise<{ locale: string; id: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
    return defaultArchiveMetadata("category", await params);
}

/** `/blog/category/{slug}` on the default template (the proxy rewrites the slug to the id): its first page. */
export default async function BlogCategoryPage({ params }: { params: Params }) {
    return <DefaultArchiveRoute kind="category" params={await params} />;
}
