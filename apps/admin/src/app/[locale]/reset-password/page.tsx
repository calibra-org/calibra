import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { AuthBrand } from "#/components/AuthBrand";
import { LocaleSwitch } from "#/components/LocaleSwitch";
import { ResetPasswordForm } from "#/components/ResetPasswordForm";
import { ThemeToggle } from "#/components/ThemeToggle";
import { Button } from "#/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "#/components/ui/card";
import { TriangleAlert } from "#/icons";
import { ClientMessages } from "#/lib/i18n/client-messages";
import { AccountLink as Link } from "#/lib/i18n/navigation";
import { accountRoutes } from "#/lib/routes";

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
        <ClientMessages namespaces={["ResetPassword", "Theme"]}>
            <main className="relative grid min-h-dvh place-items-center bg-background px-4 py-12">
                <div className="absolute end-4 top-4 z-10 flex items-center gap-2">
                    <ThemeToggle />
                    <LocaleSwitch />
                </div>
                <div className="flex w-full max-w-sm flex-col gap-6">
                    <AuthBrand />
                    {token ? (
                        <>
                            <Card>
                                <CardHeader className="items-center pb-4 text-center">
                                    <CardTitle className="text-heading">
                                        <h1>{isInvite ? t("inviteTitle") : t("title")}</h1>
                                    </CardTitle>
                                    <CardDescription>{isInvite ? t("inviteSubtitle") : t("subtitle")}</CardDescription>
                                </CardHeader>
                                <CardContent>
                                    <ResetPasswordForm locale={locale} token={token} />
                                </CardContent>
                            </Card>
                            <Button
                                variant="ghost"
                                size="sm"
                                className="self-center"
                                render={<Link href={accountRoutes.login.generate()} />}
                            >
                                {t("backToLogin")}
                            </Button>
                        </>
                    ) : (
                        <Card>
                            <CardContent className="flex flex-col items-center gap-3 py-2 text-center" role="alert">
                                <div className="grid size-11 place-items-center rounded-full bg-danger-subtle text-danger">
                                    <TriangleAlert className="size-5" aria-hidden="true" />
                                </div>
                                <h1 className="font-semibold text-heading">{t("invalidTitle")}</h1>
                                <p className="text-balance text-muted-foreground text-ui">{t("invalidLink")}</p>
                                <Button
                                    variant="primary"
                                    className="mt-2 w-full"
                                    render={<Link href={accountRoutes.login.generate()} />}
                                >
                                    {t("backToLogin")}
                                </Button>
                            </CardContent>
                        </Card>
                    )}
                </div>
            </main>
        </ClientMessages>
    );
}
