import { cn } from "#/lib/cn";
import { adminString } from "#/mocks/admin-strings";
import { num } from "#/mocks/dashboard-format";

import { buttonClass, StatusBadge } from "./admin-ui";
import { HeroIcon } from "./hero-icon";

/**
 * The dashboard's «ظاهر فروشگاه» card (`apps/admin/src/components/composer/design-card.tsx`), between
 * the KPI row and the card rows as in the admin: what is live, the waiting draft, then Preview,
 * «انتشار تغییرات» and the «ویرایش ظاهر» link. The phone frame has no room for it.
 */
export function DesignCard() {
    return (
        <div className="flex items-center gap-3.5 rounded-lg border border-border bg-card px-5 py-4 text-card-foreground max-md:hidden">
            <div className="flex min-w-0 flex-1 items-center gap-3.5">
                <span className="grid size-7 shrink-0 place-items-center rounded-md bg-inset">
                    <HeroIcon name="palette" className="size-4 text-faint" />
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-body text-foreground-heading">
                            {adminString("Composer.dashboard.title")}
                        </span>
                        <StatusBadge tone="success" dot={false}>
                            {adminString("Composer.dashboard.live", { number: num(7) })}
                        </StatusBadge>
                        <StatusBadge tone="warning" dot={false}>
                            {adminString("Composer.dashboard.unpublished")}
                        </StatusBadge>
                    </span>
                    <span className="text-muted-foreground text-ui">
                        {adminString("Composer.dashboard.body")}{" "}
                        {adminString("Composer.dashboard.lastEdit", { when: "۲ ساعت پیش" })}
                    </span>
                </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
                <span className={cn(buttonClass("ghost", "sm"), "text-muted-foreground")}>
                    <HeroIcon name="eye" />
                    {adminString("Composer.dashboard.preview")}
                </span>
                <span className={buttonClass("secondary", "sm")}>{adminString("Composer.dashboard.publish")}</span>
                <span className="inline-flex items-center gap-1 px-1 font-medium text-link text-ui">
                    {adminString("Composer.dashboard.edit")}
                    <HeroIcon name="arrowEnd" className="size-3.5" />
                </span>
            </div>
        </div>
    );
}
