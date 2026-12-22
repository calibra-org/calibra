import { setRequestLocale } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { tabMetadata } from "#/lib/tab/metadata";
import { NewTicketPage } from "#/views/support/new/new-ticket-page";

interface PageProps {
    params: Promise<{ locale: string }>;
}

export const generateMetadata = tabMetadata("ticketNew");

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
