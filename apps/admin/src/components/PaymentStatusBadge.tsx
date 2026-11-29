import { useTranslations } from "next-intl";

import { StatusBadge } from "#/components/StatusBadge";
import { type OrderPaymentStatus, paymentStatusTone } from "#/lib/payment-status";

interface PaymentStatusBadgeProps {
    status: OrderPaymentStatus;
    /** `short` drops the payment-method hint (e.g. «(پرداخت در محل)») for dense table cells. */
    variant?: "full" | "short";
}

/** The order's server-computed payment status as a tone-coloured pill. Used on every order surface. */
export function PaymentStatusBadge({ status, variant = "full" }: PaymentStatusBadgeProps) {
    const t = useTranslations("PaymentStatus");
    return (
        <StatusBadge tone={paymentStatusTone(status)}>
            {variant === "short" ? t(`short.${status}`) : t(`label.${status}`)}
        </StatusBadge>
    );
}
