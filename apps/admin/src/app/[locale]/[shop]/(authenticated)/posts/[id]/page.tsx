import { setRequestLocale } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { tabMetadata } from "#/lib/tab/metadata";
import { PostEditor } from "#/views/posts/editor/post-editor";

interface PageProps {
    params: Promise<{ locale: string; id: string }>;
}

export const generateMetadata = tabMetadata("post");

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
