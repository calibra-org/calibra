import { setRequestLocale } from "next-intl/server";

import { tabMetadata } from "#/lib/tab/metadata";

import { PostsCategoriesScreen } from "./screen";

interface PageProps {
    params: Promise<{ locale: string }>;
}

export const generateMetadata = tabMetadata("postCategories");

/** Blog → Categories: server shell for the client tree and its `posts.category` sheet. */
export default async function PostCategoriesPage({ params }: PageProps) {
    const { locale } = await params;
    setRequestLocale(locale);
    return <PostsCategoriesScreen />;
}
