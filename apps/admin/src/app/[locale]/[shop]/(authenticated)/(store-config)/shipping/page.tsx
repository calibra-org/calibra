import { redirect } from "#/lib/i18n/navigation";
import { routes } from "#/lib/routes";

export default async function ShippingIndex({ params }: { params: Promise<{ locale: string; shop: string }> }) {
    const { locale, shop } = await params;
    redirect({ href: routes.shipping.zones.generate(), locale, shop });
}
