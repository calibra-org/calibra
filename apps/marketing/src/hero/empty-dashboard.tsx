import { TOMAN } from "#/lib/format";
import { adminString } from "#/mocks/admin-strings";
import { num } from "#/mocks/dashboard-format";

import { AdminCard } from "./admin-ui";
import { HeroIcon } from "./hero-icon";
import { KpiTile } from "./kpi-tile";

interface EmptyDashboardProps {
    /** The empty card's line, «اولین سفارشتان همین‌جا ثبت می‌شود». */
    emptyOrders: string;
    /** Each tile's faint third line in place of the delta («هنوز سفارشی ثبت نشده», «از اولین سفارش», …). */
    feet: { orders: string; revenue: string; shipment: string; customers: string };
}

/** A tile's quiet foot: the day-one line where the delta and sparkline will be. */
function Foot({ text }: { text: string }) {
    return <span className="truncate text-faint">{text}</span>;
}

/**
 * The hero's dashboard on day one (PLAN §3.1 row 13, Demo §12), drawn by the hero's own pieces so
 * the two read as the same screen: the four KPI tiles at «۰» with no delta and no line (nothing to
 * compare yet), then «سفارش‌های اخیر» holding its empty state where order #1048 sits in the hero.
 *
 * The Persian zero is a dot, so at the tile's figure size alone it read as a bullet or a loading
 * stub. It keeps the figure's size but drops to the regular weight in `text-faint`, and each tile
 * gets a faint foot line where the delta will be, so the «۰» reads as a count that has not started.
 *
 * The page header row is left out: the crop is 410px tall, and the empty card's line must sit above
 * the bottom fade. Under 1024 the frame is narrower than 960 (the sidebar stays from 768, then the
 * phone layout), so two tiles (orders and revenue) sit over the card.
 */
export function EmptyDashboard({ emptyOrders, feet }: EmptyDashboardProps) {
    const zero = <span className="font-normal text-faint">{num(0)}</span>;
    return (
        <div className="relative min-h-0 min-w-0 flex-1 bg-background px-4 py-5 max-md:px-3 max-md:py-3">
            <div className="flex flex-col gap-4 max-md:gap-3">
                <div className="grid grid-cols-4 gap-3 max-lg:grid-cols-2 max-md:gap-2">
                    <KpiTile
                        label={adminString("Dashboard.kpi.ordersToday")}
                        icon="receipt"
                        value={zero}
                        context={<Foot text={feet.orders} />}
                    />
                    <KpiTile
                        label={adminString("Dashboard.kpi.revenueToday")}
                        icon="wallet"
                        value={zero}
                        unit={TOMAN.symbol}
                        context={<Foot text={feet.revenue} />}
                    />
                    <div className="max-lg:hidden">
                        <KpiTile
                            label={adminString("Dashboard.kpi.awaitingShipment")}
                            icon="truck"
                            value={zero}
                            context={<Foot text={feet.shipment} />}
                        />
                    </div>
                    <div className="max-lg:hidden">
                        <KpiTile
                            label={adminString("Dashboard.kpi.newCustomers")}
                            icon="userPlus"
                            value={zero}
                            context={<Foot text={feet.customers} />}
                        />
                    </div>
                </div>
                <AdminCard title={adminString("Dashboard.recentOrders.title")} ruled>
                    <div className="flex flex-col items-center gap-3 px-5 pt-4 pb-10 text-center">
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
