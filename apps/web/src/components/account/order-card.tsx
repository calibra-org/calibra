import { ChevronLeft, ChevronRight, ImageOff, Truck } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";
import Image from "next/image";

import { OrderStatus } from "#/components/account/order-status";
import { PaymentStatus } from "#/components/account/payment-status";
import { Price } from "#/components/money";
import type { AccountOrder } from "#/lib/account-data";
import { formatDate, formatNumber, localDigits } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { routes } from "#/lib/routes";

/** A square item thumbnail, or a quiet placeholder when the product has no image. */
export function ItemThumb({ src, alt, size = 64 }: { src: string | null; alt: string; size?: number }) {
    return (
        <span
            className="relative grid shrink-0 place-items-center overflow-hidden rounded-lg border border-border bg-muted"
            style={{ width: size, height: size }}
        >
            {src ? (
                <Image src={src} alt={alt} fill sizes={`${size}px`} className="object-contain p-1" />
            ) : (
                <ImageOff aria-hidden="true" className="size-5 text-muted-foreground" />
            )}
        </span>
    );
}

/**
 * One order in the list, Digikala-style: header (status, number, date, total, payment state), a
 * strip of item thumbnails, and the shipment tracking once shipped. The whole card opens the detail.
 */
export async function OrderCard({ order }: { order: AccountOrder }) {
    const [t, tOrder, locale] = await Promise.all([getTranslations("accountOrders"), getTranslations("order"), getLocale()]);
    const Arrow = locale === "fa" ? ChevronLeft : ChevronRight;
    const preview = order.items_preview.slice(0, 5);
    const more = order.items_preview.length > 5 ? order.items_preview.length - 5 : 0;
    return (
        <article className="overflow-hidden rounded-xl border border-border bg-surface transition hover:border-border-strong">
            <Link href={routes.account.order.generate({ id: order.id })} className="block p-4 sm:p-5">
                <div className="flex flex-wrap items-center gap-2">
                    <OrderStatus status={order.status} />
                    <PaymentStatus status={order.payment_status} />
                    <Arrow aria-hidden="true" className="ms-auto size-4.5 text-muted-foreground" />
                </div>
                <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-1.5 text-sm">
                    <div className="flex gap-1.5">
                        <dt className="text-muted-foreground">{t("orderNumber")}</dt>
                        <dd className="font-semibold text-foreground tabular-nums">{localDigits(order.order_number, locale)}</dd>
                    </div>
                    <div className="flex gap-1.5">
                        <dt className="text-muted-foreground">{t("placed")}</dt>
                        <dd className="font-semibold text-foreground">{formatDate(order.created_at, locale)}</dd>
                    </div>
                    <div className="flex gap-1.5">
                        <dt className="text-muted-foreground">{tOrder("total")}</dt>
                        <dd>
                            <Price value={order.grand_total} className="font-bold text-foreground" />
                        </dd>
                    </div>
                </dl>
                {preview.length > 0 ? (
                    <ul className="mt-4 flex flex-wrap gap-2" aria-label={t("itemsLabel", { count: order.item_count ?? 0 })}>
                        {preview.map((item) => (
                            <li key={item.id} className="relative">
                                <ItemThumb src={item.image_url} alt={item.name ?? ""} />
                                {item.quantity > 1 ? (
                                    <span className="absolute -end-1 -bottom-1 grid h-5 min-w-5 place-items-center rounded-full bg-foreground px-1 text-[0.65rem] font-bold text-background tabular-nums">
                                        {formatNumber(item.quantity, locale)}
                                    </span>
                                ) : null}
                            </li>
                        ))}
                        {more > 0 ? (
                            <li className="grid size-16 place-items-center rounded-lg border border-dashed border-border-strong text-sm font-semibold text-muted-foreground">
                                {t("more", { count: formatNumber(more, locale) })}
                            </li>
                        ) : null}
                    </ul>
                ) : null}
                {order.shipping_info?.tracking_number ? (
                    <p className="mt-4 flex items-center gap-2 rounded-lg bg-muted px-3 py-2 text-xs text-muted-foreground">
                        <Truck aria-hidden="true" className="size-4 shrink-0" />
                        {order.shipping_info.carrier ? `${order.shipping_info.carrier} · ` : ""}
                        {tOrder("trackingNumber")}:{" "}
                        <span dir="ltr" className="font-mono text-foreground">
                            {order.shipping_info.tracking_number}
                        </span>
                    </p>
                ) : null}
            </Link>
        </article>
    );
}
