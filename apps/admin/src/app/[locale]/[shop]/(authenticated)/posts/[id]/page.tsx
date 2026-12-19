import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { PostEditor } from "#/views/posts/editor/post-editor";

interface PageProps {
    params: Promise<{ locale: string; id: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: "PostEditor" });
    return { title: t("metaTitle") };
}

/**
 * One post's editor. The client view loads the post (an id that is not a positive integer shows the
 * not-found state without a request); tiptap arrives lazily behind the body's placeholder.
 */
export default async function PostEditorPage({ params }: PageProps) {
    const { locale, id } = await params;
    setRequestLocale(locale);
    return (
        <ClientMessages
            namespaces={[
                "Posts",
                "PostEditor",
                "RichTextEditor",
                "LinkPicker",
                "MediaPicker",
                "ProductPicker",
                "Sortable",
                "Marketing.schedule",
                "Pages.references",
            ]}
        >
            <PostEditor id={/^[1-9]\d{0,17}$/.test(id) ? Number(id) : 0} />
        </ClientMessages>
    );
}
