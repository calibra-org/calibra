import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { PostCreate } from "#/views/posts/editor/post-create";

interface PageProps {
    params: Promise<{ locale: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: "PostEditor" });
    return { title: t("newTitle") };
}

/** Blog → new post: creates the draft at once and replaces the address with its editor. */
export default async function NewPostPage({ params }: PageProps) {
    const { locale } = await params;
    setRequestLocale(locale);
    return (
        <ClientMessages namespaces={["Posts", "PostEditor"]}>
            <PostCreate />
        </ClientMessages>
    );
}
