import { CircleCheck, CircleX, Copy, Hourglass, type LucideIcon, Package, RotateCw, Sparkles, Truck, Wallet } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";

import type { CardProduct } from "#/lib/client/card-product";
import { localDigits } from "#/lib/format";
import type { CheckoutFailedModel, CheckoutSuccessModel, FailedQuery } from "#/lib/page-models/checkout";
import { routes } from "#/lib/routes";
import { cn } from "#/templates/bazaar/lib/cn";

import { AmountSkeleton } from "../cart/skeleton-parts";
import { AccountWelcomeNote } from "../checkout/account-welcome";
import { ORDER_NUMBER_BOX, ORDER_NUMBER_ICON, ORDER_NUMBER_TEXT } from "../checkout/frame";
import { NextOrderRailLazy } from "../checkout/next-order-lazy";
import { AutoRecheck, OrderNumberCopy, RetryPaymentPanel } from "../checkout/result-parts";
import { RailCardsSkeleton } from "../home/rail-cards-skeleton";
import { RECS_NOTE_SPACE } from "../home/recs-note-space";
import { RAIL_CARDS_SHOWN } from "../home/shapes";
import { RAIL_SECTION } from "../product/card-frame";
import { Amount } from "../ui/amount";
import { Button, ButtonLink } from "../ui/button";
import { LabelSkeleton, Skeleton, SkeletonText } from "../ui/feedback";
import { Container, SectionHeader } from "../ui/layout";
import { Notice } from "../ui/notice";

type ResultTone = "success" | "warning" | "danger" | "loading";

const TONE: Record<ResultTone, string> = {
    success: "bg-success-soft text-success-ink ring-success-soft/50",
    warning: "bg-warning-soft text-warning-ink ring-warning-soft/50",
    danger: "bg-danger-soft text-danger-ink ring-danger-soft/50",
    loading: "bg-muted text-muted-foreground ring-muted/50",
};

/**
 * The shared frame of every checkout result: a centred card on desktop, a full-width page on
 * phones, with the outcome icon in a tinted ring, the headline and the body, then the page's own
 * content and its actions (stacked full-width on phones).
 */
function ResultFrame({
    tone,
    icon: Icon,
    title,
    titleAs: Title = "h1",
    body,
    children,
    actions,
    after,
}: {
    tone: ResultTone;
    /** Left out while the outcome is not known yet. */
    icon?: LucideIcon;
    /** `div` while the headline is still loading. */
    titleAs?: "h1" | "div";
    title: ReactNode;
    body: ReactNode;
    children?: ReactNode;
    actions: ReactNode;
    /** Below the result box (the order confirmation's "For your next order"). */
    after?: ReactNode;
}) {
    return (
        <Container className="py-6 lg:py-12">
            <div className="mx-auto max-w-lg text-center lg:rounded-tile lg:border lg:border-divider lg:bg-surface lg:p-10 lg:shadow-xs">
                <div className={cn("mx-auto mb-5 grid size-18 place-items-center rounded-full ring-8", TONE[tone])}>
                    {Icon ? <Icon aria-hidden="true" className="size-9" strokeWidth={1.8} /> : null}
                </div>
                <Title className="text-headline font-extrabold text-foreground">{title}</Title>
                <p className="mx-auto mt-2 max-w-md text-body leading-7 text-muted-foreground">{body}</p>
                {children ? <div className="mt-6 space-y-5">{children}</div> : null}
                <div className="mt-8 flex flex-col gap-2 sm:flex-row sm:justify-center">{actions}</div>
            </div>
            {after ? <div className="mt-8 lg:mt-12">{after}</div> : null}
        </Container>
    );
}

/** A label/value list (status, total, payment) in one bordered box. */
function FactList({ rows }: { rows: { label: ReactNode; value: ReactNode }[] }) {
    if (rows.length === 0) return null;
    return (
        <dl className="divide-y divide-divider rounded-tile border border-divider text-body-sm">
            {rows.map((row, index) => (
                <div key={index} className="flex items-center justify-between gap-3 px-4 py-3">
                    <dt className="text-muted-foreground">{row.label}</dt>
                    <dd className="font-semibold text-foreground">{row.value}</dd>
                </div>
            ))}
        </dl>
    );
}

