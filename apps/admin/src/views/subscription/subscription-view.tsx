import { toPersianDigits } from "@raayti/shared/digits";
import type { Locale } from "@raayti/shared/i18n";
import { formatMoney, type MoneyFormatConfig } from "@raayti/shared/money";
import { getTranslations } from "next-intl/server";

import { InfoRow } from "#/components/InfoRow";
import { PageHeader } from "#/components/PageHeader";
import { StatusBadge, type StatusTone } from "#/components/StatusBadge";
import { Button, Anchor } from "#/components/ui/button";
import { Card } from "#/components/ui/card";
import { Phone, TriangleAlert } from "#/icons";
import { formatWithPattern } from "#/lib/format";
import type { ShopSubscription } from "#/lib/shop/subscription";
import { ReportProblemButton } from "#/views/support/report-problem-button";

/**
 * Platform invoices are stored in Rial minor units and always read in toman, whatever the shop's own
 * money settings say (those format the shop's prices, not Raayti's bill).
 */
const PLATFORM_MONEY: MoneyFormatConfig = {
    symbol: "تومان",
    position: "right_space",
    thousandSep: "٬",
    decimalSep: "٫",
    decimals: 0,
    baseRatio: 10,
};

const STATUS_TONE: Record<string, StatusTone> = {
    trialing: "info",
    active: "success",
    past_due: "warning",
    canceled: "neutral",
    trial_expired: "warning",
};

/**
 * The status the owner reads: a trial the job has closed reads as ended (warning), not as the raw
 * `trialing` the subscription still carries until the post-trial invoice is paid.
 */
function displayStatus(subscription: ShopSubscription | null): string | null {
    if (!subscription) return null;
    if (subscription.paused_reason === "trial_expired") return "trial_expired";
    return subscription.status;
}

/** A `YYYY-MM-DD` billing date as a calendar date (read at noon, so no timezone moves the day). */
function day(date: string | null, locale: Locale): string | null {
    return date ? formatWithPattern(`${date}T12:00:00`, "d MMMM yyyy", locale) : null;
}

function digits(value: string, locale: Locale): string {
    return locale === "fa" ? toPersianDigits(value) : value;
}

function money(minor: number, locale: Locale): string {
    if (locale === "fa") return formatMoney(minor, PLATFORM_MONEY, { locale });
    return formatMoney(minor, { ...PLATFORM_MONEY, symbol: "Toman", thousandSep: ",", decimalSep: "." }, { locale });
}

/** A card number in groups of four (`6037 9918 …`), the way it is printed on the card. */
function groupCard(value: string): string {
    return value.replace(/\D/g, "").replace(/(\d{4})(?=\d)/g, "$1 ");
}

type Invoice = NonNullable<ShopSubscription["open_invoices"]>[number];

/** The invoice's second line: its period and its due date, whichever it has, joined by a dot. */
function invoiceMeta(invoice: Invoice, locale: Locale, t: Awaited<ReturnType<typeof getTranslations<"Subscription">>>): string {
    const parts: string[] = [];
    if (invoice.period_start && invoice.period_end) {
        parts.push(
            t("invoices.period", { start: day(invoice.period_start, locale) ?? "", end: day(invoice.period_end, locale) ?? "" }),
        );
    }
    if (invoice.due_at) parts.push(t("invoices.due", { date: day(invoice.due_at, locale) ?? "" }));
    return parts.join(" · ");
}

/** A Latin-script value (card number, IBAN) isolated left to right inside Persian text. */
function Ltr({ children }: { children: string }) {
    return (
        <bdi dir="ltr" className="font-mono tabular-nums">
            {children}
        </bdi>
    );
}

/**
 * The shop's own subscription (PLAN 8.6): status, trial end, the trial pause, the open invoices and
 * how to pay them. Read-only and server-rendered. Online payment is not built yet (8.6b), so the
 * pay button calls the platform's support phone (its number shown beside it for desktop) and an operator records the payment in the console,
 * which reopens a storefront the trial end closed.
 */
