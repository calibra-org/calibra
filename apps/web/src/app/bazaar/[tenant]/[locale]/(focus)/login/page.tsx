import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

import { getShopProfile } from "#/lib/data";
import { devSmsInboxUrl } from "#/lib/dev";
import { SignedInRedirect } from "#/lib/live-hole";
import { getBazaarShell } from "#/templates/bazaar/shell/load-shell";
import { LoginView } from "#/templates/bazaar/views/auth";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("auth");
    return { title: t("title"), robots: { index: false } };
}

/**
 * `/login` (bazaar): phone OTP sign-in / sign-up, entirely in the cached shell (the form reads its
 * `?next=` when the code is verified). Already signed in → straight to `next`, from a live hole.
 */
export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
    const [{ brand }, tenant] = await Promise.all([getBazaarShell(), getShopProfile()]);
    return (
        <>
            <LoginView brand={brand} layout={tenant.branding?.loginLayout ?? "split"} devInboxUrl={devSmsInboxUrl()} />
            <SignedInRedirect searchParams={searchParams} />
        </>
    );
}
