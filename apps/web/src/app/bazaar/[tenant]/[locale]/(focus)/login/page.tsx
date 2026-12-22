import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

import { resolveDesign } from "#/composer/runtime/resolve-design";
import { devSmsInboxUrl } from "#/lib/dev";
import { SignedInRedirect } from "#/lib/live-hole";
import { loginLayout } from "#/templates/bazaar/auth/login-design";
import { getBazaarShell } from "#/templates/bazaar/shell/load-shell";
import { LoginView } from "#/templates/bazaar/views/auth";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("auth");
    return { title: t("title"), robots: { index: false } };
}

/**
 * `/login` (bazaar): phone OTP sign-in / sign-up, entirely in the cached shell (the form reads its
 * `?next=` when the code is verified). Already signed in → straight to `next`, from a live hole
 * (never in the Composer's canvas, where a signed-in merchant designs the page).
 */
export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
    const [{ brand }, design] = await Promise.all([getBazaarShell(), resolveDesign("bazaar")]);
    return (
        <>
            <LoginView brand={brand} layout={loginLayout(design)} devInboxUrl={devSmsInboxUrl()} />
            {design.edit ? null : <SignedInRedirect searchParams={searchParams} />}
        </>
    );
}