export async function SubscriptionView({ subscription, locale }: { subscription: ShopSubscription | null; locale: Locale }) {
    const t = await getTranslations("Subscription");
    const status = displayStatus(subscription);
    const invoices = subscription?.open_invoices ?? [];
    const payTo = subscription?.pay_to;
    const supportPhone = payTo?.support_phone?.trim() || null;
    const hasBankDetails = Boolean(payTo?.bank_card_number || payTo?.bank_iban);
    const none = t("overview.none");

    return (
        <div className="flex flex-col gap-4">
            <PageHeader
                title={t("title")}
                subtitle={subscription?.plan_name ? t("subtitle", { plan: subscription.plan_name }) : t("subtitleNoPlan")}
                badges={
                    <StatusBadge tone={status ? (STATUS_TONE[status] ?? "neutral") : "neutral"}>
                        {status ? t(`status.${status}`) : t("status.none")}
                    </StatusBadge>
                }
                actions={<ReportProblemButton subject="billing" entry={{ topic: "billing" }} />}
            />

            {subscription?.paused_reason === "trial_expired" ? (
                <div className="flex items-start gap-3 rounded-lg bg-warning-subtle px-4 py-3 text-ui">
                    <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
                    <div className="flex flex-col gap-0.5">
                        <p className="font-medium text-foreground">{t("paused.title")}</p>
                        <p className="text-muted-foreground">{t("paused.body")}</p>
                    </div>
                </div>
            ) : null}

            <div className="grid gap-4 lg:grid-cols-2">
                <Card title={t("overview.title")}>
                    <InfoRow label={t("overview.status")} value={status ? t(`status.${status}`) : t("status.none")} />
                    <InfoRow label={t("overview.plan")} value={subscription?.plan_name ?? none} />
                    <InfoRow label={t("overview.trialEnds")} value={day(subscription?.trial_ends_at ?? null, locale) ?? none} />
                    <InfoRow
                        label={t("overview.periodEnds")}
                        value={day(subscription?.current_period_end ?? null, locale) ?? none}
                    />
                </Card>

                <Card title={t("invoices.title")}>
                    {invoices.length === 0 ? (
                        <p className="py-2 text-ui text-muted-foreground">{t("invoices.empty")}</p>
                    ) : (
                        <ul className="flex flex-col">
                            {invoices.map((invoice) => (
                                <li
                                    key={invoice.id}
                                    className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-border border-b py-2 last:border-b-0"
                                >
                                    <div className="flex min-w-0 flex-col gap-0.5">
                                        <span className="text-ui font-medium text-foreground">
                                            {invoice.number
                                                ? t("invoices.number", { number: digits(invoice.number, locale) })
                                                : t("invoices.draftNumber")}
                                        </span>
                                        <span className="text-meta text-muted-foreground">{invoiceMeta(invoice, locale, t)}</span>
                                    </div>
                                    <span
                                        className="text-ui font-medium tabular-nums text-foreground"
                                        title={t("invoices.amount")}
                                    >
                                        {money(invoice.amount_due, locale)}
                                    </span>
                                </li>
                            ))}
                        </ul>
                    )}
                </Card>
            </div>

            {invoices.length > 0 ? (
                <Card
                    title={t("pay.title")}
                    description={t("pay.body")}
                    footer={
                        supportPhone ? (
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                                <Button
                                    variant="primary"
                                    size="sm"
                                    render={<Anchor href={`tel:${supportPhone.replace(/[^\d+]/g, "")}`} />}
                                >
                                    <Phone aria-hidden="true" />
                                    {t("pay.action")}
                                </Button>
                                <span className="text-ui text-foreground">
                                    <Ltr>{digits(supportPhone, locale)}</Ltr>
                                </span>
                            </div>
                        ) : (
                            <p className="text-ui text-muted-foreground">{t("pay.noSupport")}</p>
                        )
                    }
                >
                    {hasBankDetails ? (
                        <>
                            {payTo?.bank_card_number ? (
                                <InfoRow
                                    label={t("pay.card")}
                                    value={<Ltr>{digits(groupCard(payTo.bank_card_number), locale)}</Ltr>}
                                />
                            ) : null}
                            {payTo?.bank_iban ? <InfoRow label={t("pay.iban")} value={<Ltr>{payTo.bank_iban}</Ltr>} /> : null}
                            {payTo?.bank_account_holder ? (
                                <InfoRow label={t("pay.holder")} value={payTo.bank_account_holder} />
                            ) : null}
                            {payTo?.bank_name ? <InfoRow label={t("pay.bank")} value={payTo.bank_name} /> : null}
                            {supportPhone ? (
                                <InfoRow label={t("pay.support")} value={<Ltr>{digits(supportPhone, locale)}</Ltr>} />
                            ) : null}
                        </>
                    ) : (
                        <p className="py-2 text-ui text-muted-foreground">{t("pay.noDetails")}</p>
                    )}
                </Card>
            ) : null}
        </div>
    );
}
