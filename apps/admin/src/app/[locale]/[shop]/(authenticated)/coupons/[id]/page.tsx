import { setRequestLocale } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { tabMetadata } from "#/lib/tab/metadata";
import { CouponEditor } from "#/views/coupons/detail/coupon-editor";

interface PageProps {
    params: Promise<{ locale: string; id: string }>;
}

export const generateMetadata = tabMetadata("coupon");

/**
 * Server shell for the coupon record page (`docs/detail-pages.md` §4.A). The form, its header save
 * and the live summary live in the client `CouponEditor`.
 */
export default async function CouponDetailPage({ params }: PageProps) {
    const { locale, id } = await params;
    setRequestLocale(locale);
    return (
        <ClientMessages namespaces={["Coupons", "ProductPicker"]}>
            <CouponEditor id={Number(id)} />
        </ClientMessages>
    );
}
