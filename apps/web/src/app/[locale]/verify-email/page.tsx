import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { VerifyEmail } from "#/components/account/verify-email";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("verifyEmail");
    return { title: t("title"), robots: { index: false } };
}

/**
 * Landing page of the email verification link. Outside the account layout on purpose: the link may
 * be opened on a device where the shopper isn't signed in — the token alone proves ownership.
 */
export default async function VerifyEmailPage({
    params,
    searchParams,
}: {
    params: Promise<{ locale: string }>;
    searchParams: Promise<{ token?: string }>;
}) {
    const [{ locale }, query] = await Promise.all([params, searchParams]);
    setRequestLocale(locale);
    const t = await getTranslations("verifyEmail");
    const token = typeof query.token === "string" && /^[a-f0-9]{64}$/.test(query.token) ? query.token : "";
    return (
        <div className="mx-auto max-w-md rounded-xl border border-border bg-surface p-6 sm:p-8">
            <h1 className="mb-5 text-center text-xl font-extrabold text-foreground">{t("title")}</h1>
            <VerifyEmail token={token} />
        </div>
    );
}
