import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { AuthBrand } from "#/components/AuthBrand";
import { ForgotPasswordForm } from "#/components/ForgotPasswordForm";
import { LocaleSwitch } from "#/components/LocaleSwitch";
import { ThemeToggle } from "#/components/ThemeToggle";
import { Button } from "#/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "#/components/ui/card";
import { ClientMessages } from "#/lib/i18n/client-messages";
import { AccountLink as Link } from "#/lib/i18n/navigation";
import { accountRoutes } from "#/lib/routes";

interface PageProps {
    params: Promise<{ locale: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: "ForgotPassword" });
    return { title: t("title") };
}

/**
 * Public "forgot password" page linked from the login card. It requests a reset email; the link in
 * that email lands on `/reset-password?token=…`, which already handles owner invites too.
 */
export default async function ForgotPasswordPage({ params }: PageProps) {
    const { locale } = await params;
    setRequestLocale(locale);
    const t = await getTranslations("ForgotPassword");

    return (
        <ClientMessages namespaces={["ForgotPassword", "Theme"]}>
            <main className="relative grid min-h-dvh place-items-center bg-background px-4 py-12">
                <div className="absolute end-4 top-4 z-10 flex items-center gap-2">
                    <ThemeToggle />
                    <LocaleSwitch />
                </div>
                <div className="flex w-full max-w-sm flex-col gap-6">
                    <AuthBrand />
                    <Card>
                        <CardHeader className="items-center pb-4 text-center">
                            <CardTitle className="text-heading">
                                {/** The page's one heading (preflight resets h1 to the card title's size). */}
                                <h1>{t("title")}</h1>
                            </CardTitle>
                            <CardDescription>{t("subtitle")}</CardDescription>
                        </CardHeader>
                        <CardContent>
                            <ForgotPasswordForm locale={locale} />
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
                </div>
            </main>
        </ClientMessages>
    );
}
