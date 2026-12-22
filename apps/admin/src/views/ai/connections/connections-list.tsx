"use client";

import { OverlayTarget } from "@raayti/panel-kit";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";

import { DataTable } from "#/components/DataTable";
import { ConfirmDialog } from "#/components/ui/alert-dialog";
import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import { useExpectedRows } from "#/components/ui/data-grid/expected-rows";
import { EmptyState } from "#/components/ui/empty-state";
import { toast } from "#/components/ui/toast";
import { KeyRound, ShieldCheck, Sparkles } from "#/icons";
import { formatDate, formatDateTime, formatRelativeTime } from "#/lib/format";
import {
    type AiConnection,
    type AiConnectionKind,
    type AiConnectionScope,
    useAiConnections,
    useRevokeAiConnection,
} from "#/lib/queries/ai";
import { proxyErrorMessage } from "#/lib/queries/api-client";
import { apiErrorCode } from "#/views/profile/errors";

interface ConnectionsListProps {
    kind: AiConnectionKind;
    scope: AiConnectionScope;
    /** The empty state's next step (create a token), when the member can take one. */
    emptyAction?: ReactNode;
    /** Shown instead of the table once the list has loaded empty (the connection guide). */
    whenEmpty?: ReactNode;
    /** Shown under the table while it has rows (the guide again, folded). */
    after?: ReactNode;
}

/**
 * One kind of connection (apps over OAuth, or personal tokens) as a table: what it is, its access,
 * whose it is (everyone's view), when it was made and last used, and a disconnect / revoke behind a
 * confirm. An admin cannot revoke an owner's connection; the API says so and the toast repeats it.
 */
export function ConnectionsList({ kind, scope, emptyAction, whenEmpty, after }: ConnectionsListProps) {
    const t = useTranslations("ai.connections");
    const common = useTranslations("ai.common");
    const locale = useLocale() as Locale;
    const list = useAiConnections({ scope, kind });
    const revoke = useRevokeAiConnection();
    const [revoking, setRevoking] = useState<AiConnection | null>(null);
    const words = kind === "oauth" ? "apps" : "tokens";

    const confirmRevoke = async (row: AiConnection) => {
        try {
            await revoke.mutateAsync({ id: row.id });
            toast.add({ title: t(`${words}.revoked`), timeout: 3000, data: { tone: "success" } });
            setRevoking(null);
        } catch (failure) {
            const message =
                apiErrorCode(failure) === "E_ROLE_REQUIRED"
                    ? t("errors.ownerOnly")
                    : (proxyErrorMessage(failure) ?? t("errors.failed"));
            toast.add({ title: message, timeout: 5000, data: { tone: "error" } });
            throw failure;
        }
    };

    const loadedEmpty = !list.isPending && !list.isPlaceholderData && !list.isError && list.items.length === 0;
    const expected = useExpectedRows(
        `connections-${kind}`,
        list.isPending || list.isPlaceholderData || list.isError ? null : { rows: list.items.length, total: list.items.length },
    );

    if (list.isError && list.items.length === 0) {
        return (
            <EmptyState
                icon={Sparkles}
                title={t("loadFailed")}
                action={
                    <Button size="sm" onClick={() => void list.refetch()}>
                        {t("retry")}
                    </Button>
                }
            />
        );
    }

    if (whenEmpty !== undefined && loadedEmpty) return whenEmpty;
    /** Empty last time: what replaces the table holds its room, unseen, instead of a table that then vanishes. */
    if (whenEmpty !== undefined && list.isPending && expected?.rows === 0) {
        return (
            <div inert className="invisible">
                {whenEmpty}
            </div>
        );
    }

    return (
        <div className="flex flex-col gap-3">
            <DataTable<AiConnection>
                rows={list.items}
                getRowKey={(row) => row.id}
                isLoading={list.isPending}
                isRefetching={list.isPlaceholderData}
                stackOnMobile
                sort={{ column: "created", direction: "desc" }}
                emptyState={
                    <EmptyState
                        icon={kind === "oauth" ? Sparkles : KeyRound}
                        title={t(`${words}.empty.title`)}
                        description={t(`${words}.empty.${scope}`)}
                        action={emptyAction}
                    />
                }
                columns={[
                    {
                        id: "name",
                        header: t(`${words}.columns.name`),
                        card: "title",
                        lines: 2,
                        cell: (row) => <ConnectionName row={row} />,
                    },
                    {
                        id: "access",
                        header: t("columns.access"),
                        cell: (row) => (
                            <Badge variant="outline" tone={row.access === "read_write" ? "warning" : "default"}>
                                {common(`access.${row.access}`)}
                            </Badge>
                        ),
                    },
                    ...(scope === "all"
                        ? [
                              {
                                  id: "member",
                                  header: t("columns.member"),
                                  cell: (row: AiConnection) => (
                                      <span className="truncate" title={row.member.name ?? undefined}>
                                          {row.member.name ?? `#${row.member.id}`}
                                      </span>
                                  ),
                              },
                          ]
                        : []),
                    {
                        id: "created",
                        header: t("columns.created"),
                        cell: (row) => (
                            <time dateTime={row.created_at} title={formatDateTime(row.created_at, locale)}>
                                {formatDate(row.created_at, locale)}
                            </time>
                        ),
                    },
                    {
                        id: "lastUsed",
                        header: t("columns.lastUsed"),
                        lines: 2,
                        cell: (row) => <LastUsed row={row} locale={locale} />,
                    },
                    {
                        id: "actions",
                        header: <span className="sr-only">{t("columns.actions")}</span>,
                        card: "actions",
                        pinned: "end",
                        className: "w-28 text-end",
                        cell: (row) => (
                            <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => setRevoking(row)}
                                data-testid={`ai-connection-revoke-${row.id}`}
                            >
                                {t(`${words}.revoke`)}
                            </Button>
                        ),
                    },
                ]}
            />
            {list.hasNextPage && (
                <Button
                    size="sm"
                    className="self-center"
                    isLoading={list.isFetchingNextPage}
                    disabled={list.isFetchingNextPage}
                    onClick={() => void list.fetchNextPage()}
                >
                    {t("loadMore")}
                </Button>
            )}
            <OverlayTarget target={revoking} identity={(row) => row.id}>
                {(row, { open }) => (
                    <ConfirmDialog
                        open={open}
                        onOpenChange={(next) => !next && setRevoking(null)}
                        title={t(`${words}.confirmTitle`, { name: row.name })}
                        description={t(`${words}.confirmBody`)}
                        confirmLabel={t(`${words}.revoke`)}
                        cancelLabel={t("cancel")}
                        tone="danger"
                        onConfirm={() => confirmRevoke(row)}
                    />
                )}
            </OverlayTarget>
            {after !== undefined && list.items.length > 0 && <div className="mt-5">{after}</div>}
        </div>
    );
}

