import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { PostTagsList } from "#/views/posts/tags/post-tags-list";

interface PageProps {
    params: Promise<{ locale: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: "PostTags" });
    return { title: t("title") };
}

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
