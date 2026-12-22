import { setRequestLocale } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { tabMetadata } from "#/lib/tab/metadata";
import { PostCreate } from "#/views/posts/editor/post-create";

interface PageProps {
    params: Promise<{ locale: string }>;
}

export const generateMetadata = tabMetadata("postNew");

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