/** An app: its name (verified mark) over where it returns; a token: its name over its last four characters. */
function ConnectionName({ row }: { row: AiConnection }) {
    const common = useTranslations("ai.common");
    const t = useTranslations("ai.connections");
    const second =
        row.kind === "personal" ? t("tokens.lastFour", { lastFour: row.last_four ?? "····" }) : (row.client?.redirect_host ?? "");
    return (
        <span className="flex min-w-0 flex-col">
            <span className="flex min-w-0 items-center gap-1.5">
                <span className="truncate font-medium" title={row.name}>
                    <bdi>{row.name}</bdi>
                </span>
                {row.client?.verified && (
                    <ShieldCheck className="size-3.5 shrink-0 text-success" aria-label={common("verified")} />
                )}
            </span>
            <span className="truncate text-muted-foreground text-meta">
                <bdi dir="ltr">{second}</bdi>
            </span>
        </span>
    );
}

/** When it was last used, and below it when it switches off: its expiry, or 90 days idle. */
function LastUsed({ row, locale }: { row: AiConnection; locale: Locale }) {
    const t = useTranslations("ai.connections");
    const ends = row.expires_at ?? row.idle_expires_at;
    return (
        <span className="flex min-w-0 flex-col">
            <span className="truncate">
                {row.last_used_at === null ? t("neverUsed") : formatRelativeTime(row.last_used_at, locale)}
            </span>
            {ends !== null && (
                <span className="truncate text-muted-foreground text-meta">
                    {t(row.expires_at !== null ? "expiresOn" : "idleOn", { date: formatDate(ends, locale) })}
                </span>
            )}
        </span>
    );
}
