import { redirect } from "#/lib/i18n/navigation";
import { routes } from "#/lib/routes";

export default async function TaxIndex({ params }: { params: Promise<{ locale: string; shop: string }> }) {
    const { locale, shop } = await params;
    redirect({ href: routes.tax.classes.generate(), locale, shop });
}
