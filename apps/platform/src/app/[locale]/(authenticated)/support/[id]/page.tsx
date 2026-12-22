import { setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";

import { requireSession } from "#/lib/auth";
import { ClientMessages } from "#/lib/i18n/client-messages";
import { tabMetadata } from "#/lib/tab/metadata";
import { SupportTicketView } from "#/views/support/ticket";

export const generateMetadata = tabMetadata("ticket");

export default async function SupportTicketPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
    const { locale, id } = await params;
    setRequestLocale(locale);
    if (!/^[1-9]\d{0,17}$/.test(id)) notFound();
    const session = await requireSession(locale);
    return (
        <ClientMessages namespaces={["Health", "Support"]}>
            <SupportTicketView id={Number(id)} selfId={session.userId} />
        </ClientMessages>
    );
}
