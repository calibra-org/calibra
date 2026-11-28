import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { LocaleSwitch } from "#/components/LocaleSwitch";
import { ResetPasswordForm } from "#/components/ResetPasswordForm";
import { ThemeToggle } from "#/components/ThemeToggle";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "#/components/ui/card";
import { Link } from "#/lib/i18n/navigation";

interface PageProps {
    params: Promise<{ locale: string }>;
    searchParams: Promise<{ token?: string; invite?: string }>;
}

export async function generateMetadata({ params, searchParams }: PageProps): Promise<Metadata> {
    const [{ locale }, { invite }] = await Promise.all([params, searchParams]);
    const t = await getTranslations({ locale, namespace: "ResetPassword" });
    return { title: invite === "1" ? t("inviteTitle") : t("title") };
}

/**
 * Public set-password page reached from a reset email or the owner invite
 * (`?token=…&invite=1`). Outside the authenticated group, so no session is required; the tenant
 * still comes from the `Host`, which the SDK wrapper forwards.
 */
export default async function ResetPasswordPage({ params, searchParams }: PageProps) {
    const [{ locale }, { token, invite }] = await Promise.all([params, searchParams]);
    setRequestLocale(locale);
    const t = await getTranslations("ResetPassword");
    const isInvite = invite === "1";

    return (
        <main className="relative grid min-h-dvh place-items-center bg-muted/40 px-4 py-12">
            <div className="absolute end-4 top-4 z-10 flex items-center gap-2">
                <ThemeToggle />
                <LocaleSwitch />
            </div>
            <div className="flex w-full max-w-sm flex-col gap-4">
                <Card className="border-border/70 shadow-md">
                    <CardHeader className="items-center text-center">
                        <CardTitle className="text-xl">{isInvite ? t("inviteTitle") : t("title")}</CardTitle>
                        <CardDescription>{isInvite ? t("inviteSubtitle") : t("subtitle")}</CardDescription>
                    </CardHeader>
                    <CardContent>
                        {token ? (
                            <ResetPasswordForm locale={locale} token={token} />
                        ) : (
                            <p role="alert" className="text-center text-danger text-sm">
                                {t("invalidLink")}
                            </p>
                        )}
                    </CardContent>
                </Card>
                <Link href="/login" className="text-center text-muted-foreground text-xs hover:text-foreground">
                    {t("backToLogin")}
                </Link>
            </div>
        </main>
    );
}
