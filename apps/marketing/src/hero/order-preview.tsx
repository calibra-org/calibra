import { toPersianDigits } from "@raayti/shared/digits";
import { providerBrands } from "@raayti/shared/provider-logos";
import type { CSSProperties, ReactNode } from "react";

import { cn } from "#/lib/cn";
import { adminString } from "#/mocks/admin-strings";
import { money, num, orderNo, shopTimeLabel } from "#/mocks/dashboard-format";
import { order1048, order1048Total, order1048Units, timeline } from "#/mocks/demo-shop";
import { IsolatedText } from "#/mocks/isolated-text";

import { buttonClass, OrderStatusBadge, ProductThumb, ProviderLogo, StatusBadge, Swap } from "./admin-ui";
import { HeroIcon, type HeroIconName } from "./hero-icon";

/**
 * The order quick preview (`apps/admin/src/views/orders/list/quick-preview-drawer.tsx` and
 * `preview/sections.tsx`), the end-side sheet the admin stacks over a list: 380px here (the admin's
 * 36rem scaled to the frame), white dialog paper, `shadow-modal`, a hairline on its inline-start
 * edge, full height of the app. S4 slides it in from the inline-end edge over a 40% scrim.
 *
 * Sections, in the admin's order: items, payment, shipping, status history. Mock-only trims, so the
 * story fits the frame's crisp area above the dissolve: the header keeps prev / next / close (no
 * open-full-page) and carries the total and the customer's name in place of the customer block,
 * payment is one row (method + paid), the money summary and payment attempts are left out, and
 * «ثبت ارسال» sits in the shipping section's header (where the admin's sheet puts the action once
 * the order is processing) instead of the ship form at the foot. S5 presses it, S5b fills the
 * tracking code, S5c turns the status pill to «تکمیل‌شده» and retires the button, S5d adds the
 * shipped entry to the history.
 */

/** `Section`: a 36px sticky header (icon, title, count) over a `px-5` body, a hairline between sections. */
function Section({
    icon,
    title,
    count,
    action,
    children,
}: {
    icon: HeroIconName;
    title: string;
    count?: ReactNode;
    action?: ReactNode;
    children: ReactNode;
}) {
    return (
        <div className="border-border border-b last:border-b-0">
            <div className="flex h-9 items-center gap-2 bg-dialog px-5 font-medium text-meta text-muted-foreground">
                <HeroIcon name={icon} className="size-3.5" />
                <span>{title}</span>
                {count !== undefined && (
                    <span className="rounded-full bg-muted px-1.5 py-px text-[0.6875rem] text-muted-foreground tabular-nums">
                        {count}
                    </span>
                )}
                {action !== undefined && <span className="ms-auto">{action}</span>}
            </div>
            <div className="px-5 pt-1 pb-4">{children}</div>
        </div>
    );
}

/** `Row`: a label / value line of the payment and shipping blocks. */
function Row({ label, children }: { label: string; children: ReactNode }) {
    return (
        <div className="flex min-h-7 items-center justify-between gap-3 text-ui">
            <span className="shrink-0 text-muted-foreground">{label}</span>
            <span className="min-w-0 text-end">{children}</span>
        </div>
    );
}

/** An LTR value (a phone, a tracking code) isolated inside the RTL sheet. */
function LtrValue({ children, className }: { children: ReactNode; className?: string }) {
    return (
        <bdi dir="ltr" className={className}>
            {children}
        </bdi>
    );
}

/** The history, newest first; at S5d the shipped entry lands on top and the earlier ones move down. */
function Timeline() {
    const push = { "--hx-push": "4.75rem" } as CSSProperties;
    const added = timeline.added;
    return (
        <div className="overflow-hidden">
            <ol data-beat="s5d" className="hx-push relative flex flex-col gap-3 pt-1" style={push}>
                <span className="absolute start-[4.5px] top-2.5 bottom-2.5 w-px bg-border" />
                <li className="relative flex h-16 items-start gap-3">
                    <span className="relative z-10 mt-1.5 size-2.5 shrink-0 rounded-full bg-primary ring-4 ring-dialog" />
                    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <div className="flex flex-wrap items-center justify-between gap-x-2">
                            <OrderStatusBadge status={added.status} />
                            <span className="text-muted-foreground text-meta tabular-nums">{toPersianDigits(added.time)}</span>
                        </div>
                        <p className="text-muted-foreground text-meta">{added.note}</p>
                        <p className="flex items-center gap-1.5 text-muted-foreground text-meta">
                            <ProviderLogo code={order1048.sms.provider} />
                            <span className="truncate">{added.sms}</span>
                        </p>
                    </div>
                </li>
                {timeline.before.map((entry, index) => (
                    <li key={entry.time} className="relative flex items-start gap-3">
                        <span
                            className={cn(
                                "relative z-10 mt-1.5 size-2.5 shrink-0 rounded-full ring-4 ring-dialog",
                                index === 0 ? "hx-lead-dot" : "bg-border-strong",
                            )}
                        />
                        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                            <div className="flex flex-wrap items-center justify-between gap-x-2">
                                <OrderStatusBadge status={entry.status} />
                                <span className="text-muted-foreground text-meta tabular-nums">
                                    {toPersianDigits(entry.time)}
                                </span>
                            </div>
                            <p className="text-muted-foreground text-meta">{entry.note}</p>
                        </div>
                    </li>
                ))}
            </ol>
        </div>
    );
}

