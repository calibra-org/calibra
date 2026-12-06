import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { AttributeTermsView } from "#/views/products/attributes/terms";

interface PageProps {
    params: Promise<{ locale: string; id: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: "AttributeTerms" });
    return { title: t("title") };
}

/**
 * Thin server shell for `/products/attributes/{id}`. Forwards only the numeric route param; the
 * client view resolves the attribute and its terms through the admin proxy. A non-numeric id 404s
 * here, because the client queries stay disabled for it and would otherwise skeleton forever.
 */
export default async function AttributeTermsPage({ params }: PageProps) {
    const { locale, id } = await params;
    setRequestLocale(locale);
    const attributeId = Number(id);
    if (!Number.isInteger(attributeId) || attributeId <= 0) notFound();
    return (
        <ClientMessages namespaces={["AttributeTerms", "Attributes"]}>
            <AttributeTermsView attributeId={attributeId} />
        </ClientMessages>
    );
}
