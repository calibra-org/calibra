import { useTranslations } from "next-intl";

import { Badge, type BadgeTone } from "#/components/ui/misc";

const TONE: Record<string, BadgeTone> = {
    pending: "warning",
    on_hold: "warning",
    processing: "accent",
    completed: "success",
    cancelled: "neutral",
    refunded: "neutral",
    failed: "danger",
    draft: "neutral",
};

/** An order status as a coloured, translated badge. */
export function OrderStatus({ status }: { status: string }) {
    const t = useTranslations("status");
    return <Badge tone={TONE[status] ?? "neutral"}>{t.has(status) ? t(status) : status}</Badge>;
}