export function OrderPreview() {
    const payment = providerBrands[order1048.payment.provider];
    const carrier = providerBrands[order1048.shipping.carrier];
    return (
        <div
            data-beat="s4"
            className="hx-sheet absolute inset-y-0 z-20 flex w-[380px] max-md:hidden flex-col border-border border-s bg-dialog text-dialog-foreground shadow-modal"
        >
            <div className="flex shrink-0 flex-col gap-1.5 border-border border-b px-5 pt-4 pb-3.5">
                <div className="flex items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-2.5">
                        <span className="font-semibold text-heading leading-none tabular-nums">{orderNo(order1048.number)}</span>
                        <Swap
                            beat="s5c"
                            before={<OrderStatusBadge status={order1048.status.before} />}
                            after={<OrderStatusBadge status={order1048.status.after} />}
                        />
                        <StatusBadge tone="success" dot={false}>
                            {adminString("PaymentStatus.short.paid")}
                        </StatusBadge>
                    </div>
                    <div className="-me-1.5 flex shrink-0 items-center">
                        <span className={buttonClass("ghost", "icon-sm")}>
                            <HeroIcon name="chevronStart" className="size-4" />
                        </span>
                        <span className={cn(buttonClass("ghost", "icon-sm"), "text-disabled")}>
                            <HeroIcon name="chevronEnd" className="size-4" />
                        </span>
                        <span data-sheet-close="" className={cn(buttonClass("ghost", "icon-sm"), "cursor-pointer")}>
                            <HeroIcon name="x" className="size-4" />
                        </span>
                    </div>
                </div>
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-ui">
                    <bdi className="font-semibold tabular-nums">{money(order1048Total)}</bdi>
                    <span className="text-muted-foreground">·</span>
                    <span className="text-foreground">{order1048.customer.name}</span>
                    <span className="text-muted-foreground">·</span>
                    <bdi className="text-muted-foreground">{shopTimeLabel(order1048.placed)}</bdi>
                </div>
            </div>

            <div className="min-h-0 flex-1 overflow-hidden">
                <Section icon="package" title={adminString("Orders.list.preview.sections.items")} count={num(order1048Units)}>
                    <ul className="flex flex-col divide-y divide-border-subtle">
                        {order1048.lines.map((line) => (
                            <li key={line.product.key} className="flex gap-3 py-2.5">
                                <ProductThumb product={line.product.key} kind="line" />
                                <div className="flex min-w-0 flex-1 flex-col gap-1">
                                    <div className="flex items-start justify-between gap-3">
                                        <p className="truncate font-medium text-ui leading-snug">
                                            <IsolatedText text={line.product.name} />
                                        </p>
                                        <span className="shrink-0 font-medium text-ui tabular-nums">
                                            {money(line.product.price * line.quantity)}
                                        </span>
                                    </div>
                                    <div className="text-muted-foreground text-meta tabular-nums">
                                        {adminString("Orders.list.preview.qtyTimes", {
                                            qty: num(line.quantity),
                                            price: money(line.product.price),
                                        })}
                                    </div>
                                </div>
                            </li>
                        ))}
                    </ul>
                </Section>

                <Section icon="creditCard" title={adminString("Orders.list.preview.sections.payment")}>
                    <Row label={adminString("Orders.list.preview.payment.method")}>
                        <span className="inline-flex items-center gap-2">
                            <span className="inline-flex items-center gap-1.5">
                                <ProviderLogo code={order1048.payment.provider} />
                                <span className="truncate">{payment?.name.fa}</span>
                            </span>
                            <StatusBadge tone="success" dot={false}>
                                {adminString("PaymentStatus.short.paid")}
                            </StatusBadge>
                        </span>
                    </Row>
                </Section>

                <Section
                    icon="truck"
                    title={adminString("Orders.list.preview.sections.shipping")}
                    action={
                        <Swap
                            beat="s5c"
                            before={
                                <span data-beat="s5" className={cn(buttonClass("primary", "xs"), "hx-press")}>
                                    <HeroIcon name="truck" />
                                    {adminString("Orders.list.preview.actions.markShipped")}
                                </span>
                            }
                            after={<span />}
                        />
                    }
                >
                    <Row label={adminString("Orders.list.preview.shipping.method")}>
                        <span className="inline-flex items-center gap-1.5">
                            <ProviderLogo code={order1048.shipping.carrier} />
                            <span>{carrier?.name.fa}</span>
                            <span aria-hidden="true" className="text-faint text-meta">
                                ·
                            </span>
                            <bdi className="text-faint text-meta">{order1048.shipping.estimate}</bdi>
                        </span>
                    </Row>
                    <Row label={adminString("Orders.list.preview.shipping.tracking")}>
                        <Swap
                            beat="s5b"
                            before={
                                <span className="text-muted-foreground">
                                    {adminString("Orders.list.preview.shipping.notShipped")}
                                </span>
                            }
                            after={<LtrValue className="font-mono text-meta">{order1048.shipping.tracking}</LtrValue>}
                        />
                    </Row>
                </Section>

                <Section
                    icon="history"
                    title={adminString("Orders.list.preview.sections.timeline")}
                    count={<Swap beat="s5d" before={num(timeline.before.length)} after={num(timeline.before.length + 1)} />}
                >
                    <Timeline />
                </Section>
            </div>
        </div>
    );
}
