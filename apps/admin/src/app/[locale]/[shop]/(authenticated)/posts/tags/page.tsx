import { setRequestLocale } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { tabMetadata } from "#/lib/tab/metadata";
import { PostTagsList } from "#/views/posts/tags/post-tags-list";

interface PageProps {
    params: Promise<{ locale: string }>;
}

export const generateMetadata = tabMetadata("postTags");

/** Blog → Tags: server shell for the client list, its `posts.tag` sheet and the merge dialog. */
export default async function PostTagsPage({ params }: PageProps) {
    const { locale } = await params;
    setRequestLocale(locale);
    return (
        <ClientMessages namespaces={["PostTags"]}>
            <PostTagsList />
        </ClientMessages>
    );
}
