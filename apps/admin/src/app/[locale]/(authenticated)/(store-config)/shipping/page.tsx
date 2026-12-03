import { redirect } from "#/lib/i18n/navigation";
import { routes } from "#/lib/routes";

export default async function ShippingIndex({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    redirect({ href: routes.shipping.zones.generate(), locale });
}
