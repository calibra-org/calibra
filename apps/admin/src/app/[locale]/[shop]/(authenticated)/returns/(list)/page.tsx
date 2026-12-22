import { setRequestLocale } from "next-intl/server";

import { tabMetadata } from "#/lib/tab/metadata";

import { ReturnsScreen } from "./screen";

interface PageProps {
    params: Promise<{ locale: string }>;
}

export const generateMetadata = tabMetadata("returns");

/** Server shell for the return queue; the list itself is client-side (tabs + table + search). */
export default async function ReturnsPage({ params }: PageProps) {
    const { locale } = await params;
    setRequestLocale(locale);
    return <ReturnsScreen />;
}
