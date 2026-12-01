import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { VerifyEmail } from "#/components/account/verify-email";
import { Skeleton } from "#/components/ui/misc";
import { LiveHole } from "#/lib/live-hole";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("verifyEmail");
    return { title: t("title"), robots: { index: false } };
}

type Query = Promise<{ token?: string }>;

/**
 * Landing page of the email verification link. Outside the account layout on purpose: the link may
 * be opened on a device where the shopper isn't signed in — the token alone proves ownership. The
 * card renders without request data; the token (search params) is read in a live hole.
 */
export default async function VerifyEmailPage({
    params,
    searchParams,
}: {
    params: Promise<{ locale: string }>;
    searchParams: Query;
}) {
    const { locale } = await params;
    setRequestLocale(locale);
    const t = await getTranslations("verifyEmail");
    return (
        <div className="mx-auto max-w-md rounded-xl border border-border bg-surface p-6 sm:p-8">
            <h1 className="mb-5 text-center text-xl font-extrabold text-foreground">{t("title")}</h1>
            <LiveHole fallback={<Skeleton className="h-11 w-full" />}>
                <VerifyEmailHole searchParams={searchParams} />
            </LiveHole>
        </div>
    );
}

async function VerifyEmailHole({ searchParams }: { searchParams: Query }) {
    const query = await searchParams;
    const token = typeof query.token === "string" && /^[a-f0-9]{64}$/.test(query.token) ? query.token : "";
    return <VerifyEmail token={token} />;
}
