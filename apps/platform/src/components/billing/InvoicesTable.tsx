"use client";

import { SettledTableBody } from "@raayti/panel-kit";
import { useLocale, useTranslations } from "next-intl";

import type { BillingDialogState } from "#/components/billing/BillingDialogs";
import { InvoiceStatePill, invoicePrintUrl, Ltr } from "#/components/billing/invoice-ui";
import { Money } from "#/components/Money";
import { IconButton } from "#/components/ui/button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "#/components/ui/dropdown-menu";
import { Skeleton } from "#/components/ui/skeleton";
import { Table, TableCell, TableHead, TableHeader, TableRow } from "#/components/ui/table";
import { toast } from "#/components/ui/toast";
import { CircleSlash, Eye, Mail, MoreHorizontal, Printer, Wallet } from "#/icons";
import { formatCalendarDate, formatDate, formatNumber } from "#/lib/format";
import { useRouter } from "#/lib/i18n/navigation";
import { useSendReminder } from "#/lib/queries";
import { routes } from "#/lib/routes";
import type { InvoiceListItem } from "#/lib/types";

/**
 * Invoice table shared by the billing hub and the shop Billing tab. Row click opens the detail page;
 * the ⋯ menu offers View / Record payment / Void / Print (reminders join in M5 via `extraActions`).
 */
