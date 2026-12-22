import { setRequestLocale } from "next-intl/server";

import { tabMetadata } from "#/lib/tab/metadata";
import { CustomersListClient } from "#/views/customers/list/customers-list";

interface PageProps {
    params: Promise<{ locale: string }>;
}

export const generateMetadata = tabMetadata("customers");

export default async function CustomersPage({ params }: PageProps) {
    const { locale } = await params;
    setRequestLocale(locale);
    return <CustomersListClient />;
}
