import type { ComponentType, ReactNode, SVGProps } from "react";

import { BadgePercent, BarChart3, Box, ChevronDown, LayoutDashboard, Package, Settings, ShoppingBag, Store } from "#/icons";
import { cn } from "#/lib/cn";
import { adminString } from "#/mocks/admin-strings";
import { num } from "#/mocks/dashboard-format";
import { processingChip, returnsRequested, shop } from "#/mocks/demo-shop";

import { RollingNumber } from "./rolling-number";

type Icon = ComponentType<SVGProps<SVGSVGElement>>;

/**
 * The admin sidebar (`apps/admin/src/components/Sidebar.tsx`), as the dashboard renders it for the
 * demo shop: 240px, white, `border-e`; the brand cell; «داشبورد» active (the raised neutral pill,
 * violet on its icon only); «تحلیل و گزارش»; the «فروش» group open with its tree guide and count
 * chips; «کاتالوگ» (holding a pending review, so its closed row shows the muted dot), «بازاریابی»
 * and «فروشگاه آنلاین» closed; «تنظیمات» pinned under the shell line. The brand cell names the demo
 * shop where the admin prints the product name (craft §3.3).
 */

/** `ROW_BASE`: every row keeps one height, weight and radius. */
const ROW = "relative isolate flex h-7 w-full min-w-0 items-center gap-2 rounded-md font-medium text-ui";
const ROW_ACTIVE = "bg-sidebar-accent text-sidebar-accent-foreground shadow-xs";
const ROW_IDLE = "text-sidebar-foreground";
const ICON = "size-4 shrink-0 stroke-[1.75]";

function TopRow({ icon: Icon, label, active = false }: { icon: Icon; label: string; active?: boolean }) {
    return (
        <div className={cn(ROW, "px-2", active ? ROW_ACTIVE : ROW_IDLE)}>
            <Icon className={cn(ICON, active ? "text-sidebar-accent-icon" : "text-faint")} />
            <span className="truncate">{label}</span>
        </div>
    );
}

function GroupRow({
    icon: Icon,
    label,
    expanded,
    pending = false,
}: {
    icon: Icon;
    label: string;
    expanded: boolean;
    pending?: boolean;
}) {
    return (
        <div className={cn(ROW, "px-2 text-start", ROW_IDLE)}>
            <Icon className={cn(ICON, "text-faint")} />
            <span className="min-w-0 flex-1 truncate">{label}</span>
            {!expanded && pending ? <span className="size-1.5 shrink-0 rounded-full bg-muted-foreground" /> : null}
            <ChevronDown className={cn("size-3.5 shrink-0 text-faint", !expanded && "-rotate-90 rtl:rotate-90")} />
        </div>
    );
}

/** `CountChip`: the sub-item's count, a 18px pill in tabular micro figures. */
function CountChip({ children }: { children: ReactNode }) {
    return (
        <span className="ms-auto inline-flex h-4.5 min-w-5 shrink-0 items-center justify-center rounded-full bg-sidebar-chip px-1.5 font-semibold text-micro text-muted-foreground tabular-nums">
            {children}
        </span>
    );
}

function SubRow({ label, chip }: { label: string; chip?: ReactNode }) {
    return (
        <li className="relative">
            <div className={cn(ROW, "ms-6 w-auto ps-2 pe-2", ROW_IDLE)}>
                <span className="min-w-0 flex-1 truncate">{label}</span>
                {chip !== undefined && <CountChip>{chip}</CountChip>}
            </div>
        </li>
    );
}

export function AdminSidebar() {
    return (
        <div className="flex h-full w-60 shrink-0 select-none flex-col border-sidebar-border border-e bg-sidebar text-sidebar-foreground">
            <div className="flex h-13 shrink-0 items-center border-sidebar-border border-b px-4">
                <div className="flex min-w-0 items-center gap-2">
                    <div className="grid size-6 shrink-0 place-items-center rounded-md bg-sidebar-primary text-sidebar-primary-foreground">
                        <Box className="size-3.5" />
                    </div>
                    <span className="truncate font-semibold text-foreground text-ui">{shop.name}</span>
                </div>
            </div>

            <div className="min-h-0 flex-1 px-2 py-3">
                <ul className="flex flex-col">
                    <li>
                        <TopRow icon={LayoutDashboard} label={adminString("Nav.dashboard")} active />
                    </li>
                    <li className="mt-px">
                        <TopRow icon={BarChart3} label={adminString("Nav.analytics")} />
                    </li>
                    <li className="mt-1.5">
                        <GroupRow icon={ShoppingBag} label={adminString("Nav.sales")} expanded />
                        <div className="relative before:pointer-events-none before:absolute before:inset-y-1 before:start-[15px] before:w-px before:bg-sidebar-guide">
                            <ul className="flex flex-col gap-px pt-px">
                                <SubRow
                                    label={adminString("Nav.orders")}
                                    chip={
                                        <RollingNumber
                                            beat="s1b-s6"
                                            before={num(processingChip.before)}
                                            after={num(processingChip.peak)}
                                        />
                                    }
                                />
                                <SubRow label={adminString("Nav.returns")} chip={num(returnsRequested)} />
                                <SubRow label={adminString("Nav.customers")} />
                            </ul>
                        </div>
                    </li>
                    <li className="mt-1.5">
                        <GroupRow icon={Package} label={adminString("Nav.catalog")} expanded={false} pending />
                    </li>
                    <li className="mt-1.5">
                        <GroupRow icon={BadgePercent} label={adminString("Nav.marketing")} expanded={false} />
                    </li>
                    <li className="mt-1.5">
                        <GroupRow icon={Store} label={adminString("Nav.onlineStore")} expanded={false} />
                    </li>
                </ul>
            </div>

            <div className="shrink-0 border-sidebar-border border-t px-2 py-2">
                <TopRow icon={Settings} label={adminString("Nav.settings")} />
            </div>
        </div>
    );
}
