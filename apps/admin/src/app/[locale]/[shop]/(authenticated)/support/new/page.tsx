import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { NewTicketPage } from "#/views/support/new/new-ticket-page";

interface PageProps {
    params: Promise<{ locale: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: "Support.new" });
    return { title: t("title") };
}

/**
 * «تیکت جدید» (`docs/support.md` §2 "Start flow"): its own page, opened from every entry point
 * with the topic, record, failed request and origin page in the query.
 */
export default async function NewSupportTicketPage({ params }: PageProps) {
    const { locale } = await params;
    setRequestLocale(locale);
    return (
        <ClientMessages namespaces={["Support", "RichTextEditor"]}>
            <NewTicketPage />
        </ClientMessages>
    );
}
