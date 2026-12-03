"use client";

import { BellRing, TrendingDown } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useTransition } from "react";

import { cancelAlert } from "#/actions/alerts";
import { Price } from "#/components/money";
import { ProductImage } from "#/components/product/product-image";
import { Button } from "#/components/ui/button";
import { Badge, type Tone } from "#/components/ui/misc";
import { useToast } from "#/components/ui/toast";
import type { ProductAlert } from "#/lib/data";
import { formatDate } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { productImageSrc } from "#/lib/product-image";
import { routes } from "#/lib/routes";
import { useActionRunner } from "#/lib/use-action";

const STATUS_TONE: Record<string, Tone> = { active: "accent", fulfilled: "success", cancelled: "neutral" };

/** The shopper's back-in-stock / price-drop alerts: what, how (SMS / email), state, and cancel. */
export function AlertList({ alerts }: { alerts: ProductAlert[] }) {
    return (
        <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface">
            {alerts.map((alert) => (
                <AlertRow key={alert.id} alert={alert} />
            ))}
        </ul>
    );
}

function AlertRow({ alert }: { alert: ProductAlert }) {
    const t = useTranslations("alerts");
    const locale = useLocale();
    const run = useActionRunner();
    const toast = useToast();
    const [pending, startTransition] = useTransition();
    const Icon = alert.type === "back_in_stock" ? BellRing : TrendingDown;
    const product = alert.product;
    return (
        <li className="flex flex-wrap items-center gap-4 p-4 sm:p-5" data-testid="alert-row">
            <Link
                href={routes.product.generate({ slug: alert.product_id })}
                className="relative size-16 shrink-0 overflow-hidden rounded-lg bg-muted"
            >
                <ProductImage src={productImageSrc(product)} alt={product?.name ?? ""} sizes="64px" />
            </Link>
            <div className="min-w-0 flex-1 space-y-1 text-sm">
                <Link
                    href={routes.product.generate({ slug: alert.product_id })}
                    className="line-clamp-1 font-semibold text-foreground hover:text-accent-ink"
                >
                    {product?.name ?? t("unavailableProduct")}
                </Link>
                <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <Icon aria-hidden="true" className="size-3.5" />
                    {alert.type === "back_in_stock" ? t("typeStock") : t("typePrice")}
                    {alert.target_price !== null ? (
                        <span>
                            · {t("below")} <Price value={alert.target_price} />
                        </span>
                    ) : null}
                    <span>· {alert.channels.map((channel) => t(channel)).join(" + ")}</span>
                    <span>· {formatDate(alert.created_at, locale)}</span>
                </p>
            </div>
            <Badge tone={STATUS_TONE[alert.status] ?? "neutral"}>{t(`status.${alert.status}`)}</Badge>
            {alert.status === "active" ? (
                <Button
                    size="sm"
                    variant="ghost"
                    loading={pending}
                    onClick={() =>
                        startTransition(async () => {
                            const result = await run(() => cancelAlert(alert.id));
                            if (!result.ok) toast({ tone: "error", title: result.error });
                        })
                    }
                >
                    {t("cancel")}
                </Button>
            ) : null}
        </li>
    );
}
