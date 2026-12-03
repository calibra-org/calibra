"use client";

import { BellRing, Download, TrendingDown, Trash2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";

import { downloadUrl } from "#/actions/account";
import { cancelAlert } from "#/actions/alerts";
import { clearRecentlyViewed } from "#/actions/recently-viewed";
import type { ProductAlert } from "#/lib/data";
import { formatDate } from "#/lib/format";
import { useRouter } from "#/lib/i18n/navigation";
import { productImageSrc } from "#/lib/product-image";
import { routes } from "#/lib/routes";
import { useActionRunner } from "#/lib/use-action";
import { cn } from "#/templates/bazaar/lib/cn";
import { ShopLink } from "#/templates/bazaar/ui/link";

import { ProductImage } from "../product/product-image";
import { Amount } from "../ui/amount";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { FOCUS_RING } from "../ui/styles";
import type { BadgeTone } from "../ui/styles";
import { useToast } from "../ui/toast";

const ALERT_TONE: Record<string, BadgeTone> = { active: "accent", fulfilled: "success", cancelled: "neutral" };

/** The shopper's back-in-stock / price-drop alerts: product, kind (+ target price), channels, date, state, cancel. */
export function AlertList({ alerts }: { alerts: ProductAlert[] }) {
    return (
        <ul className="divide-y divide-divider rounded-tile border border-divider bg-surface">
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
    const router = useRouter();
    const [pending, startTransition] = useTransition();
    const Icon = alert.type === "back_in_stock" ? BellRing : TrendingDown;
    const product = alert.product;
    const name = product?.name ?? t("unavailableProduct");
    return (
        <li className="flex flex-wrap items-center gap-3 p-4" data-testid="alert-row">
            <ShopLink
                href={routes.product.generate({ slug: alert.product_id })}
                className={cn(
                    "relative size-16 shrink-0 overflow-hidden rounded-card border border-divider bg-surface",
                    FOCUS_RING,
                )}
            >
                <ProductImage src={productImageSrc(product)} alt={name} sizes="64px" />
            </ShopLink>
            <div className="flex min-w-0 flex-1 flex-col gap-1">
                <ShopLink
                    href={routes.product.generate({ slug: alert.product_id })}
                    className="line-clamp-2 text-body font-medium text-foreground hover:text-accent-ink"
                >
                    {name}
                </ShopLink>
                <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-body-sm text-muted-foreground">
                    <span className="inline-flex items-center gap-1">
                        <Icon aria-hidden="true" className="size-3.5" />
                        {alert.type === "back_in_stock" ? t("typeStock") : t("typePrice")}
                    </span>
                    {alert.target_price !== null ? (
                        <span>
                            · {t("below")} <Amount value={alert.target_price} />
                        </span>
                    ) : null}
                    <span>· {alert.channels.map((channel) => t(channel)).join(" + ")}</span>
                    <span>· {formatDate(alert.created_at, locale)}</span>
                </p>
            </div>
            <div className="flex items-center gap-2 max-sm:w-full max-sm:justify-end">
                <Badge tone={ALERT_TONE[alert.status] ?? "neutral"}>{t(`status.${alert.status}`)}</Badge>
                {alert.status === "active" ? (
                    <Button
                        size="sm"
                        variant="danger-ghost"
                        loading={pending}
                        onClick={() =>
                            startTransition(async () => {
                                const result = await run(() => cancelAlert(alert.id));
                                if (result.ok) router.refresh();
                                else toast({ tone: "error", title: result.error });
                            })
                        }
                    >
                        {t("cancel")}
                    </Button>
                ) : null}
            </div>
        </li>
    );
}

/** "Clear all" for the viewing history. */
export function ClearHistoryButton() {
    const t = useTranslations("recent");
    const run = useActionRunner();
    const toast = useToast();
    const router = useRouter();
    const [pending, startTransition] = useTransition();
    return (
        <Button
            variant="outline"
            size="sm"
            loading={pending}
            iconStart={<Trash2 aria-hidden="true" className="size-4" />}
            onClick={() =>
                startTransition(async () => {
                    const result = await run(() => clearRecentlyViewed());
                    toast(result.ok ? { tone: "info", title: t("cleared") } : { tone: "error", title: result.error });
                    if (result.ok) router.refresh();
                })
            }
        >
            {t("clearAll")}
        </Button>
    );
}

/** Fetches a fresh short-lived signed URL and opens it — links are never baked into the page. */
export function DownloadButton({ id }: { id: string }) {
    const t = useTranslations("account");
    const run = useActionRunner();
    const [pending, startTransition] = useTransition();
    const [error, setError] = useState<string | null>(null);
    return (
        <div className="flex flex-col items-end gap-1">
            <Button
                size="sm"
                loading={pending}
                iconStart={<Download aria-hidden="true" className="size-4" />}
                onClick={() =>
                    startTransition(async () => {
                        const result = await run(() => downloadUrl(id));
                        if (result.ok) window.location.assign(result.data);
                        else setError(result.error);
                    })
                }
            >
                {t("download")}
            </Button>
            {error ? (
                <span role="alert" className="text-body-sm text-danger-ink">
                    {error}
                </span>
            ) : null}
        </div>
    );
}
