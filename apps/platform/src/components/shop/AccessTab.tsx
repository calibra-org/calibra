"use client";

import { SettledTableBody } from "@calibra/panel-kit";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { Code } from "#/components/Code";
import { ListFrame } from "#/components/ListFrame";
import { Button } from "#/components/ui/button";
import { EmptyState } from "#/components/ui/empty-state";
import { Skeleton } from "#/components/ui/skeleton";
import { Table, TableCell, TableHead, TableHeader, TableRow } from "#/components/ui/table";
import { ChevronEnd, ChevronStart, ShieldCheck, TriangleAlert } from "#/icons";
import { formatDateTime, formatGrouped } from "#/lib/format";
import { useImpersonations } from "#/lib/queries";
import type { ImpersonationEvent } from "#/lib/types";

/** Grant duration in whole minutes, or null while the session is still open. */
function durationMinutes(event: ImpersonationEvent): number | null {
    if (!event.ended_at) return null;
    return Math.max(0, Math.round((new Date(event.ended_at).getTime() - new Date(event.started_at).getTime()) / 60_000));
}

/** Access tab (§6.4.6): every "log in as" grant — operator, target (LTR), reason, IP, start, duration or "open". */
export function AccessTab({ tenantId }: { tenantId: number }) {
    const t = useTranslations("Access");
    const tc = useTranslations("Common");
    const locale = useLocale();
    const [page, setPage] = useState(1);
    const history = useImpersonations(tenantId, page);
    const rows = history.data?.data ?? [];
    const meta = history.data?.meta;

    if (history.isError) {
        return (
            <EmptyState
                icon={TriangleAlert}
                title={tc("errorTitle")}
                action={
                    <Button variant="outline" onClick={() => history.refetch()}>
                        {tc("retry")}
                    </Button>
                }
            />
        );
    }
    if (!history.isPending && rows.length === 0) return <EmptyState icon={ShieldCheck} title={t("empty")} />;

    return (
        <div className="flex flex-col gap-3">
            <ListFrame busy={history.isPlaceholderData} rows={rows.length} meta={meta} pending={history.isPending}>
                <div className="mission-panel overflow-hidden">
                    <Table className="console-table">
                        <TableHeader>
                            <TableRow>
                                <TableHead>{t("operator")}</TableHead>
                                <TableHead>{t("target")}</TableHead>
                                <TableHead>{t("reason")}</TableHead>
                                <TableHead>{t("ip")}</TableHead>
                                <TableHead>{t("started")}</TableHead>
                                <TableHead className="text-end">{t("duration")}</TableHead>
                            </TableRow>
                        </TableHeader>
                        <SettledTableBody>
                            {history.isPending
                                ? ["a1", "a2", "a3"].map((k) => (
                                      <TableRow key={k}>
                                          {Array.from({ length: 6 }, (_, i) => (
                                              <TableCell key={i}>
                                                  <Skeleton className="h-5 w-full" />
                                              </TableCell>
                                          ))}
                                      </TableRow>
                                  ))
                                : rows.map((event) => {
                                      const minutes = durationMinutes(event);
                                      return (
                                          <TableRow key={event.id}>
                                              <TableCell>{event.operator?.name ?? t("removedOperator")}</TableCell>
                                              <TableCell>
                                                  {event.target_user?.email ? (
                                                      <Code bare className="text-xs">
                                                          {event.target_user.email}
                                                      </Code>
                                                  ) : (
                                                      <span className="text-muted-foreground/60">—</span>
                                                  )}
                                              </TableCell>
                                              <TableCell className="max-w-64 truncate text-sm" title={event.reason ?? undefined}>
                                                  {event.reason ?? "—"}
                                              </TableCell>
                                              <TableCell>
                                                  {event.ip_address ? (
                                                      <Code className="text-[11px]">{event.ip_address}</Code>
                                                  ) : (
                                                      <span className="text-muted-foreground/60">—</span>
                                                  )}
                                              </TableCell>
                                              <TableCell className="text-sm">
                                                  {formatDateTime(event.started_at, locale)}
                                              </TableCell>
                                              <TableCell className="text-end tabular-nums">
                                                  {minutes === null
                                                      ? t("open")
                                                      : t("minutes", { n: formatGrouped(minutes, locale) })}
                                              </TableCell>
                                          </TableRow>
                                      );
                                  })}
                        </SettledTableBody>
                    </Table>
                </div>
            </ListFrame>
            {meta && meta.lastPage > 1 ? (
                <div className="flex items-center justify-end gap-2 text-sm">
                    <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                        <ChevronStart className="size-4" aria-hidden="true" />
                        {tc("previous")}
                    </Button>
                    <span className="text-muted-foreground tabular-nums">
                        {formatGrouped(page, locale)} / {formatGrouped(meta.lastPage, locale)}
                    </span>
                    <Button variant="outline" size="sm" disabled={page >= meta.lastPage} onClick={() => setPage(page + 1)}>
                        {tc("next")}
                        <ChevronEnd className="size-4" aria-hidden="true" />
                    </Button>
                </div>
            ) : null}
        </div>
    );
}
