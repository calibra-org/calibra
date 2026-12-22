"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";

import { Skeleton } from "#/components/ui/skeleton";
import { Info, Package } from "#/icons";
import { formatNumber } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import type { DashboardSummary, DashboardTopProduct } from "#/lib/queries/dashboard";
import { routes } from "#/lib/routes";
import { cn } from "#/lib/utils";

import { DashboardCard, WidgetEmpty, WidgetError } from "./dashboard-card";

const ROWS = 5;

/**
 * «پرفروش‌ترین محصولات»: the window's best sellers by units sold — thumbnail, name, units and a bar
 * relative to the leader — and, when any of them is running low or out, a footer naming how many
 * with «بررسی موجودی», which opens the Stock report on its low-stock filter.
 */
export function TopProductsCard({
    summary,
    isError,
    onRetry,
    days,
    dimmed,
}: {
    summary: DashboardSummary | undefined;
    isError: boolean;
    onRetry: () => void;
    days: number;
    dimmed: boolean;
}) {
    const locale = useLocale() as Locale;
    const t = useTranslations("Dashboard.topProducts");
    const products = summary?.top_products;
    const lowStock = summary?.low_stock_bestsellers ?? 0;

    const body = () => {
        if (isError && summary === undefined) return <WidgetError onRetry={onRetry} className="h-[260px]" />;
        if (products === undefined) {
            return Array.from({ length: ROWS }, (_, i) => <SkeletonRow key={`skeleton-${String(i)}`} />);
        }
        if (products.length === 0) {
            return (
                <WidgetEmpty className="h-[260px]" illustration="products" intent="no-results">
                    {t("empty")}
                </WidgetEmpty>
            );
        }
        const leader = Math.max(1, ...products.map((p) => p.units));
        return products.map((product) => (
            <ProductRow key={product.product_id} product={product} share={product.units / leader} locale={locale} />
        ));
    };

    return (
        <DashboardCard
            title={t("title")}
            subtitle={t("subtitle", { days: formatNumber(summary?.range.days ?? days, locale) })}
            data-testid="dashboard-top-products"
            className={cn("transition-opacity duration-(--duration-regular)", dimmed && "opacity-60 delay-150")}
        >
            <div className="flex flex-1 flex-col gap-3.5 px-5 pt-4 pb-4">{body()}</div>
            {lowStock > 0 ? (
                <footer className="flex items-center gap-2 border-border-subtle border-t bg-inset px-5 py-3 text-meta">
                    <Info className="size-3.5 shrink-0 text-faint" aria-hidden="true" />
                    <span className="text-muted-foreground">{t("lowStock", { count: formatNumber(lowStock, locale) })}</span>
                    <Link
                        href={routes.analytics.stock.generate(undefined, { status: "lowstock" }) as never}
                        className="ms-auto shrink-0 font-medium text-link hover:underline"
                    >
                        {t("checkStock")}
                    </Link>
                </footer>
            ) : null}
        </DashboardCard>
    );
}

function ProductRow({ product, share, locale }: { product: DashboardTopProduct; share: number; locale: Locale }) {
    const t = useTranslations("Dashboard.topProducts");
    return (
        <div className="group/product relative flex items-center gap-3">
            <span className="grid size-9 shrink-0 place-items-center overflow-hidden rounded-md bg-inset">
                {product.image_url ? (
                    // oxlint-disable-next-line nextjs/no-img-element -- a 36px media-bucket thumbnail; next/image's optimizer adds nothing here
                    <img src={product.image_url} alt="" loading="lazy" className="size-full object-cover" />
                ) : (
                    <Package className="size-4 text-faint" aria-hidden="true" />
                )}
            </span>
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                <div className="flex items-center gap-2 text-ui">
                    <Link
                        href={routes.products.detail.generate({ id: product.product_id }) as never}
                        title={product.name}
                        className="truncate font-medium text-foreground after:absolute after:inset-0 group-hover/product:underline"
                    >
                        {product.name}
                    </Link>
                    <span className="ms-auto shrink-0 text-faint tabular-nums">
                        {t("units", { count: formatNumber(product.units, locale) })}
                    </span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                    <span className="block h-full rounded-full bg-chart-1" style={{ width: `${Math.max(4, share * 100)}%` }} />
                </div>
            </div>
        </div>
    );
}

function SkeletonRow() {
    return (
        <div className="flex items-center gap-3">
            <Skeleton className="size-9 shrink-0 rounded-md" />
            <div className="flex flex-1 flex-col gap-2">
                <div className="flex items-center justify-between">
                    <Skeleton className="h-3.5 w-40" />
                    <Skeleton className="h-3 w-12" />
                </div>
                <Skeleton className="h-1.5 w-full rounded-full" />
            </div>
        </div>
    );
}
