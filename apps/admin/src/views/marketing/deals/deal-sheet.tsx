"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useCallback, useEffect, useState } from "react";

import { MoneyInput } from "#/components/business/money-input";
import { Field, FieldGrid } from "#/components/record/field";
import { NextStepCallout } from "#/components/record/next-step";
import { StatusBadge } from "#/components/StatusBadge";
import { Button, IconButton } from "#/components/ui/button";
import { NumberField } from "#/components/ui/number-field";
import { SegmentedControl, SegmentedControlItem } from "#/components/ui/segmented-control";
import { SheetFooter, SheetTitle } from "#/components/ui/sheet";
import { toast } from "#/components/ui/toast";
import { ChevronDown, ChevronUp, ExternalLink, Package, X } from "#/icons";
import { useMoney } from "#/lib/currency/provider";
import { formatNumber } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { proxyErrorMessage, proxyErrorStatus } from "#/lib/queries/api-client";
import { type AdminDeal, useDeal, useUpdateDeal } from "#/lib/queries/marketing";
import { routes } from "#/lib/routes";
import { SheetBackButton, SheetLoading, SheetNotFound, useCloseSheet, useIsTopSheet, useSheetScrollMemory } from "#/lib/sheets";
import { SheetGuard } from "#/lib/sheets/guard";

import { isInvertedWindow, isoToSchedule, previewDiscount, scheduleToIso } from "../shared/schedule";
import { ScheduleField } from "../shared/schedule-field";

import { capProgress, type DealDiscountMode, daysSinceEnd, priceFromPercent } from "./deal-form";
import { dealSheet } from "./deal-sheet-definition";
import { DEAL_STATUS_TONE } from "./deal-status";

/** Keys that never step deals: typing, and composite widgets that own the arrows. */
const KEY_IGNORE =
    'input, textarea, select, [contenteditable="true"], [role="listbox"], [role="menu"], [role="dialog"] [role="dialog"]';

const END_DATE_ID = "deal-end-date";

/**
 * One deal as a record sheet (560, `docs/detail-pages.md` §4.A «Deal»): the content of the
 * `?sheets=deals.detail~<id>` layer, opened by clicking its row (or any link to it). The header names
 * the product (with its thumbnail and a link to it) and the deal's status; an ended deal leads with
 * «این پیشنهاد … تمام شده» and «تمدید», which focuses the end date. The body is the discount (the
 * deal price, or a percent off the regular price), the window, and the stock cap with its sold bar.
 * J / K (or ↑ / ↓) step through the list's rows with a history *replace*. The footer is a ghost
 * «انصراف» and the one primary «ذخیره». A save that repeats the stored values is a server no-op, and
 * closing with unsaved changes asks first.
 */
export function DealSheet(): ReactNode {
    const params = dealSheet.useParams();
    const query = useDeal(params?.id ?? null);
    const deal = query.data;
    if (query.isError && proxyErrorStatus(query.error) === 404) return <SheetNotFound />;
    if (deal === undefined) return <SheetLoading />;
    return <DealSheetBody deal={deal} />;
}

