import { setRequestLocale } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { tabMetadata } from "#/lib/tab/metadata";
import { TagsView } from "#/views/products/tags";

interface PageProps {
    params: Promise<{ locale: string }>;
}

export const generateMetadata = tabMetadata("tags");

/**
 * Thin server shell: resolves the locale and renders the client workbench. The tag list and its
 * product counts (index `used_count`) are fetched in the browser through the admin proxy.
 */
export default async function TagsPage({ params }: PageProps) {
    const { locale } = await params;
    setRequestLocale(locale);
    return (
        <ClientMessages namespaces={["Tags"]}>
            <TagsView />
        </ClientMessages>
    );
}
