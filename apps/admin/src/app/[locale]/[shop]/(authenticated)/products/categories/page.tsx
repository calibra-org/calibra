import { setRequestLocale } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { tabMetadata } from "#/lib/tab/metadata";
import { CategoriesView } from "#/views/products/categories";

interface PageProps {
    params: Promise<{ locale: string }>;
}

export const generateMetadata = tabMetadata("categories");

/**
 * Thin server shell: resolves the locale for next-intl's static optimization and renders the
 * client workbench. The category list — including product counts via the index `used_count` —
 * is fetched in the browser through the admin proxy, so the page never blocks on the API.
 */
export default async function CategoriesPage({ params }: PageProps) {
    const { locale } = await params;
    setRequestLocale(locale);
    return (
        <ClientMessages namespaces={["Categories"]}>
            <CategoriesView />
        </ClientMessages>
    );
}
