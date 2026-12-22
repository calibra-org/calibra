import { setRequestLocale } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { tabMetadata } from "#/lib/tab/metadata";
import { TicketThread } from "#/views/support/thread/ticket-thread";

interface PageProps {
    params: Promise<{ locale: string; id: string }>;
}

export const generateMetadata = tabMetadata("ticket");

/** One support ticket's thread (`docs/support.md` §2 "Thread"); live through the admin proxy. */
export default async function SupportTicketPage({ params }: PageProps) {
    const { locale, id } = await params;
    setRequestLocale(locale);
    return (
        <ClientMessages namespaces={["Support", "RichTextEditor"]}>
            <TicketThread id={Number(id)} />
        </ClientMessages>
    );
}
