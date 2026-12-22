import { setRequestLocale } from "next-intl/server";

import { tabMetadata } from "#/lib/tab/metadata";

import { PostsCommentsScreen } from "./screen";

interface PageProps {
    params: Promise<{ locale: string }>;
}

export const generateMetadata = tabMetadata("postComments");

/** Blog → Comments: server shell for the moderation queue, its `posts.comment` sheet and the moderation dialog. */
export default async function PostCommentsPage({ params }: PageProps) {
    const { locale } = await params;
    setRequestLocale(locale);
    return <PostsCommentsScreen />;
}
