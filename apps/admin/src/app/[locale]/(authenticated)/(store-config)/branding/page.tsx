import type { Locale } from "@calibra/shared/i18n";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { cookies } from "next/headers";

import { PageHeader } from "#/components/PageHeader";
import { Button } from "#/components/ui/button";
import { Card, CardContent } from "#/components/ui/card";
import { ExternalLink, Palette } from "#/icons";
import { CSRF_COOKIE } from "#/lib/auth";

interface PageProps {
    params: Promise<{ locale: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
    const { locale } = await params;
    const t = await getTranslations({ locale: locale as Locale, namespace: "Branding" });
    return { title: t("title") };
}

/**
 * Where the Branding settings used to be. The shop's look (name, tagline, logo, favicon, brand
 * colour, background tone, corners, fonts) is now edited in the storefront Composer's theme panel,
 * on the live shop, with draft → publish → versions. This page only points there: "Customize shop"
 * posts to the admin launch route (CSRF value from the `admin_csrf` cookie), which mints the
 * one-time handoff and opens the editor in a new tab.
 */
export default async function BrandingMovedPage({ params }: PageProps) {
    const { locale } = await params;
    setRequestLocale(locale);
    const t = await getTranslations("Branding");
    const csrf = (await cookies()).get(CSRF_COOKIE)?.value ?? "";

    return (
        <div className="flex flex-col gap-6">
            <PageHeader title={t("title")} subtitle={t("subtitle")} />
            <Card>
                <CardContent className="flex flex-col items-start gap-4 p-6 sm:flex-row sm:items-center">
                    <span className="grid size-12 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
                        <Palette className="size-6" aria-hidden="true" />
                    </span>
                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                        <h2 className="font-semibold text-base">{t("moved.title")}</h2>
                        <p className="text-muted-foreground text-sm">{t("moved.body")}</p>
                    </div>
                    <form method="POST" action="/api/composer/launch" target="_blank">
                        <input type="hidden" name="csrf" value={csrf} />
                        <input type="hidden" name="page" value="home" />
                        <Button type="submit" data-testid="branding-customize-shop">
                            {t("moved.action")}
                            <ExternalLink className="size-4 rtl:-scale-x-100" aria-hidden="true" />
                        </Button>
                    </form>
                </CardContent>
            </Card>
        </div>
    );
}
