import { getTranslations } from "next-intl/server";

import { AdminSidebar } from "#/hero/admin-sidebar";
import { AdminTopbar } from "#/hero/admin-topbar";
import { EmptyDashboard } from "#/hero/empty-dashboard";

import { ShopNameSlot } from "./shop-name-slot";

/**
 * The signup's building screen picture (PLAN P9.2 «Building»): the final CTA's day-one admin, the
 * same components and the same `.mk-final-*` crop, with the brand cell typing the visitor's shop
 * name in (`ShopNameSlot`, fed by the island's context). Rendered here on the server and handed to the
 * island as a node, so the mock's components never ship as client code. Hidden from assistive
 * technology and `inert` like every mock; the island's heading says what is happening.
 */
export async function BuildingShot() {
    const t = await getTranslations("final");
    const name = <ShopNameSlot fallback={t("shopName")} />;
    return (
        <div className="mk-final-crop" aria-hidden="true" inert data-admin-mock="">
            <div className="mk-final-frame">
                <div className="mk-final-app">
                    <AdminSidebar variant="empty" shopName={name} />
                    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                        <AdminTopbar variant="empty" shopName={name} />
                        <EmptyDashboard
                            emptyOrders={t("emptyOrders")}
                            feet={{
                                orders: t("kpiFoot.orders"),
                                revenue: t("kpiFoot.revenue"),
                                shipment: t("kpiFoot.shipment"),
                                customers: t("kpiFoot.customers"),
                            }}
                        />
                    </div>
                </div>
            </div>
        </div>
    );
}
