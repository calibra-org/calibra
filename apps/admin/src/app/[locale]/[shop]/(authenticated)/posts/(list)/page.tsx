import { setRequestLocale } from "next-intl/server";

import { tabMetadata } from "#/lib/tab/metadata";

import { PostsScreen } from "./screen";

interface PageProps {
    params: Promise<{ locale: string }>;
}

export const generateMetadata = tabMetadata("posts");

/** Blog → Posts: server shell for the client list (header, tabs, table, pinned order). */
export default async function PostsPage({ params }: PageProps) {
    const { locale } = await params;
    setRequestLocale(locale);
    return <PostsScreen />;
}
