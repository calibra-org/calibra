import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { ReturnsList } from "#/views/returns/returns-list";

interface PageProps {
    params: Promise<{ locale: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: "Returns" });
    return { title: t("title") };
}

/** Server shell for the return queue; the list itself is client-side (tabs + table + search). */
export default async function ReturnsPage({ params }: PageProps) {
    const { locale } = await params;
    setRequestLocale(locale);
    return (
        <ClientMessages namespaces={["Returns"]}>
            <ReturnsList />
        </ClientMessages>
    );
}
