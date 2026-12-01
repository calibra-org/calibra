import { KeyRound } from "lucide-react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { OtpForm } from "#/components/auth/otp-form";
import { devSmsInboxUrl } from "#/lib/dev";
import { SignedInRedirect } from "#/lib/live-hole";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("auth");
    return { title: t("title"), robots: { index: false } };
}

/**
 * Phone OTP sign-in / sign-up. The form reads its `?next=` when the code is verified, so the page
 * needs no request data; an already signed-in shopper goes straight on from a live hole.
 */
export default async function LoginPage({
    params,
    searchParams,
}: {
    params: Promise<{ locale: string }>;
    searchParams: Promise<{ next?: string | string[] }>;
}) {
    const { locale } = await params;
    setRequestLocale(locale);
    const t = await getTranslations("auth");
    return (
        <div className="mx-auto max-w-md py-4 sm:py-10">
            <div className="rounded-2xl border border-border bg-surface p-6 shadow-lift sm:p-9">
                <div className="mb-6 grid size-12 place-items-center rounded-xl bg-accent-soft text-accent-ink">
                    <KeyRound aria-hidden="true" className="size-6" />
                </div>
                <h1 className="text-2xl font-extrabold text-foreground">{t("title")}</h1>
                <p className="mt-2 mb-6 text-sm leading-7 text-muted-foreground">{t("subtitle")}</p>
                <OtpForm devInboxUrl={devSmsInboxUrl()} />
            </div>
            <SignedInRedirect searchParams={searchParams} />
        </div>
    );
}
