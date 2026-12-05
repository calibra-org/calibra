import { toPersianDigits } from "@raayti/shared/digits";
import { type LogoAsset, logoUrl, providerBrands } from "@raayti/shared/provider-logos";

import { buttonClass, StatusBadge } from "#/hero/admin-ui";
import { HeroIcon } from "#/hero/hero-icon";
import { adminString, type AdminStringKey } from "#/mocks/admin-strings";
import { num } from "#/mocks/dashboard-format";
import { incomingMessage, type ShippingMethod, shippingMethods, type ShopMessage, shopMessages } from "#/mocks/demo-shop";

const COLUMNS: readonly AdminStringKey[] = [
    "Shipping.methods.table.title",
    "Shipping.methods.table.delivery",
    "Shipping.methods.table.code",
    "Shipping.methods.table.zoneCount",
];

/** A provider's official logo on the admin's 28px tile (panel-kit `ProviderLogo size="md"`), as one `<img>`. */
function Logo({ code, className }: { code: string; className: string }) {
    const asset = providerBrands[code]?.logo as LogoAsset;
    return (
        // oxlint-disable-next-line nextjs/no-img-element -- a bundled brand logo inside an inert mock, as panel-kit draws it; next/image adds a loader for no gain
        <img src={logoUrl(asset)} alt="" width={28} height={28} decoding="async" className={className} />
    );
}

/** What the shopper is promised (`shipping-methods-view.tsx` `deliverySummary`): the transit range over preparation and cutoff. */
function deliverySummary(method: ShippingMethod): { primary: string; secondary?: string } {
    if (method.mode === "scheduled" || method.transit === undefined) {
        return { primary: adminString("Shipping.methods.slotsSummary") };
    }
    const parts = [adminString("Shipping.methods.handlingSummary", { days: num(method.handlingDays ?? 0) })];
    if (method.cutoff !== undefined) {
        parts.push(adminString("Shipping.methods.cutoffSummary", { time: toPersianDigits(method.cutoff) }));
    }
    return {
        primary: adminString("Shipping.methods.transitSummary", {
            min: num(method.transit.min),
            max: num(method.transit.max),
        }),
        secondary: parts.join(" · "),
    };
}

/** One row of the messages log: time, provider, type, masked recipient and the delivery pill. */
function MessageRow({ message, incoming = false }: { message: ShopMessage; incoming?: boolean }) {
    return (
        <div className="ship-msg" data-incoming={incoming ? "" : undefined}>
            <span className="text-muted-foreground tabular-nums">{toPersianDigits(message.time)}</span>
            <span className="flex items-center gap-2 text-foreground">
                <Logo code="kavenegar" className="ship-logo size-4" />
                {providerBrands.kavenegar?.name.fa}
            </span>
            <span className="text-foreground">{adminString(`Messages.type.${message.type}`)}</span>
            <bdi dir="ltr" className="text-muted-foreground tabular-nums [text-align:match-parent]">
                {message.recipient}
            </bdi>
            {incoming ? (
                <span className="ship-pill grid justify-items-start">
                    <StatusBadge tone="warning">{adminString("Messages.status.queued")}</StatusBadge>
                    <StatusBadge tone="success">{adminString("Messages.status.delivered")}</StatusBadge>
                </span>
            ) : (
                <StatusBadge tone="success">{adminString(`Messages.status.${message.status}`)}</StatusBadge>
            )}
        </div>
    );
}

/**
 * Chapter 3's shot (PLAN §3.1 row 7, craft §2.6 ۳٫۰): «دانه و دم»'s shipping methods
 * (`views/store-config/shipping/shipping-methods-view.tsx`), two carriers with their logo, transit
 * promise, preparation and cutoff, and the shop's own Tehran courier that customers book by day and
 * window, then a strip of the messages log (`views/messages/messages-log.tsx`) where the SMS lands.
 * The storefront's slot picker floats over it (`slot-card.tsx`); `shipping.css` holds the states.
 *
 * Content keeps to the start (right) side: the inline end sits under the floating card and the side
 * fade. Under 768 the slot card is the chapter's single card, so this shot does not show there.
 * Server markup, decorative.
 */
export function ShippingShot() {
    return (
        <div data-admin-mock="" className="ship flex h-full w-[1344px] flex-col bg-card px-8 pt-7 max-lg:w-full">
            <div className="flex items-start justify-between gap-4">
                <p className="font-semibold text-foreground-heading text-page">{adminString("Shipping.methods.title")}</p>
                <span className={buttonClass("primary", "sm")}>
                    <HeroIcon name="plus" />
                    {adminString("Shipping.methods.add")}
                </span>
            </div>

            <div className="ship-tabs mt-3 flex gap-1 border-border-subtle border-b">
                <span>{adminString("Shipping.tabs.zones")}</span>
                <span data-active="">{adminString("Shipping.tabs.methods")}</span>
            </div>

            <div className="ship-grid mt-4 grid overflow-clip rounded-lg border border-border">
                <div className="ship-head col-span-full grid grid-cols-subgrid">
                    {COLUMNS.map((column) => (
                        <span key={column}>{adminString(column)}</span>
                    ))}
                </div>
                {shippingMethods.map((method) => {
                    const summary = deliverySummary(method);
                    return (
                        <div key={method.code} className="ship-row col-span-full grid grid-cols-subgrid items-center">
                            <span className="flex items-center gap-3">
                                {method.logo === "own_courier" ? (
                                    <span className="ship-logo grid size-7 shrink-0 place-items-center text-muted-foreground">
                                        <HeroIcon name="truck" className="size-4" />
                                    </span>
                                ) : (
                                    <Logo code={method.logo} className="ship-logo size-7 p-1" />
                                )}
                                <span
                                    className="ship-two font-medium text-foreground"
                                    data-sub={adminString(`Shipping.modes.${method.mode}.short`)}
                                >
                                    {method.title}
                                </span>
                            </span>
                            <span className="ship-two text-foreground" data-sub={summary.secondary}>
                                {summary.primary}
                            </span>
                            <bdi dir="ltr" className="ship-code font-mono text-meta text-muted-foreground">
                                {method.code}
                            </bdi>
                            <span className="text-muted-foreground tabular-nums">{num(method.zones)}</span>
                        </div>
                    );
                })}
            </div>

            <p className="mt-6 font-semibold text-body text-foreground-heading">{adminString("Messages.title")}</p>
            <div className="ship-log mt-2 overflow-clip rounded-lg border border-border">
                <div className="ship-log-rows">
                    <MessageRow message={incomingMessage} incoming />
                    {shopMessages.map((message) => (
                        <MessageRow key={message.time} message={message} />
                    ))}
                </div>
            </div>
        </div>
    );
}
