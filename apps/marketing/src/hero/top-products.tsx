import { adminString } from "#/mocks/admin-strings";
import { num } from "#/mocks/dashboard-format";
import { lowStockBestsellers, topProducts } from "#/mocks/demo-shop";
import { IsolatedText } from "#/mocks/isolated-text";

import { AdminCard, ProductThumb } from "./admin-ui";
import { HeroIcon } from "./hero-icon";

/** The dashboard's window, in days (`DEFAULT_RANGE`, `apps/admin/src/views/dashboard/dashboard-lib.ts`). */
export const RANGE_DAYS = 14;

/**
 * «پرفروش‌ترین محصولات» (`apps/admin/src/views/dashboard/top-products-card.tsx`): thumbnail, name,
 * units sold and a bar relative to the leader, and the footer naming the best sellers running low
 * with «بررسی موجودی».
 */
export function TopProducts({ className }: { className?: string }) {
    const leader = Math.max(1, ...topProducts.map((product) => product.units));
    return (
        <AdminCard
            className={className}
            title={adminString("Dashboard.topProducts.title")}
            subtitle={adminString("Dashboard.topProducts.subtitle", { days: num(RANGE_DAYS) })}
        >
            <div className="flex flex-1 flex-col gap-3.5 px-5 pt-4 pb-4">
                {topProducts.map((product) => (
                    <div key={product.key} className="flex items-center gap-3">
                        <ProductThumb product={product.key} kind="list" />
                        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                            <div className="flex items-center gap-2 text-ui">
                                <span className="truncate font-medium text-foreground">
                                    <IsolatedText text={product.name} />
                                </span>
                                <span className="ms-auto shrink-0 text-faint tabular-nums">
                                    {adminString("Dashboard.topProducts.units", { count: num(product.units) })}
                                </span>
                            </div>
                            <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                                <span
                                    className="block h-full rounded-full bg-chart-1"
                                    style={{ width: `${Math.max(4, (product.units / leader) * 100)}%` }}
                                />
                            </div>
                        </div>
                    </div>
                ))}
            </div>
            {lowStockBestsellers > 0 ? (
                <div className="flex items-center gap-2 border-border-subtle border-t bg-inset px-5 py-3 text-meta">
                    <HeroIcon name="info" className="size-3.5 shrink-0 text-faint" />
                    <span className="text-muted-foreground">
                        {adminString("Dashboard.topProducts.lowStock", { count: num(lowStockBestsellers) })}
                    </span>
                    <span className="ms-auto shrink-0 font-medium text-link">
                        {adminString("Dashboard.topProducts.checkStock")}
                    </span>
                </div>
            ) : null}
        </AdminCard>
    );
}
