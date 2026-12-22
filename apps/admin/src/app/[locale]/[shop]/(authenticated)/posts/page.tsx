import { setRequestLocale } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { tabMetadata } from "#/lib/tab/metadata";
import { PostsList } from "#/views/posts/list/posts-list";

interface PageProps {
    params: Promise<{ locale: string }>;
}

export const generateMetadata = tabMetadata("posts");

/** Blog → Posts: server shell for the client list (header, tabs, table, pinned order). */
export default async function PostsPage({ params }: PageProps) {
    const { locale } = await params;
    setRequestLocale(locale);
    return (
        <ClientMessages namespaces={["Posts", "PostEditor.preview"]}>
            <PostsList />
        </ClientMessages>
    );
}
