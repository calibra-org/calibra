import { setRequestLocale } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { tabMetadata } from "#/lib/tab/metadata";
import { PostCategoriesView } from "#/views/posts/categories/post-categories-view";

interface PageProps {
    params: Promise<{ locale: string }>;
}

export const generateMetadata = tabMetadata("postCategories");

/** Blog → Categories: server shell for the client tree and its `posts.category` sheet. */
export default async function PostCategoriesPage({ params }: PageProps) {
    const { locale } = await params;
    setRequestLocale(locale);
    return (
        <ClientMessages namespaces={["PostCategories"]}>
            <PostCategoriesView />
        </ClientMessages>
    );
}
