import type { Metadata } from "next";

import { DefaultArchiveRoute, defaultArchiveMetadata } from "#/components/blog/archive-route";

type Params = Promise<{ locale: string; id: string; page: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
    return defaultArchiveMetadata("category", await params);
}

/** `/blog/category/{slug}/page/{n}` on the default template (the proxy 301s page 1 and 404s pages past the end). */
export default async function BlogCategoryListPage({ params }: { params: Params }) {
    return <DefaultArchiveRoute kind="category" params={await params} />;
}
