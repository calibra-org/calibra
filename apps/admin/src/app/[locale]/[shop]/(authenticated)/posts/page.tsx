import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { PostsList } from "#/views/posts/list/posts-list";

interface PageProps {
    params: Promise<{ locale: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: "Posts" });
    return { title: t("title") };
}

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