/** "What happens next": one line per step, with the step's icon. */
function NextSteps({ steps }: { steps: { icon: LucideIcon; text: string }[] }) {
    const t = useTranslations("bazaar.checkout.result");
    return (
        <section aria-label={t("nextSteps")} className="rounded-tile bg-muted p-4 text-start">
            <h2 className="mb-3 text-body font-bold text-foreground">{t("nextSteps")}</h2>
            <ol className="space-y-2.5">
                {steps.map((step) => (
                    <li key={step.text} className="flex items-start gap-2.5 text-body-sm leading-6 text-foreground/85">
                        <step.icon aria-hidden="true" className="mt-0.5 size-4.5 shrink-0 text-accent-ink" />
                        {step.text}
                    </li>
                ))}
            </ol>
        </section>
    );
}

/**
 * `/checkout/success`: the order number as a copyable token, the signed-in shopper's order facts
 * (status, total, payment method), bank-transfer payee details, what happens next for the chosen
 * method, and the way into the order or back to the shop.
 */
export function CheckoutSuccessView({
    model,
    nextOrder,
    recsActive = false,
}: {
    model: CheckoutSuccessModel;
    /** The public fallback of "For your next order" (W13): the shop's best sellers and their basis. */
    nextOrder?: { fallback: CardProduct[]; rankedBy: "sales" | "engagement" };
    /** Personal recommendations are live for this shop: without it the rail keeps its public list and asks for nothing. */
    recsActive?: boolean;
}) {
    const t = useTranslations("result");
    const th = useTranslations("bazaar.home");
    const tb = useTranslations("bazaar.checkout.result");
    const ts = useTranslations("status");
    const tk = useTranslations("checkout");
    const locale = useLocale();
    const { order, methodCode, methodName, offline, bank, signedIn, orderNumber } = model;
    const shown = localDigits(orderNumber ?? "", locale);
    let body = t("successBody", { number: shown });
    let next = tb("nextPaid");
    if (methodCode === "cod") {
        body = t("codBody", { number: shown });
        next = tb("nextCod");
    } else if (methodCode === "bank_transfer") {
        body = t("bankBody", { number: shown });
        next = tb("nextBank");
    }
    const rows = order
        ? [
              { label: tb("status"), value: ts.has(order.status) ? ts(order.status) : order.status },
              ...(methodName ? [{ label: tk("payment"), value: methodName }] : []),
              { label: tb("total"), value: <Amount value={order.grand_total} size="sm" /> },
          ]
        : [];
    return (
        <ResultFrame
            tone={methodCode === "bank_transfer" ? "warning" : "success"}
            icon={methodCode === "bank_transfer" ? Hourglass : CircleCheck}
            title={offline ? t("offlineTitle") : t("successTitle")}
            body={body}
            after={
                nextOrder && nextOrder.fallback.length > 0 ? (
                    <NextOrderRailLazy
                        placeholder={<NextOrderSkeleton />}
                        enabled={recsActive}
                        fallback={nextOrder.fallback}
                        fallbackTitle={nextOrder.rankedBy === "sales" ? th("bestSellers") : th("mostViewed")}
                        fallbackHref={routes.products.generate(undefined, { sort: "popularity" })}
                        copy={{
                            why: th("dealsForYou.why"),
                            whyBody: th("dealsForYou.whyBody"),
                            close: th("dealsForYou.close"),
                            switchLabel: th("recsControls.switch"),
                            switchHint: th("recsControls.switchHint"),
                            notInterested: th("recsControls.notInterested"),
                            hidden: th("recsControls.hidden"),
                            title: th("forYou.title"),
                            because: th.raw("forYou.because") as string,
                            subtitle: th("forYou.subtitle"),
                            nextOrder: tb("nextOrder"),
                            nextOrderSubtitle: tb("nextOrderSubtitle"),
                        }}
                    />
                ) : null
            }
            actions={
                <>
                    {order ? (
                        <ButtonLink href={routes.account.order.generate({ id: order.id })} size="lg">
                            {t("viewOrder")}
                        </ButtonLink>
                    ) : signedIn ? (
                        <ButtonLink href={routes.account.orders.generate()} size="lg">
                            {t("myOrders")}
                        </ButtonLink>
                    ) : null}
                    <ButtonLink href={routes.home.generate()} variant="outline" size="lg">
                        {t("backToShop")}
                    </ButtonLink>
                </>
            }
        >
            {orderNumber ? <OrderNumberCopy value={orderNumber} shown={shown} /> : null}
            <AccountWelcomeNote signedIn={signedIn} />
            <FactList rows={rows} />
            {bank && (bank.iban || bank.account_name) ? (
                <div className="space-y-2 text-start">
                    <p className="text-body-sm font-bold text-foreground">{tb("transferTo")}</p>
                    <FactList
                        rows={[
                            ...(bank.iban
                                ? [
                                      {
                                          label: <bdi>{tk("iban")}</bdi>,
                                          value: (
                                              <span dir="ltr" className="font-mono">
                                                  {bank.iban}
                                              </span>
                                          ),
                                      },
                                  ]
                                : []),
                            ...(bank.account_name ? [{ label: tk("accountName"), value: bank.account_name }] : []),
                            ...(bank.bank_name ? [{ label: tk("bankName"), value: bank.bank_name }] : []),
                        ]}
                    />
                </div>
            ) : null}
            <NextSteps
                steps={[
                    { icon: methodCode === "cod" ? Wallet : Package, text: next },
                    { icon: Truck, text: tb("nextPaid") },
                ].filter((step, index, all) => all.findIndex((s) => s.text === step.text) === index)}
            />
            {!signedIn ? (
                <Notice tone="info" className="text-start">
                    {tb("guestKeep")}
                </Notice>
            ) : null}
        </ResultFrame>
    );
}

