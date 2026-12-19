import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { PostCommentsList } from "#/views/posts/comments/post-comments-list";

interface PageProps {
    params: Promise<{ locale: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: "PostComments" });
    return { title: t("title") };
}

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
