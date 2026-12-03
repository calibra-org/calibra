"use client";

import { fillGrowClass, SettledTableBody } from "@raayti/panel-kit";
import { useLocale, useTranslations } from "next-intl";
import { parseAsBoolean, parseAsInteger, parseAsString, parseAsStringLiteral, useQueryStates } from "nuqs";
import { useCallback, useState } from "react";

import { DebouncedSearch, Pager, SubTabs } from "#/components/billing/ListParts";
import { subscriptionStatusTone } from "#/components/billing/SubscriptionCard";
import { ListFrame } from "#/components/ListFrame";
import { Money } from "#/components/Money";
import { ShopNameCell } from "#/components/shop/ShopCells";
import { StatusPill } from "#/components/StatusPill";
import { Button, IconButton } from "#/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "#/components/ui/dropdown-menu";
import { EmptyState } from "#/components/ui/empty-state";
import { Skeleton } from "#/components/ui/skeleton";
import { Table, TableCell, TableHead, TableHeader, TableRow } from "#/components/ui/table";
import { ExternalLink, Info, MoreHorizontal, Pencil, Receipt, TriangleAlert, X } from "#/icons";
import { formatCalendarDate } from "#/lib/format";
import { useRouter } from "#/lib/i18n/navigation";
import { useSubscriptions } from "#/lib/queries";
import { routes } from "#/lib/routes";

export const SUBSCRIPTION_TABS = ["all", "trialing", "past_due", "trial_ending", "canceled"] as const;

const DISMISS_KEY = "raayti-console-backfill-banner-dismissed";

const urlState = {
    sq: parseAsString.withDefault(""),
    stab: parseAsStringLiteral(SUBSCRIPTION_TABS).withDefault("all"),
    spage: parseAsInteger.withDefault(1),
    review: parseAsBoolean.withDefault(false),
};

function readDismissed(): boolean {
    try {
        return window.localStorage.getItem(DISMISS_KEY) === "1";
    } catch {
        return false;
    }
}

/**
 * Billing hub → Subscriptions (§6.5): sub-tabs with counts, search, and the backfill banner that
 * points at migrated subscriptions still waiting for auto-invoicing review. Filters live in the URL.
 */