function DealSheetBody({ deal }: { deal: AdminDeal }) {
    const t = useTranslations("Marketing.deals.sheet");
    const tStatus = useTranslations("Marketing.deals.status");
    const locale = useLocale() as Locale;
    const { prev, next } = dealSheet.useNeighbours();
    const step = dealSheet.useOpen();
    const isTop = useIsTopSheet();
    const close = useCloseSheet();
    const onNavigate = useCallback((target: { id: number }) => step(target, { mode: "replace" }), [step]);

    useEffect(() => {
        /** Only the top layer listens: a sheet stacked above this one owns the keys. */
        if (!isTop) return;
        const handler = (event: KeyboardEvent) => {
            if (event.metaKey || event.ctrlKey || event.altKey) return;
            if (event.target instanceof HTMLElement && event.target.closest(KEY_IGNORE) !== null) return;
            const up = event.key === "ArrowUp" || event.key === "k";
            const down = event.key === "ArrowDown" || event.key === "j";
            if (!up && !down) return;
            event.preventDefault();
            const target = up ? prev : next;
            if (target !== null) onNavigate(target);
        };
        /** Capture phase: the dialog popup stops keydown propagation before it reaches `window`. */
        window.addEventListener("keydown", handler, true);
        return () => window.removeEventListener("keydown", handler, true);
    }, [isTop, prev, next, onNavigate]);

    const name = deal.product.name ?? `#${deal.product.id}`;

    return (
        <>
            <header className="flex shrink-0 items-center gap-3 border-border border-b px-4 py-3">
                <SheetBackButton />
                <div className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-md border border-border bg-inset">
                    {deal.product.image_url ? (
                        // oxlint-disable-next-line nextjs/no-img-element -- media-bucket thumbnail; next/image remote patterns differ per tenant bucket
                        <img src={deal.product.image_url} alt="" className="size-full object-contain" />
                    ) : (
                        <Package className="size-4 text-muted-foreground" aria-hidden="true" />
                    )}
                </div>
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <div className="flex min-w-0 items-center gap-2">
                        <SheetTitle render={<span />} className="truncate font-semibold text-body" title={name}>
                            {name}
                        </SheetTitle>
                        <StatusBadge tone={DEAL_STATUS_TONE[deal.status]}>{tStatus(deal.status)}</StatusBadge>
                    </div>
                    <div className="flex min-w-0 items-center gap-2 text-meta text-muted-foreground">
                        {deal.variation?.label ? <span className="truncate">{deal.variation.label}</span> : null}
                        {deal.variation?.sku || deal.product.sku ? (
                            <bdi dir="ltr" className="truncate">
                                {deal.variation?.sku ?? deal.product.sku}
                            </bdi>
                        ) : null}
                        <Link
                            prefetch={false}
                            href={routes.products.detail.generate({ id: deal.product.id }) as never}
                            className="inline-flex shrink-0 items-center gap-1 text-link hover:underline"
                        >
                            {t("openProduct")}
                            <ExternalLink className="size-3" aria-hidden="true" />
                        </Link>
                    </div>
                </div>
                <div className="-me-1.5 flex shrink-0 items-center">
                    <IconButton
                        variant="ghost"
                        size="sm"
                        // oxlint-disable-next-line raayti/disabled-says-why -- already on the first row
                        disabled={prev === null}
                        onClick={() => prev !== null && onNavigate(prev)}
                        aria-label={t("previous")}
                        title={t("previousHint")}
                    >
                        <ChevronUp className="size-4" aria-hidden="true" />
                    </IconButton>
                    <IconButton
                        variant="ghost"
                        size="sm"
                        // oxlint-disable-next-line raayti/disabled-says-why -- already on the last row
                        disabled={next === null}
                        onClick={() => next !== null && onNavigate(next)}
                        aria-label={t("next")}
                        title={t("nextHint")}
                    >
                        <ChevronDown className="size-4" aria-hidden="true" />
                    </IconButton>
                    <span aria-hidden="true" className="mx-1 h-4 w-px bg-border" />
                    <IconButton variant="ghost" size="sm" aria-label={t("close")} onClick={() => close()}>
                        <X className="size-4" aria-hidden="true" />
                    </IconButton>
                </div>
            </header>
            <DealForm key={deal.id} deal={deal} locale={locale} />
        </>
    );
}

