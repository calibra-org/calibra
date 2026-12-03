import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";

import { getReturn } from "#/lib/account-data";
import { ShopperHole } from "#/lib/live-hole";
import { routes } from "#/lib/routes";
import { AccountSkeleton } from "#/templates/bazaar/account/skeleton";
import { AccountReturnView } from "#/templates/bazaar/views/account-returns";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("returns");
    return { title: t("title"), robots: { index: false } };
}

/** `/account/returns/[id]` (bazaar): one return request. */
async function ReturnPageContent({ params }: { params: Promise<{ locale: string; id: string }> }) {
    const { locale, id } = await params;
    setRequestLocale(locale);
    const returnId = Number(id);
    if (!Number.isInteger(returnId) || returnId <= 0) notFound();
    const row = await getReturn(returnId);
    if (!row) notFound();
    return <AccountReturnView row={row} />;
}

/** The personal content streams into the cached account frame (signed-in only; a guest goes to the sign-in). */
export default function ReturnPage(props: { params: Promise<{ locale: string; id: string }> }) {
    return (
        <ShopperHole
            returnTo={props.params.then(({ id }) => routes.account.return.generate({ id }))}
            fallback={<AccountSkeleton />}
        >
            {() => <ReturnPageContent {...props} />}
        </ShopperHole>
    );
}
