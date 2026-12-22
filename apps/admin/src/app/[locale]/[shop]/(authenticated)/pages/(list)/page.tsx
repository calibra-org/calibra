import { setRequestLocale } from "next-intl/server";

import { tabMetadata } from "#/lib/tab/metadata";

import { PagesScreen } from "./screen";

interface PageProps {
    params: Promise<{ locale: string }>;
}

export const generateMetadata = tabMetadata("pages");

/** Online store → Pages: server shell for the client list (header, tabs, table). */
export default async function PagesPage({ params }: PageProps) {
    const { locale } = await params;
    setRequestLocale(locale);
    return <PagesScreen />;
}
