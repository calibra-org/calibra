import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { CouponEditor } from "#/views/coupons/detail/coupon-editor";

interface PageProps {
    params: Promise<{ locale: string; id: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
    const { locale, id } = await params;
    const t = await getTranslations({ locale, namespace: "Coupons.editor" });
    return { title: t("titleEdit", { code: `#${id}` }) };
}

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