/**
 * `/checkout/failed`: a failed payment shows the translated reason, the "nothing was charged"
 * reassurance and pay-again with the checkout's payment cards; `verify_pending` is the "confirming
 * payment" state (it re-checks on its own and offers a manual re-check); an order that got paid in
 * the meantime says so instead of offering to pay again.
 */
export function CheckoutFailedView({ model, query }: { model: CheckoutFailedModel; query: FailedQuery }) {
    const t = useTranslations("result");
    const tr = useTranslations("reasons");
    const ts = useTranslations("status");
    const tb = useTranslations("bazaar.checkout.result");
    const locale = useLocale();
    const { reason, pending, status, orderId, paidMeanwhile, methods, orderKey, orderNumber } = model;
    const number = localDigits(orderNumber ?? "", locale);
    const recheck = new URLSearchParams(
        Object.entries(query).filter((entry): entry is [string, string] => typeof entry[1] === "string"),
    );
    let tone: ResultTone = "danger";
    let Icon: LucideIcon = CircleX;
    if (paidMeanwhile) {
        tone = "success";
        Icon = CircleCheck;
    } else if (pending) {
        tone = "warning";
        Icon = Hourglass;
    }
    return (
        <ResultFrame
            tone={tone}
            icon={Icon}
            title={pending ? t("pendingTitle") : t("failedTitle")}
            body={pending ? t("pendingBody", { number }) : t("failedBody", { number })}
            actions={
                <>
                    {pending && !paidMeanwhile ? (
                        <ButtonLink href={routes.checkout.failed.generate(undefined, recheck)} variant="outline" size="lg">
                            {t("checkAgain")}
                        </ButtonLink>
                    ) : null}
                    {orderId ? (
                        <ButtonLink href={routes.account.order.generate({ id: orderId })} variant="outline" size="lg">
                            {t("viewOrder")}
                        </ButtonLink>
                    ) : null}
                    <ButtonLink href={routes.home.generate()} variant="ghost" size="lg">
                        {t("backToShop")}
                    </ButtonLink>
                </>
            }
        >
            {orderNumber ? <OrderNumberCopy value={orderNumber} shown={number} /> : null}
            {status ? <FactList rows={[{ label: t("orderStatus"), value: ts.has(status) ? ts(status) : status }]} /> : null}
            {paidMeanwhile ? (
                <Notice tone="success" live className="text-start">
                    {t("paidMeanwhile")}
                </Notice>
            ) : null}
            {!pending && !paidMeanwhile ? (
                <Notice
                    tone="danger"
                    title={t("reason", { reason: tr.has(reason) ? tr(reason) : tr("unknown") })}
                    className="text-start"
                >
                    <span data-testid="failure-reason">{tb("noCharge")}</span>
                </Notice>
            ) : null}
            {pending && !paidMeanwhile ? <AutoRecheck seconds={10} times={12} /> : null}
            {!pending && !paidMeanwhile && orderKey ? <RetryPaymentPanel orderKey={orderKey} methods={methods} /> : null}
        </ResultFrame>
    );
}

const NEXT_ORDER_CARDS = Array.from({ length: RAIL_CARDS_SHOWN }, () => ({}));

/** The rail under the confirmation, at its own size (with the source line `PersonalRail` reserves), until its code and list are there. */
function NextOrderSkeleton() {
    return (
        <div aria-hidden="true" className={RAIL_SECTION}>
            <SectionHeader title={<SkeletonText widths={["w-36"]} />} icon={Sparkles} />
            <span className={RECS_NOTE_SPACE.plain} />
            <RailCardsSkeleton cards={NEXT_ORDER_CARDS} />
        </div>
    );
}

