import { setRequestLocale } from "next-intl/server";

import { tabMetadata } from "#/lib/tab/metadata";

import { SupportScreen } from "./screen";

interface PageProps {
    params: Promise<{ locale: string }>;
}

export const generateMetadata = tabMetadata("support");

/** The shop's support tickets (`docs/support.md` §2 "Tickets list"); the list is client-side. */
export default async function SupportPage({ params }: PageProps) {
    const { locale } = await params;
    setRequestLocale(locale);
    return <SupportScreen />;
}
