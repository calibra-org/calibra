import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { VerifyEmailView } from "#/templates/bazaar/views/auth";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("verifyEmail");
    return { title: t("title"), robots: { index: false } };
}

/**
 * `/verify-email` (bazaar): landing page of the email verification link. Outside the account gate
 * on purpose: the token alone proves ownership, whichever device opens it.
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
    const token = typeof query.token === "string" && /^[a-f0-9]{64}$/.test(query.token) ? query.token : "";
    return <VerifyEmailView token={token} />;
}
