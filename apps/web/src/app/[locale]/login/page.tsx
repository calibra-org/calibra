import { KeyRound } from "lucide-react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { OtpForm } from "#/components/auth/otp-form";
import { getMe } from "#/lib/data";
import { devSmsInboxUrl } from "#/lib/dev";
import { redirect } from "#/lib/i18n/navigation";
import { safeNext } from "#/lib/safe-next";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("auth");
    return { title: t("title"), robots: { index: false } };
}

/** Phone OTP sign-in / sign-up. Already signed in → straight to `next`. */
export default async function LoginPage({
    params,
    searchParams,
}: {
    params: Promise<{ locale: string }>;
    searchParams: Promise<{ next?: string | string[] }>;
}) {
    const [{ locale }, query] = await Promise.all([params, searchParams]);
    setRequestLocale(locale);
    const next = safeNext(query.next);
    if (await getMe()) redirect({ href: next, locale });
    const t = await getTranslations("auth");
    return (
        <div className="mx-auto max-w-md py-6">
            <div className="rounded-[2rem] border border-border bg-surface p-7 shadow-(--shadow-lift) sm:p-9">
                <div className="mb-6 grid size-14 place-items-center rounded-2xl bg-accent-soft text-accent">
                    <KeyRound aria-hidden="true" className="size-7" />
                </div>
                <h1 className="text-2xl font-extrabold text-foreground">{t("title")}</h1>
                <p className="mt-2 mb-6 text-sm leading-7 text-muted-foreground">{t("subtitle")}</p>
                <OtpForm next={next} devInboxUrl={devSmsInboxUrl()} />
            </div>
        </div>
    );
}
