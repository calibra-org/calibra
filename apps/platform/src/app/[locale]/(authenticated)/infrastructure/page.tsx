import { setRequestLocale } from "next-intl/server";

import { InfrastructureView } from "#/views/infrastructure";

export default async function InfrastructurePage({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    return <InfrastructureView />;
}
