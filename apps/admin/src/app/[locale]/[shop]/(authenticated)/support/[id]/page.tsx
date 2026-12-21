import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { TicketThread } from "#/views/support/thread/ticket-thread";

interface PageProps {
    params: Promise<{ locale: string; id: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: "Support.thread" });
    return { title: t("pageTitle") };
}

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
