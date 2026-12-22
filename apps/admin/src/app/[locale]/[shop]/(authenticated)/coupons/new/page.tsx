import { setRequestLocale } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { tabMetadata } from "#/lib/tab/metadata";
import { CouponEditor } from "#/views/coupons/detail/coupon-editor";

interface PageProps {
    params: Promise<{ locale: string }>;
}

export const generateMetadata = tabMetadata("couponNew");

/**
 * Create-mode editor — same client component as the edit page, with `id={null}` flipping the
 * form into create mode (no preload, on-save redirects to `/coupons/{newId}`).
 */
export default async function NewCouponPage({ params }: PageProps) {
    const { locale } = await params;
    setRequestLocale(locale);
    return (
        <ClientMessages namespaces={["Coupons", "ProductPicker"]}>
            <CouponEditor id={null} />
        </ClientMessages>
    );
}
