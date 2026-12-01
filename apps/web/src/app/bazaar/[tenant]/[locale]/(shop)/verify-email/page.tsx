import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

import { VerifyEmailView } from "#/templates/bazaar/views/auth";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("verifyEmail");
    return { title: t("title"), robots: { index: false } };
}

/**
 * `/verify-email` (bazaar): landing page of the email verification link. Outside the account gate
 * on purpose: the token alone proves ownership, whichever device opens it. The page is the cached
 * card; the token (search params, runtime data) is read inside the view's live hole.
 */
export default function VerifyEmailPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
    const token = searchParams.then((query) =>
        typeof query.token === "string" && /^[a-f0-9]{64}$/.test(query.token) ? query.token : "",
    );
    return <VerifyEmailView token={token} />;
}
