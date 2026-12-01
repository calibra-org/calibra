import { BellOff } from "lucide-react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { UnsubscribeAlert } from "#/components/product/unsubscribe-alert";
import { Notice, Skeleton } from "#/components/ui/misc";
import { LiveHole } from "#/lib/live-hole";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("alerts");
    return { title: t("unsubscribeTitle"), robots: { index: false } };
}

type Query = Promise<{ token?: string | string[] }>;

/**
 * Landing page of the "stop" link in back-in-stock / price-drop messages. The card renders without
 * request data; the link's token (search params) is read in a live hole.
 */
export default async function UnsubscribePage({
    params,
    searchParams,
}: {
    params: Promise<{ locale: string }>;
    searchParams: Query;
}) {
    const { locale } = await params;
    setRequestLocale(locale);
    const t = await getTranslations("alerts");
    return (
        <div className="mx-auto max-w-md py-4 sm:py-10">
            <div className="space-y-5 rounded-2xl border border-border bg-surface p-6 shadow-lift sm:p-9">
                <div className="grid size-12 place-items-center rounded-xl bg-accent-soft text-accent-ink">
                    <BellOff aria-hidden="true" className="size-6" />
                </div>
                <h1 className="text-2xl font-extrabold text-foreground">{t("unsubscribeTitle")}</h1>
                <p className="text-sm leading-7 text-muted-foreground">{t("unsubscribeBody")}</p>
                <LiveHole fallback={<Skeleton className="h-11 w-full" />}>
                    <UnsubscribeHole searchParams={searchParams} />
                </LiveHole>
            </div>
        </div>
    );
}

async function UnsubscribeHole({ searchParams }: { searchParams: Query }) {
    const [query, t] = await Promise.all([searchParams, getTranslations("alerts")]);
    const token = typeof query.token === "string" && /^[0-9a-f]{40}$/.test(query.token) ? query.token : null;
    return token ? <UnsubscribeAlert token={token} /> : <Notice tone="danger">{t("badLink")}</Notice>;
}
