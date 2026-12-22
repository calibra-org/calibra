import { setRequestLocale } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { tabMetadata } from "#/lib/tab/metadata";
import { ImportWizard } from "#/views/products/import/import-wizard";

interface PageProps {
    params: Promise<{ locale: string }>;
}

export const generateMetadata = tabMetadata("import");

/**
 * Entry route for the 4-step CSV product importer wizard. The page is a server component (so the
 * route is statically prerendered and the locale flows through next-intl's static optimization);
 * all wizard state lives inside the client component.
 */
export default async function ImportPage({ params }: PageProps) {
    const { locale } = await params;
    setRequestLocale(locale);
    return (
        <ClientMessages namespaces={["ProductsImport"]}>
            <ImportWizard />
        </ClientMessages>
    );
}
