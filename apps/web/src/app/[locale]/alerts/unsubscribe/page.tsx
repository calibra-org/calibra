import { BellOff } from "lucide-react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { UnsubscribeAlert } from "#/components/product/unsubscribe-alert";
import { Notice } from "#/components/ui/misc";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("alerts");
    return { title: t("unsubscribeTitle"), robots: { index: false } };
}

/** Landing page of the "stop" link in back-in-stock / price-drop messages. */
export default async function UnsubscribePage({
    params,
    searchParams,
}: {
    params: Promise<{ locale: string }>;
    searchParams: Promise<{ token?: string | string[] }>;
}) {
    const [{ locale }, query] = await Promise.all([params, searchParams]);
    setRequestLocale(locale);
    const t = await getTranslations("alerts");
    const token = typeof query.token === "string" && /^[0-9a-f]{40}$/.test(query.token) ? query.token : null;
    return (
        <div className="mx-auto max-w-md py-4 sm:py-10">
            <div className="space-y-5 rounded-2xl border border-border bg-surface p-6 shadow-lift sm:p-9">
                <div className="grid size-12 place-items-center rounded-xl bg-accent-soft text-accent-ink">
                    <BellOff aria-hidden="true" className="size-6" />
                </div>
                <h1 className="text-2xl font-extrabold text-foreground">{t("unsubscribeTitle")}</h1>
                <p className="text-sm leading-7 text-muted-foreground">{t("unsubscribeBody")}</p>
                {token ? <UnsubscribeAlert token={token} /> : <Notice tone="danger">{t("badLink")}</Notice>}
            </div>
        </div>
    );
}
