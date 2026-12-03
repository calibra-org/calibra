import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { CollectionEditorPage } from "#/views/marketing/collections/collection-editor";

interface PageProps {
    params: Promise<{ locale: string; id: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: "Marketing.collections" });
    return { title: t("title") };
}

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
