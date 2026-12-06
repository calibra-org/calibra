"use client";

import { SettledTableBody } from "@raayti/panel-kit";
import { useLocale, useTranslations } from "next-intl";
import { parseAsInteger, parseAsString, useQueryStates } from "nuqs";
import { useCallback } from "react";

import { accountSheet } from "#/components/accounts/account-sheet-definition";
import { DebouncedSearch, Pager } from "#/components/billing/ListParts";
import { Code } from "#/components/Code";
import { ListFrame } from "#/components/ListFrame";
import { PageHeader } from "#/components/PageHeader";
import { FilterBar, Page } from "#/components/Panel";
import { StatusPill } from "#/components/StatusPill";
import { Button } from "#/components/ui/button";
import { EmptyState } from "#/components/ui/empty-state";
import { Skeleton } from "#/components/ui/skeleton";
import { Table, TableCell, TableHead, TableHeader, TableRow } from "#/components/ui/table";
import { TriangleAlert, Users } from "#/icons";
import { accountLabel } from "#/lib/accounts";
import { formatDateTime, formatGrouped, formatRelativeTime } from "#/lib/format";
import { useAccounts } from "#/lib/queries";
import type { PlatformAccount } from "#/lib/types";

/** Toolbar state in the URL, so a search survives reload / back and can be shared. */
const urlState = {
    q: parseAsString.withDefault(""),
    page: parseAsInteger.withDefault(1),
};

const COLUMNS = 5;

type AccountsT = ReturnType<typeof useTranslations<"Accounts">>;

/**
 * Console → Accounts: every global staff account, newest first, searchable by email, phone (Persian
 * digits and `+98` fold to the stored form) or name. A row opens the account sheet
 * (`?sheets=accounts.detail~<id>`) with its shops, shop limit, deactivation and password reset.
 */
export function AccountsView() {
    const t = useTranslations("Accounts");
    const tc = useTranslations("Common");
    const locale = useLocale();
    const [{ q, page }, setUrl] = useQueryStates(urlState, { history: "replace" });
    const list = useAccounts({ page, q: q || undefined });
    const rows = list.data?.data ?? [];
    const meta = list.data?.meta;
    const onSearch = useCallback((next: string) => void setUrl({ q: next || null, page: null }), [setUrl]);
    const openAccount = accountSheet.useOpen();

    return (
        <Page fill>
            <PageHeader title={t("listTitle")} description={t("listSubtitle")} />

            <FilterBar>
                <DebouncedSearch value={q} onCommit={onSearch} placeholder={t("searchPlaceholder")} className="min-w-48 flex-1" />
            </FilterBar>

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
                    <EmptyState icon={Users} title={q ? t("emptyFiltered") : t("empty")} />
                ) : (
                    <div className="mission-panel overflow-hidden">
                        <Table className="console-table">
                            <TableHeader>
                                <TableRow>
                                    <TableHead>{t("colAccount")}</TableHead>
                                    <TableHead>{t("colContact")}</TableHead>
                                    <TableHead className="w-28">{t("colShops")}</TableHead>
                                    <TableHead className="w-40">{t("lastLogin")}</TableHead>
                                    <TableHead className="w-40">{t("joined")}</TableHead>
                                </TableRow>
                            </TableHeader>
                            <SettledTableBody>
                                {list.isPending
                                    ? ["r1", "r2", "r3", "r4", "r5", "r6"].map((k) => (
                                          <TableRow key={k}>
                                              <TableCell colSpan={COLUMNS}>
                                                  <Skeleton className="h-5 w-full" />
                                              </TableCell>
                                          </TableRow>
                                      ))
                                    : rows.map((account) => (
                                          <AccountRow
                                              key={account.id}
                                              account={account}
                                              locale={locale}
                                              t={t}
                                              onOpen={() => openAccount({ id: account.id })}
                                          />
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
                    onPage={(next) => void setUrl({ page: next <= 1 ? null : next })}
                />
            ) : null}

            <accountSheet.Host />
        </Page>
    );
}

function AccountRow({
    account,
    locale,
    t,
    onOpen,
}: {
    account: PlatformAccount;
    locale: string;
    t: AccountsT;
    onOpen: () => void;
}) {
    const contact = account.email ?? account.phone;
    return (
        <TableRow data-account={account.id} className="transition-colors hover:bg-accent">
            <TableCell>
                <span className="flex items-center gap-2">
                    <button
                        type="button"
                        onClick={onOpen}
                        className="max-w-64 truncate text-start font-medium hover:underline"
                        title={accountLabel(account)}
                    >
                        {accountLabel(account)}
                    </button>
                    {account.deactivated ? <StatusPill tone="danger">{t("deactivatedPill")}</StatusPill> : null}
                </span>
            </TableCell>
            <TableCell>
                {contact ? (
                    <Code bare className="text-xs" title={contact}>
                        {contact}
                    </Code>
                ) : (
                    "—"
                )}
                {account.email && account.phone ? (
                    <Code bare className="ms-2 text-muted-foreground text-xs">
                        {account.phone}
                    </Code>
                ) : null}
            </TableCell>
            <TableCell className="text-sm tabular-nums">
                {account.max_shops === null
                    ? formatGrouped(account.shop_count, locale)
                    : t("shopsWithCap", {
                          count: formatGrouped(account.shop_count, locale),
                          max: formatGrouped(account.max_shops, locale),
                      })}
            </TableCell>
            <TableCell className="text-sm" title={formatDateTime(account.last_login_at, locale)}>
                {account.last_login_at ? formatRelativeTime(account.last_login_at, locale) : t("never")}
            </TableCell>
            <TableCell className="text-sm">{formatDateTime(account.created_at, locale)}</TableCell>
        </TableRow>
    );
}
