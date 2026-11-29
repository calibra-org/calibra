import { useTranslations } from "next-intl";

import { Badge, type BadgeTone } from "#/components/ui/misc";

/**
 * Tone per server-computed `payment_status`. Cash on delivery is a normal, expected wait for the
 * shopper, so it reads neutral rather than as a warning; only a payment still owed online is amber.
 */
const TONE: Record<string, BadgeTone> = {
    paid: "success",
    awaiting_payment: "warning",
    awaiting_collection: "neutral",
    awaiting_transfer: "warning",
    failed: "danger",
    cancelled: "neutral",
    refunded: "neutral",
    partially_refunded: "neutral",
};

/**
 * Where the order's money stands, exactly as the API decided it — a cash-on-delivery order reads
 * «پرداخت در محل — هنگام تحویل», never "paid", until the shop confirms the collection.
 */
export function PaymentStatus({ status }: { status: string }) {
    const t = useTranslations("paymentStatus");
    return <Badge tone={TONE[status] ?? "neutral"}>{t.has(status) ? t(status) : status}</Badge>;
}
