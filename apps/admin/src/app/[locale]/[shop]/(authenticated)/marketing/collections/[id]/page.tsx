import { setRequestLocale } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { tabMetadata } from "#/lib/tab/metadata";
import { CollectionEditorPage } from "#/views/marketing/collections/collection-editor";

interface PageProps {
    params: Promise<{ locale: string; id: string }>;
}

export const generateMetadata = tabMetadata("collection");

/** `/marketing/collections/<id>` (or `new`): the collection editor. */
export default async function CollectionEditorRoute({ params }: PageProps) {
    const { locale, id } = await params;
    setRequestLocale(locale);
    const numeric = Number(id);
    return (
        <ClientMessages namespaces={["Marketing.collections", "ProductPicker"]}>
            <CollectionEditorPage id={id === "new" || !Number.isSafeInteger(numeric) ? null : numeric} />
        </ClientMessages>
    );
}
