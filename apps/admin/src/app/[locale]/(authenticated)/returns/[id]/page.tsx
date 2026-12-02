import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { ReturnDetail } from "#/views/returns/return-detail";

interface PageProps {
    params: Promise<{ locale: string; id: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: "Returns" });
    return { title: t("detailTitle") };
}

/** One return request — decisions happen client-side through the admin proxy. */
export default async function ReturnDetailPage({ params }: PageProps) {
    const { locale, id } = await params;
    setRequestLocale(locale);
    return (
        <ClientMessages namespaces={["Returns"]}>
            <ReturnDetail id={Number(id)} />
        </ClientMessages>
    );
}
