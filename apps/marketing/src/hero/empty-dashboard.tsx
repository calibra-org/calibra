import { TOMAN } from "#/lib/format";
import { adminString } from "#/mocks/admin-strings";
import { num } from "#/mocks/dashboard-format";

import { AdminCard } from "./admin-ui";
import { HeroIcon } from "./hero-icon";
import { KpiTile } from "./kpi-tile";

interface EmptyDashboardProps {
    /** The empty card's line, «اولین سفارشتان همین‌جا ثبت می‌شود». */
    emptyOrders: string;
}

/**
 * The hero's dashboard on day one (PLAN §3.1 row 13, Demo §12), drawn by the hero's own pieces so
 * the two read as the same screen: the four KPI tiles at «۰» with no delta and no line (nothing to
 * compare yet), then «سفارش‌های اخیر» holding its empty state where order #1048 sits in the hero.
 *
 * The page header row is left out: the crop is 380px tall, and the empty card's line must sit above
 * the bottom fade. Under 1024 the frame is narrower than 960 (the sidebar stays from 768, then the
 * phone layout), so two tiles (orders and revenue) sit over the card.
 */
export function EmptyDashboard({ emptyOrders }: EmptyDashboardProps) {
    const zero = num(0);
    return (
        <div className="relative min-h-0 min-w-0 flex-1 bg-background px-4 py-5 max-md:px-3 max-md:py-3">
            <div className="flex flex-col gap-4 max-md:gap-3">
                <div className="grid grid-cols-4 gap-3 max-lg:grid-cols-2 max-md:gap-2">
                    <KpiTile label={adminString("Dashboard.kpi.ordersToday")} icon="receipt" value={zero} foot={false} />
                    <KpiTile
                        label={adminString("Dashboard.kpi.revenueToday")}
                        icon="wallet"
                        value={zero}
                        unit={TOMAN.symbol}
                        foot={false}
                    />
                    <div className="max-lg:hidden">
                        <KpiTile label={adminString("Dashboard.kpi.awaitingShipment")} icon="truck" value={zero} foot={false} />
                    </div>
                    <div className="max-lg:hidden">
                        <KpiTile label={adminString("Dashboard.kpi.newCustomers")} icon="userPlus" value={zero} foot={false} />
                    </div>
                </div>
                <AdminCard title={adminString("Dashboard.recentOrders.title")} ruled>
                    <div className="flex flex-col items-center gap-3 px-5 pt-5 pb-10 text-center max-md:pt-4">
                        <span className="grid size-10 place-items-center rounded-full bg-inset">
                            <HeroIcon name="receipt" className="size-5 text-faint" />
                        </span>
                        <span className="text-muted-foreground text-ui">{emptyOrders}</span>
                    </div>
                </AdminCard>
            </div>
        </div>
    );
}