/** The sheet's body and footer for one deal; remounted per deal so J / K re-seed the fields. */
function DealForm({ deal, locale }: { deal: AdminDeal; locale: Locale }) {
    const t = useTranslations("Marketing.deals.sheet");
    const money = useMoney();
    const update = useUpdateDeal();
    const [mode, setMode] = useState<DealDiscountMode>("price");
    const [price, setPrice] = useState<number | null>(deal.deal_price);
    const [percent, setPercent] = useState<number | null>(previewDiscount(deal.regular_price, deal.deal_price));
    const [start, setStart] = useState(isoToSchedule(deal.starts_at));
    const [end, setEnd] = useState(isoToSchedule(deal.ends_at));
    const [cap, setCap] = useState<number | null>(deal.quantity_cap);
    const [limit, setLimit] = useState<number | null>(deal.per_order_limit);
    const [now] = useState(Date.now);

    const effectivePrice = mode === "percent" ? priceFromPercent(deal.regular_price, percent) : price;
    const inverted = isInvertedWindow(start, end);
    const discount = previewDiscount(deal.regular_price, effectivePrice);
    const tooHigh = effectivePrice !== null && deal.regular_price !== null && effectivePrice >= deal.regular_price;
    const endedDays = deal.status === "ended" ? daysSinceEnd(deal.ends_at, now) : null;
    const progress = capProgress(deal.quantity_sold, cap);
    const invalid = effectivePrice === null || inverted || tooHigh;
    const close = useCloseSheet();
    const scrollMemory = useSheetScrollMemory<HTMLFormElement>();
    const dirty =
        effectivePrice !== deal.deal_price ||
        scheduleToIso(start) !== scheduleToIso(isoToSchedule(deal.starts_at)) ||
        scheduleToIso(end) !== scheduleToIso(isoToSchedule(deal.ends_at)) ||
        cap !== deal.quantity_cap ||
        limit !== deal.per_order_limit;

    const save = () => {
        const startsAt = scheduleToIso(start);
        const endsAt = scheduleToIso(end);
        if (invalid || startsAt === null || endsAt === null) return;
        update.mutate(
            {
                id: deal.id,
                body: {
                    deal_price: effectivePrice,
                    starts_at: startsAt,
                    ends_at: endsAt,
                    quantity_cap: cap,
                    per_order_limit: limit,
                },
            },
            {
                onSuccess: () => {
                    toast.add({ title: t("saved"), timeout: 2500, data: { tone: "success" } });
                    close({ discard: true });
                },
                onError: (error) =>
                    toast.add({
                        title: t("saveError"),
                        description: proxyErrorMessage(error) ?? undefined,
                        timeout: 5000,
                        data: { tone: "error" },
                    }),
            },
        );
    };

    return (
        <SheetGuard when={dirty && !update.isPending}>
            <form
                ref={scrollMemory}
                id="deal-sheet-form"
                className="custom-scrollbar flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-4"
                onSubmit={(event) => {
                    event.preventDefault();
                    save();
                }}
            >
                {endedDays !== null ? (
                    <NextStepCallout
                        tone="neutral"
                        title={t("endedAgo", { count: endedDays, formatted: formatNumber(endedDays, locale) })}
                        action={
                            <Button type="button" size="sm" onClick={() => document.getElementById(END_DATE_ID)?.focus()}>
                                {t("extend")}
                            </Button>
                        }
                    />
                ) : null}

                <section className="flex flex-col gap-3" aria-labelledby="deal-discount-title">
                    <h3 id="deal-discount-title" className="font-semibold text-body">
                        {t("discountTitle")}
                    </h3>
                    <SegmentedControl<DealDiscountMode>
                        value={mode}
                        onValueChange={(next) => {
                            if (next === "percent") setPercent(previewDiscount(deal.regular_price, effectivePrice));
                            else setPrice(effectivePrice);
                            setMode(next);
                        }}
                        aria-label={t("discountMode")}
                        className="w-full [&>*]:flex-1"
                    >
                        <SegmentedControlItem value="price">{t("modePrice")}</SegmentedControlItem>
                        <SegmentedControlItem
                            value="percent"
                            disabledReason={deal.regular_price === null ? t("percentNeedsPrice") : undefined}
                        >
                            {t("modePercent")}
                        </SegmentedControlItem>
                    </SegmentedControl>
                    {mode === "price" ? (
                        <Field label={t("price")} htmlFor="deal-price" error={tooHigh ? t("priceTooHigh") : undefined}>
                            <MoneyInput
                                id="deal-price"
                                valueMinor={price}
                                onChangeMinor={setPrice}
                                nullable
                                aria-invalid={tooHigh || undefined}
                            />
                        </Field>
                    ) : (
                        <Field label={t("percent")} htmlFor="deal-percent">
                            <NumberField
                                id="deal-percent"
                                value={percent}
                                onValueChange={setPercent}
                                nullable
                                min={1}
                                max={99}
                                suffix="٪"
                            />
                        </Field>
                    )}
                    <PricePreview
                        regular={deal.regular_price}
                        price={effectivePrice}
                        discount={discount}
                        format={money.format}
                        locale={locale}
                    />
                </section>

                <section className="flex flex-col gap-3 border-border-subtle border-t pt-4" aria-labelledby="deal-window-title">
                    <h3 id="deal-window-title" className="font-semibold text-body">
                        {t("windowTitle")}
                    </h3>
                    <ScheduleField id="deal-start" label={t("startsAt")} value={start} onChange={setStart} />
                    <ScheduleField
                        id="deal-end"
                        dateId={END_DATE_ID}
                        label={t("endsAt")}
                        value={end}
                        invalid={inverted}
                        onChange={setEnd}
                    />
                    {inverted ? <p className="text-danger text-meta">{t("invertedWindow")}</p> : null}
                </section>

                <section className="flex flex-col gap-3 border-border-subtle border-t pt-4" aria-labelledby="deal-stock-title">
                    <h3 id="deal-stock-title" className="font-semibold text-body">
                        {t("stockTitle")}
                    </h3>
                    <FieldGrid className="md:grid-cols-2">
                        <Field label={t("cap")} htmlFor="deal-cap">
                            <NumberField
                                id="deal-cap"
                                value={cap}
                                onValueChange={setCap}
                                nullable
                                min={1}
                                placeholder={t("uncapped")}
                            />
                        </Field>
                        <Field label={t("perOrderLimit")} htmlFor="deal-limit">
                            <NumberField
                                id="deal-limit"
                                value={limit}
                                onValueChange={setLimit}
                                nullable
                                min={1}
                                placeholder={t("noLimit")}
                            />
                        </Field>
                    </FieldGrid>
                    <div className="flex flex-col gap-1.5">
                        <p className="text-meta text-muted-foreground tabular-nums">
                            {cap === null
                                ? t("soldUncapped", { sold: formatNumber(deal.quantity_sold, locale) })
                                : t("soldOfCap", {
                                      sold: formatNumber(deal.quantity_sold, locale),
                                      cap: formatNumber(cap, locale),
                                  })}
                        </p>
                        {progress !== null ? (
                            <div aria-hidden="true" className="h-1 w-full overflow-hidden rounded-full bg-inset">
                                <div className="h-full rounded-full bg-foreground/40" style={{ width: `${progress}%` }} />
                            </div>
                        ) : null}
                    </div>
                </section>
            </form>
            <SheetFooter className="border-border border-t px-4 py-3">
                <Button type="button" variant="ghost" onClick={() => close({ discard: true })} disabled={update.isPending}>
                    {t("cancel")}
                </Button>
                <Button
                    variant="primary"
                    type="submit"
                    form="deal-sheet-form"
                    isLoading={update.isPending}
                    disabledReason={
                        effectivePrice === null
                            ? t("priceRequired")
                            : tooHigh
                              ? t("priceTooHigh")
                              : inverted
                                ? t("invertedWindow")
                                : undefined
                    }
                >
                    {t("save")}
                </Button>
            </SheetFooter>
        </SheetGuard>
    );
}

/** "12,000,000 → 9,870,000 (−20%)": the live preview under a price field (display only). */
export function PricePreview({
    regular,
    price,
    discount,
    format,
    locale,
}: {
    regular: number | null;
    price: number | null;
    discount: number | null;
    format: (minor: number) => string;
    locale: Locale;
}) {
    const t = useTranslations("Marketing.deals.sheet");
    if (regular === null) return null;
    return (
        <p
            className="flex flex-wrap items-center gap-1.5 text-muted-foreground text-meta tabular-nums"
            data-testid="deal-price-preview"
        >
            <span className="line-through">{format(regular)}</span>
            <span aria-hidden="true" className="inline-block rtl:rotate-180">
                →
            </span>
            <span className="font-medium text-foreground">{price === null ? "—" : format(price)}</span>
            {discount !== null ? (
                <span className="rounded bg-sale-subtle px-1 font-medium text-sale">
                    {t("discount", { percent: formatNumber(discount, locale) })}
                </span>
            ) : null}
        </p>
    );
}
