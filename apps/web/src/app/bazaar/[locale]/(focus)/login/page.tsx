import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { getMe } from "#/lib/data";
import { devSmsInboxUrl } from "#/lib/dev";
import { redirect } from "#/lib/i18n/navigation";
import { safeNext } from "#/lib/safe-next";
import { getBazaarShell } from "#/templates/bazaar/shell/load-shell";
import { LoginView } from "#/templates/bazaar/views/auth";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("auth");
    return { title: t("title"), robots: { index: false } };
}

/** `/login` (bazaar): phone OTP sign-in / sign-up. Already signed in → straight to `next`. */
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
    const { brand } = await getBazaarShell();
    return <LoginView brand={brand} next={next} devInboxUrl={devSmsInboxUrl()} />;
}
