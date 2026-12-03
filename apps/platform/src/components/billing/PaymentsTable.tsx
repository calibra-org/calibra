"use client";

import { SettledTableBody } from "@raayti/panel-kit";
import { useLocale, useTranslations } from "next-intl";

import type { BillingDialogState } from "#/components/billing/BillingDialogs";
import { Ltr } from "#/components/billing/invoice-ui";
import { Money } from "#/components/Money";
import { StatusPill } from "#/components/StatusPill";
import { IconButton } from "#/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "#/components/ui/dropdown-menu";
import { Skeleton } from "#/components/ui/skeleton";
import { Table, TableCell, TableHead, TableHeader, TableRow } from "#/components/ui/table";
import { MoreHorizontal, Undo2 } from "#/icons";
import { formatCalendarDate, formatMoneyExact } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { routes } from "#/lib/routes";
import type { Payment } from "#/lib/types";

/** Payments ledger table (billing hub, shop Billing tab). Reversed rows read struck through. */
export function PaymentsTable({
    rows,
    loading,
    showShop,
    onDialog,
}: {
    rows: Payment[];
    loading: boolean;
    showShop: boolean;
    onDialog: (state: BillingDialogState) => void;
}) {
    const t = useTranslations("Payments");
    const locale = useLocale();
    return (
        <div className="mission-panel overflow-hidden">
            <Table className="console-table">
                <TableHeader>
                    <TableRow>
                        <TableHead>{t("paidOn")}</TableHead>
                        {showShop ? <TableHead>{t("shop")}</TableHead> : null}
                        <TableHead>{t("invoice")}</TableHead>
                        <TableHead>{t("method")}</TableHead>
                        <TableHead>{t("reference")}</TableHead>
                        <TableHead className="text-end">{t("amount")}</TableHead>
                        <TableHead>{t("recordedBy")}</TableHead>
                        <TableHead>{t("status")}</TableHead>
                        <TableHead className="console-sticky-end">
                            <span className="sr-only">{t("colActions")}</span>
                        </TableHead>
                    </TableRow>
                </TableHeader>
                <SettledTableBody>
                    {loading
                        ? ["a", "b", "c"].map((k) => (
                              <TableRow key={k}>
                                  <TableCell colSpan={showShop ? 9 : 8}>
                                      <Skeleton className="h-5 w-full" />
                                  </TableCell>
                              </TableRow>
                          ))
                        : rows.map((row) => (
                              <TableRow key={row.id} className="transition-colors hover:bg-accent">
                                  <TableCell className="text-xs">{formatCalendarDate(row.paid_on, locale)}</TableCell>
                                  {showShop ? (
                                      <TableCell>
                                          <Link
                                              href={routes.tenants.detail.generate({ id: row.tenant.id }, { tab: "billing" })}
                                              className="font-medium hover:underline"
                                          >
                                              {row.tenant.name}
                                          </Link>
                                      </TableCell>
                                  ) : null}
                                  <TableCell>
                                      <Link
                                          href={routes.billing.invoice.generate({ id: row.invoice.id })}
                                          className="hover:underline"
                                      >
                                          <Ltr>{row.invoice.number ?? "—"}</Ltr>
                                      </Link>
                                  </TableCell>
                                  <TableCell>{t(`method_${row.method}`)}</TableCell>
                                  <TableCell>
                                      {row.reference ? (
                                          <Ltr className="text-[11px]">{row.reference}</Ltr>
                                      ) : (
                                          <span className="text-faint">—</span>
                                      )}
                                  </TableCell>
                                  <TableCell
                                      className={
                                          row.status === "reversed" ? "text-end text-muted-foreground line-through" : "text-end"
                                      }
                                  >
                                      <Money value={row.amount} />
                                  </TableCell>
                                  <TableCell className="text-xs">{row.recorded_by?.name ?? "—"}</TableCell>
                                  <TableCell>
                                      <StatusPill tone={row.status === "recorded" ? "success" : "neutral"}>
                                          {t(`status_${row.status}`)}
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
                                                  variant="danger"
                                                  disabled={row.status !== "recorded"}
                                                  onClick={() =>
                                                      onDialog({
                                                          kind: "reverse",
                                                          paymentId: row.id,
                                                          label: `${formatMoneyExact(row.amount, locale)} · ${row.invoice.number ?? ""}`,
                                                      })
                                                  }
                                              >
                                                  <Undo2 className="size-4" aria-hidden="true" />
                                                  {t("reverse")}
                                              </DropdownMenuItem>
                                          </DropdownMenuContent>
                                      </DropdownMenu>
                                  </TableCell>
                              </TableRow>
                          ))}
                </SettledTableBody>
            </Table>
        </div>
    );
}