export function SubscriptionsTab() {
    const t = useTranslations("Subscriptions");
    const tc = useTranslations("Common");
    const locale = useLocale();
    const router = useRouter();
    const [{ sq, stab, spage, review }, setUrl] = useQueryStates(urlState);
    const [dismissed, setDismissed] = useState(readDismissed);
    const list = useSubscriptions({ page: spage, q: sq || undefined, tab: stab, autoInvoiceOff: review });
    const rows = list.data?.data ?? [];
    const meta = list.data?.meta;
    const onSearch = useCallback((q: string) => void setUrl({ sq: q || null, spage: null }), [setUrl]);

    function dismiss() {
        setDismissed(true);
        try {
            window.localStorage.setItem(DISMISS_KEY, "1");
        } catch {
            /* private mode: the banner just comes back next visit */
        }
    }

    return (
        <div className={`flex flex-col gap-4 ${fillGrowClass}`}>
            {meta && meta.auto_invoice_off > 0 && !dismissed && !review ? (
                <div className="flex flex-wrap items-center gap-2 rounded-lg border border-info-border bg-info-subtle px-4 py-2.5 text-sm">
                    <Info className="size-4 text-info" aria-hidden="true" />
                    <span>{t("backfillBanner", { count: meta.auto_invoice_off })}</span>
                    <Button size="sm" variant="outline" onClick={() => void setUrl({ review: true, stab: null, spage: null })}>
                        {t("backfillReview")}
                    </Button>
                    <IconButton variant="ghost" size="xs" className="ms-auto" aria-label={tc("dismiss")} onClick={dismiss}>
                        <X className="size-4" aria-hidden="true" />
                    </IconButton>
                </div>
            ) : null}

            <SubTabs
                tabs={SUBSCRIPTION_TABS}
                value={stab}
                counts={meta?.tab_counts}
                label={t("tabsLabel")}
                labelFor={(key) => t(`tab_${key}`)}
                onChange={(key) => void setUrl({ stab: key === "all" ? null : key, spage: null })}
            />

            <div className="flex flex-wrap items-center gap-2">
                <DebouncedSearch value={sq} onCommit={onSearch} placeholder={t("search")} />
                {review ? (
                    <Button size="sm" variant="outline" onClick={() => void setUrl({ review: null, spage: null })}>
                        {t("autoInvoiceOffFilter")}
                        <X className="size-3.5" aria-hidden="true" />
                    </Button>
                ) : null}
            </div>

            <ListFrame busy={list.isPlaceholderData} rows={rows.length} meta={meta} pending={list.isPending}>
                {list.isError ? (
                    <EmptyState
                        icon={TriangleAlert}
                        title={tc("errorTitle")}
                        description={tc("error")}
                        action={
                            <Button variant="outline" onClick={() => list.refetch()}>
                                {tc("retry")}
                            </Button>
                        }
                    />
                ) : !list.isPending && rows.length === 0 ? (
                    <EmptyState icon={Receipt} title={t("empty")} />
                ) : (
                    <div className="mission-panel overflow-hidden">
                        <Table className="console-table">
                            <TableHeader>
                                <TableRow>
                                    <TableHead>{t("colShop")}</TableHead>
                                    <TableHead>{t("plan")}</TableHead>
                                    <TableHead>{t("cycle")}</TableHead>
                                    <TableHead className="text-end">{t("price")}</TableHead>
                                    <TableHead className="text-end">{t("colMrr")}</TableHead>
                                    <TableHead>{t("colStatus")}</TableHead>
                                    <TableHead>{t("colPeriodEnd")}</TableHead>
                                    <TableHead>{t("autoInvoice")}</TableHead>
                                    <TableHead className="console-sticky-end">
                                        <span className="sr-only">{t("colActions")}</span>
                                    </TableHead>
                                </TableRow>
                            </TableHeader>
                            <SettledTableBody>
                                {list.isPending
                                    ? ["a", "b", "c", "d", "e"].map((k) => (
                                          <TableRow key={k}>
                                              <TableCell colSpan={9}>
                                                  <Skeleton className="h-5 w-full" />
                                              </TableCell>
                                          </TableRow>
                                      ))
                                    : rows.map((row) => (
                                          <TableRow key={row.id} className="transition-colors hover:bg-accent">
                                              <TableCell>
                                                  <ShopNameCell
                                                      id={row.tenant.id}
                                                      name={row.tenant.name}
                                                      slug={row.tenant.slug}
                                                  />
                                              </TableCell>
                                              <TableCell>{row.plan.name}</TableCell>
                                              <TableCell>{t(`cycle_${row.billing_cycle}`)}</TableCell>
                                              <TableCell className="text-end">
                                                  <Money value={row.effective_price} />
                                              </TableCell>
                                              <TableCell className="text-end">
                                                  <Money value={row.mrr_contribution} />
                                              </TableCell>
                                              <TableCell>
                                                  <StatusPill tone={subscriptionStatusTone(row.status)}>
                                                      {t(`status_${row.status}`)}
                                                  </StatusPill>
                                              </TableCell>
                                              <TableCell className="text-xs">
                                                  <div>{formatCalendarDate(row.current_period_end, locale)}</div>
                                                  {row.next_invoice_on ? (
                                                      <div className="text-muted-foreground">
                                                          {t("nextInvoiceShort", {
                                                              date: formatCalendarDate(row.next_invoice_on, locale),
                                                          })}
                                                      </div>
                                                  ) : null}
                                              </TableCell>
                                              <TableCell>
                                                  <StatusPill tone={row.auto_invoice ? "success" : "neutral"}>
                                                      {row.auto_invoice ? t("on") : t("off")}
                                                  </StatusPill>
                                              </TableCell>
                                              <TableCell className="console-sticky-end text-end">
                                                  <DropdownMenu>
                                                      <DropdownMenuTrigger
                                                          render={
                                                              <IconButton variant="ghost" aria-label={t("colActions")}>
                                                                  <MoreHorizontal className="size-4" aria-hidden="true" />
                                                              </IconButton>
                                                          }
                                                      />
                                                      <DropdownMenuContent>
                                                          <DropdownMenuItem
                                                              onClick={() =>
                                                                  router.push(
                                                                      routes.tenants.detail.generate(
                                                                          { id: row.tenant.id },
                                                                          { tab: "billing" },
                                                                      ),
                                                                  )
                                                              }
                                                          >
                                                              <Pencil className="size-4" aria-hidden="true" />
                                                              {t("edit")}
                                                          </DropdownMenuItem>
                                                          <DropdownMenuItem
                                                              onClick={() =>
                                                                  router.push(
                                                                      routes.tenants.detail.generate({ id: row.tenant.id }),
                                                                  )
                                                              }
                                                          >
                                                              <ExternalLink className="size-4" aria-hidden="true" />
                                                              {t("openShop")}
                                                          </DropdownMenuItem>
                                                      </DropdownMenuContent>
                                                  </DropdownMenu>
                                              </TableCell>
                                          </TableRow>
                                      ))}
                            </SettledTableBody>
                        </Table>
                    </div>
                )}
            </ListFrame>
            {meta ? (
                <Pager
                    page={meta.page}
                    limit={meta.limit}
                    total={meta.total}
                    lastPage={meta.lastPage}
                    onPage={(p) => void setUrl({ spage: p })}
                />
            ) : null}
        </div>
    );
}
