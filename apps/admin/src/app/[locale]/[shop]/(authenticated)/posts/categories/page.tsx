import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { PostCategoriesView } from "#/views/posts/categories/post-categories-view";

interface PageProps {
    params: Promise<{ locale: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: "PostCategories" });
    return { title: t("title") };
}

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
