import { setRequestLocale } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { tabMetadata } from "#/lib/tab/metadata";
import { PostCommentsList } from "#/views/posts/comments/post-comments-list";

interface PageProps {
    params: Promise<{ locale: string }>;
}

export const generateMetadata = tabMetadata("postComments");

/** Blog → Comments: server shell for the moderation queue, its `posts.comment` sheet and the moderation dialog. */
export default async function PostCommentsPage({ params }: PageProps) {
    const { locale } = await params;
    setRequestLocale(locale);
    return (
        <ClientMessages namespaces={["PostComments"]}>
            <PostCommentsList />
        </ClientMessages>
    );
}