/** The copyable order number's box, with its label. */
function OrderNumberSkeleton() {
    const t = useTranslations("bazaar.checkout.result");
    return (
        <div className={ORDER_NUMBER_BOX}>
            <span className="flex flex-col items-start">
                <span className="text-caption text-muted-foreground">{t("orderNumber")}</span>
                <SkeletonText className={ORDER_NUMBER_TEXT} widths={["w-16"]} />
            </span>
            <span aria-hidden="true" className={`${ORDER_NUMBER_ICON} bg-surface text-muted-foreground`}>
                <Copy className="size-4" />
            </span>
        </div>
    );
}

/** The headline and the body of a result that is not known yet. */
function loadingWords(bodyLines: 1 | 2) {
    return {
        tone: "loading",
        titleAs: "div",
        title: <SkeletonText className="mx-auto w-64" />,
        body: <SkeletonText className="[&>span]:mx-auto" lines={bodyLines} widths={["w-full", "w-40"]} />,
    } as const;
}

/**
 * `/checkout/success` while it loads: the outcome stays open (a transfer is not a payment yet), the rest
 * is what the page always has. A shopper who was signed in last time gets the order's facts and its
 * button, a guest the "keep this number" note.
 */
export function CheckoutSuccessSkeleton() {
    const t = useTranslations("result");
    const tb = useTranslations("bazaar.checkout.result");
    const tk = useTranslations("checkout");
    const tc = useTranslations("bazaar.common");
    return (
        <div aria-busy="true">
            <output className="sr-only">{tc("loading")}</output>
            <ResultFrame
                {...loadingWords(1)}
                after={<NextOrderSkeleton />}
                actions={
                    <>
                        <Skeleton className="hidden h-12 w-full in-data-shopper:block sm:w-34" />
                        <ButtonLink href={routes.home.generate()} variant="outline" size="lg">
                            {t("backToShop")}
                        </ButtonLink>
                    </>
                }
            >
                <OrderNumberSkeleton />
                <div className="hidden in-data-shopper:block">
                    <FactList
                        rows={[
                            { label: tb("status"), value: <SkeletonText className="w-20" /> },
                            { label: tk("payment"), value: <SkeletonText className="w-16" /> },
                            { label: tb("total"), value: <AmountSkeleton size="sm" /> },
                        ]}
                    />
                </div>
                <NextSteps steps={[{ icon: Package, text: tb("nextPaid") }]} />
                <div className="in-data-shopper:hidden">
                    <Notice tone="info" live={false} className="text-start">
                        {tb("guestKeep")}
                    </Notice>
                </div>
            </ResultFrame>
        </div>
    );
}

/**
 * `/checkout/failed` while it loads: the outcome stays open (the bank may still be settling), under it the
 * reason's box and "pay again" with its methods.
 */
export function CheckoutFailedSkeleton() {
    const t = useTranslations("result");
    const tb = useTranslations("bazaar.checkout.result");
    const tc = useTranslations("bazaar.common");
    return (
        <div aria-busy="true">
            <output className="sr-only">{tc("loading")}</output>
            <ResultFrame
                {...loadingWords(2)}
                actions={
                    <>
                        <Skeleton className="hidden h-12 w-full in-data-shopper:block sm:w-34" />
                        <ButtonLink href={routes.home.generate()} variant="ghost" size="lg">
                            {t("backToShop")}
                        </ButtonLink>
                    </>
                }
            >
                <OrderNumberSkeleton />
                <div className="hidden in-data-shopper:block">
                    <FactList rows={[{ label: t("orderStatus"), value: <SkeletonText className="w-20" /> }]} />
                </div>
                <Notice tone="neutral" live={false} title={<SkeletonText widths={["w-40"]} />} className="text-start">
                    <LabelSkeleton>{tb("noCharge")}</LabelSkeleton>
                </Notice>
                <div inert className="space-y-3 text-start">
                    <p className="text-body font-bold text-foreground">{t("retryWith")}</p>
                    <div className="grid gap-2">
                        {[0, 1].map((method) => (
                            <div key={method} className="flex items-center gap-3 rounded-tile border border-border p-3">
                                <span className="size-5 shrink-0 rounded-full border-2 border-border" />
                                <Skeleton className="size-10 shrink-0 rounded-card" />
                                <div className="min-w-0 flex-1">
                                    <SkeletonText className="text-body" widths={["w-28"]} />
                                    <SkeletonText className="text-body-sm" widths={["w-40"]} />
                                </div>
                            </div>
                        ))}
                    </div>
                    <Button block size="lg" iconStart={<RotateCw aria-hidden="true" className="size-4.5" />}>
                        {t("retryPayment")}
                    </Button>
                </div>
            </ResultFrame>
        </div>
    );
}
