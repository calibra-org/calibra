"use client";

import { SettledTableBody } from "@raayti/panel-kit";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { Pager } from "#/components/billing/ListParts";
import { ListFrame } from "#/components/ListFrame";
import { Panel } from "#/components/Panel";
import {
    NameAvatar,
    PriorityGlyph,
    SlaChip,
    SupportStatusPill,
    ticketNumber,
    useMinuteClock,
} from "#/components/support/SupportParts";
import { TabStrip } from "#/components/TabStrip";
import { Button } from "#/components/ui/button";
import { EmptyState } from "#/components/ui/empty-state";
import { Skeleton } from "#/components/ui/skeleton";
import { Table, TableCell, TableHead, TableHeader, TableRow } from "#/components/ui/table";
import { LifeBuoy } from "#/icons";
import { formatDateTime, formatRelativeTime } from "#/lib/format";
import { Link, useRouter } from "#/lib/i18n/navigation";
import { useSupportTickets } from "#/lib/queries/support";
import { routes } from "#/lib/routes";

const VIEWS = ["open", "all"] as const;

/**
 * Shop detail → «تیکت‌ها»: this shop's support tickets, open ones first by SLA (the inbox's order),
 * with a switch to every ticket. A row opens the ticket page.
 */
export function ShopTicketsTab({ shopId }: { shopId: number }) {
    const t = useTranslations("Support");
    const locale = useLocale();
    const router = useRouter();
    const now = useMinuteClock();
    const [view, setView] = useState<(typeof VIEWS)[number]>("open");
    const [page, setPage] = useState(1);
    const list = useSupportTickets({ shop: shopId, view, page }, { scope: shopId });
    const rows = list.data?.data ?? [];
    const meta = list.data?.meta;
    return (
        <Panel
            title={t("shopTab.title")}
            description={t("shopTab.subtitle")}
            flush
            action={
                <Button
                    variant="outline"
                    size="sm"
                    render={<Link href={routes.support.inbox.generate(undefined, { view: "all", shop: String(shopId) })} />}
                >
                    {t("shopTab.inbox")}
                </Button>
            }
        >
            <div className="px-4 pt-3">
                <TabStrip
                    variant="pills"
                    label={t("shopTab.title")}
                    value={view}
                    onChange={(next) => {
                        setView(next);
                        setPage(1);
                    }}
                    items={VIEWS.map((key) => ({ key, label: t(`shopTab.${key}`) }))}
                />
            </div>
            <ListFrame busy={list.isPlaceholderData} rows={rows.length} meta={meta} pending={list.isPending}>
                {!list.isPending && rows.length === 0 ? (
                    <EmptyState icon={LifeBuoy} title={t("shopTab.empty")} />
                ) : (
                    <Table className="console-table">
                        <TableHeader>
                            <TableRow>
                                <TableHead className="w-24">{t("inbox.colNumber")}</TableHead>
                                <TableHead>{t("inbox.colSubject")}</TableHead>
                                <TableHead className="w-40">{t("field.status")}</TableHead>
                                <TableHead className="w-36">{t("inbox.colSla")}</TableHead>
                                <TableHead className="w-36">{t("inbox.colAssignee")}</TableHead>
                                <TableHead className="w-28">{t("inbox.colActivity")}</TableHead>
                            </TableRow>
                        </TableHeader>
                        <SettledTableBody>
                            {list.isPending
                                ? ["a", "b", "c"].map((k) => (
                                      <TableRow key={k}>
                                          <TableCell colSpan={6}>
                                              <Skeleton className="h-5 w-full" />
                                          </TableCell>
                                      </TableRow>
                                  ))
                                : rows.map((row) => (
                                      <TableRow
                                          key={row.id}
                                          className="cursor-pointer hover:bg-accent"
                                          onClick={() => router.push(routes.support.ticket.generate({ id: row.id }))}
                                      >
                                          <TableCell>
                                              <span className="inline-flex items-center gap-1.5">
                                                  <PriorityGlyph priority={row.priority} />
                                                  <bdi dir="ltr" className="font-mono text-muted-foreground text-xs">
                                                      #{ticketNumber(row.number, locale)}
                                                  </bdi>
                                              </span>
                                          </TableCell>
                                          <TableCell className="max-w-0">
                                              <Link
                                                  href={routes.support.ticket.generate({ id: row.id })}
                                                  className="block truncate font-medium hover:underline"
                                                  onClick={(event) => event.stopPropagation()}
                                              >
                                                  <bdi dir="auto">{row.subject}</bdi>
                                              </Link>
                                          </TableCell>
                                          <TableCell>
                                              <SupportStatusPill status={row.status} />
                                          </TableCell>
                                          <TableCell>
                                              <SlaChip sla={row.sla} now={now} compact />
                                          </TableCell>
                                          <TableCell>
                                              {row.assignee ? (
                                                  <span className="flex items-center gap-1.5">
                                                      <NameAvatar
                                                          name={row.assignee.name}
                                                          src={row.assignee.avatar_url}
                                                          className="size-5"
                                                      />
                                                      <bdi dir="auto" className="truncate">
                                                          {row.assignee.name}
                                                      </bdi>
                                                  </span>
                                              ) : (
                                                  <span className="text-faint">{t("inbox.unassigned")}</span>
                                              )}
                                          </TableCell>
                                          <TableCell
                                              className="text-muted-foreground"
                                              title={formatDateTime(row.last_message_at, locale)}
                                          >
                                              {formatRelativeTime(row.last_message_at, locale)}
                                          </TableCell>
                                      </TableRow>
                                  ))}
                        </SettledTableBody>
                    </Table>
                )}
            </ListFrame>
            {meta && meta.lastPage > 1 ? (
                <div className="px-4 py-3">
                    <Pager page={meta.page} limit={meta.limit} total={meta.total} lastPage={meta.lastPage} onPage={setPage} />
                </div>
            ) : null}
        </Panel>
    );
}
