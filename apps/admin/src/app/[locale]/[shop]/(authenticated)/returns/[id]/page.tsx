import { setRequestLocale } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { tabMetadata } from "#/lib/tab/metadata";
import { ReturnDetail } from "#/views/returns/return-detail";

interface PageProps {
    params: Promise<{ locale: string; id: string }>;
}

export const generateMetadata = tabMetadata("return");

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