export function InvoicesTable({
    rows,
    loading,
    showShop,
    onDialog,
    extraActions,
}: {
    rows: InvoiceListItem[];
    loading: boolean;
    showShop: boolean;
    onDialog: (state: BillingDialogState) => void;
    extraActions?: (row: InvoiceListItem) => React.ReactNode;
}) {
    const t = useTranslations("Invoices");
    const locale = useLocale();
    const router = useRouter();
    const remind = useSendReminder();
    const cols = showShop ? 9 : 9;
    return (
        <div className="mission-panel overflow-hidden">
            <Table className="console-table">
                <TableHeader>
                    <TableRow>
                        <TableHead>{t("colNumber")}</TableHead>
                        {showShop ? <TableHead>{t("shop")}</TableHead> : <TableHead>{t("colPeriod")}</TableHead>}
                        <TableHead>{t("kind")}</TableHead>
                        <TableHead className="hidden xl:table-cell">{t("colIssued")}</TableHead>
                        <TableHead>{t("dueAt")}</TableHead>
                        <TableHead className="text-end">{t("total")}</TableHead>
                        <TableHead className="text-end">{t("colDue")}</TableHead>
                        <TableHead>{t("colState")}</TableHead>
                        <TableHead className="console-sticky-end">
                            <span className="sr-only">{t("colActions")}</span>
                        </TableHead>
                    </TableRow>
                </TableHeader>
                <SettledTableBody>
                    {loading
                        ? ["a", "b", "c", "d"].map((k) => (
                              <TableRow key={k}>
                                  <TableCell colSpan={cols}>
                                      <Skeleton className="h-5 w-full" />
                                  </TableCell>
                              </TableRow>
                          ))
                        : rows.map((row) => (
                              <TableRow
                                  key={row.id}
                                  className="cursor-pointer transition-colors hover:bg-accent"
                                  onClick={() => router.push(routes.billing.invoice.generate({ id: row.id }))}
                              >
                                  <TableCell>
                                      {row.number ? (
                                          <Ltr>{row.number}</Ltr>
                                      ) : (
                                          <span className="text-faint">
                                              <span aria-hidden="true">—</span>
                                              <span className="sr-only">{t("draftNumber")}</span>
                                          </span>
                                      )}
                                  </TableCell>
                                  {showShop ? (
                                      <TableCell className="font-medium">{row.tenant.name}</TableCell>
                                  ) : (
                                      <TableCell className="text-xs">
                                          {row.period_start ? (
                                              `${formatCalendarDate(row.period_start, locale)} – ${formatCalendarDate(row.period_end, locale)}`
                                          ) : (
                                              <EmptyCell />
                                          )}
                                      </TableCell>
                                  )}
                                  <TableCell>{t(`kind_${row.kind}`)}</TableCell>
                                  <TableCell className="hidden text-xs xl:table-cell">
                                      {row.issued_at ? formatDate(row.issued_at, locale) : <EmptyCell />}
                                  </TableCell>
                                  <TableCell className="text-xs">
                                      <div>{row.due_at ? formatCalendarDate(row.due_at, locale) : <EmptyCell />}</div>
                                      {row.days_overdue > 0 ? (
                                          <div className="text-warning">
                                              {t("daysOverdue", { n: formatNumber(row.days_overdue, locale) })}
                                          </div>
                                      ) : null}
                                  </TableCell>
                                  <TableCell className="text-end">
                                      <Money value={row.total} />
                                  </TableCell>
                                  <TableCell className="text-end">
                                      {row.amount_due > 0 ? (
                                          <Money value={row.amount_due} className="font-medium" />
                                      ) : (
                                          <span className="text-faint">—</span>
                                      )}
                                  </TableCell>
                                  <TableCell>
                                      <InvoiceStatePill state={row.derived_state} />
                                  </TableCell>
                                  <TableCell className="console-sticky-end text-end" onClick={(e) => e.stopPropagation()}>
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
                                                  onClick={() => router.push(routes.billing.invoice.generate({ id: row.id }))}
                                              >
                                                  <Eye className="size-4" aria-hidden="true" />
                                                  {t("view")}
                                              </DropdownMenuItem>
                                              <DropdownMenuItem
                                                  disabled={row.status !== "open"}
                                                  onClick={() => onDialog({ kind: "pay", invoiceId: row.id })}
                                              >
                                                  <Wallet className="size-4" aria-hidden="true" />
                                                  {t("recordPayment")}
                                              </DropdownMenuItem>
                                              <DropdownMenuItem
                                                  disabled={row.status !== "open" || !row.number}
                                                  onClick={() =>
                                                      remind.mutate(
                                                          { id: row.id, tenantId: row.tenant.id },
                                                          {
                                                              onSuccess: (inv) =>
                                                                  toast.add({
                                                                      title: reminderToast(inv.reminders[0]?.status, t),
                                                                      data: { tone: "success" },
                                                                  }),
                                                          },
                                                      )
                                                  }
                                              >
                                                  <Mail className="size-4" aria-hidden="true" />
                                                  {t("sendReminder")}
                                              </DropdownMenuItem>
                                              {extraActions?.(row)}
                                              <DropdownMenuItem
                                                  disabled={row.status === "draft"}
                                                  onClick={() =>
                                                      window.open(invoicePrintUrl(locale, row.id), "_blank", "noopener")
                                                  }
                                              >
                                                  <Printer className="size-4" aria-hidden="true" />
                                                  {t("print")}
                                              </DropdownMenuItem>
                                              <DropdownMenuSeparator />
                                              <DropdownMenuItem
                                                  variant="danger"
                                                  disabled={row.status !== "open" || row.amount_paid > 0}
                                                  onClick={() =>
                                                      onDialog({
                                                          kind: "void",
                                                          invoiceId: row.id,
                                                          tenantId: row.tenant.id,
                                                          number: row.number,
                                                      })
                                                  }
                                              >
                                                  <CircleSlash className="size-4" aria-hidden="true" />
                                                  {t("void")}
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

/** Toast copy for a manual reminder outcome (sent, or recorded as skipped when mail is off). */
export function reminderToast(status: string | undefined, t: (key: "reminderSent" | "reminderSkipped") => string): string {
    return status === "queued" ? t("reminderSent") : t("reminderSkipped");
}

/** The one placeholder for an empty cell (no number, period, issue or due date yet): a muted dash. */
function EmptyCell() {
    return <span className="text-faint">—</span>;
}
