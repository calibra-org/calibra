"use client";

import { OverlayTarget } from "@calibra/panel-kit";
import { useLocale, useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";

import { Code } from "#/components/Code";
import { Panel } from "#/components/Panel";
import { type PillTone, StatusPill, tlsStatusTone } from "#/components/StatusPill";
import { ConfirmDialog } from "#/components/ui/alert-dialog";
import { Button, IconButton } from "#/components/ui/button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "#/components/ui/dropdown-menu";
import { EmptyState } from "#/components/ui/empty-state";
import { Input } from "#/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "#/components/ui/table";
import { Copy, Globe, MoreHorizontal, Plus, RefreshCw, Trash2 } from "#/icons";
import { copyText } from "#/lib/clipboard";
import { formatDateTime, formatRelativeDays, formatRelativeTime } from "#/lib/format";
import { useAttachDomain, useDetachDomain, useRecheckDomain } from "#/lib/queries";
import type { TenantDetail, TenantDomain } from "#/lib/types";
import { cn } from "#/lib/utils";

/**
 * The CNAME every custom domain must point at — the shop's primary subdomain, matching the API's
 * `cnameTargetOf` (primary subdomain, else any primary row, else `<slug>.shops.calibra.app`).
 */
export function cnameTargetOf(shop: Pick<TenantDetail, "domains" | "slug">): string {
    const primary = shop.domains.find((d) => d.is_primary && d.kind === "subdomain") ?? shop.domains.find((d) => d.is_primary);
    return primary?.domain ?? `${shop.slug}.shops.calibra.app`;
}

export function dnsStatusTone(status: TenantDomain["dns_status"]): PillTone {
    if (status === "ok") return "success";
    if (status === "unknown") return "neutral";
    if (status === "error") return "warning";
    return "danger";
}

/** Days until a certificate expires (negative once expired), or null when unknown. */
export function certDaysLeft(iso: string | null, now: Date = new Date()): number | null {
    if (!iso) return null;
    return Math.floor((new Date(iso).getTime() - now.getTime()) / 86_400_000);
}

/** Expiry tone: danger within 7 days (or expired), warning within 21, neutral otherwise. */
export function certExpiryTone(daysLeft: number | null): "danger" | "warning" | null {
    if (daysLeft === null) return null;
    if (daysLeft <= 7) return "danger";
    if (daysLeft <= 21) return "warning";
    return null;
}

const DNS_KEYS = {
    unknown: "dnsUnknown",
    ok: "dnsOk",
    mismatch: "dnsMismatch",
    nxdomain: "dnsNxdomain",
    error: "dnsError",
} as const;
const TLS_KEYS = { pending: "tlsPending", active: "tlsActive", failed: "tlsFailed" } as const;

/**
 * Shop detail → Domains: an inline attach row with the CNAME instructions always visible, then the
 * domain table with the probe results (DNS, TLS, certificate expiry, last checked) and a row menu
 * (re-check, copy CNAME, detach behind a confirm). Subdomain rows are covered by the edge wildcard
 * certificate and never probed, so their probe cells read "—".
 */
export function DomainsTab({ id, shop }: { id: string; shop: TenantDetail }) {
    const t = useTranslations("Domains");
    const th = useTranslations("Handoff");
    const tc = useTranslations("Common");
    const locale = useLocale();
    const attach = useAttachDomain(id);
    const detach = useDetachDomain(id);
    const recheck = useRecheckDomain(id);
    const [domain, setDomain] = useState("");
    const [detachTarget, setDetachTarget] = useState<TenantDomain | null>(null);
    const cname = cnameTargetOf(shop);
    const copyCname = () => copyText(cname, th("copied"), th("copyFailed"));

    function onAttach(e: FormEvent) {
        e.preventDefault();
        attach.mutate(domain.trim(), { onSuccess: () => setDomain("") });
    }

    return (
        <div className="flex flex-col gap-3">
            <Panel title={t("attachTitle")} description={t("cnameHint")}>
                <div className="flex flex-col items-start gap-3 xl:flex-row xl:items-center xl:justify-between">
                    <form onSubmit={onAttach} className="flex w-full max-w-md items-center gap-2">
                        <Input
                            dir="ltr"
                            value={domain}
                            onChange={(e) => setDomain(e.target.value)}
                            placeholder={t("placeholder")}
                            aria-label={t("domain")}
                        />
                        <Button type="submit" disabled={attach.isPending || domain.trim().length === 0}>
                            <Plus className="size-4" aria-hidden="true" />
                            {t("attach")}
                        </Button>
                    </form>
                    <div className="flex min-w-0 max-w-full items-center gap-2 rounded-md bg-muted/50 py-1 ps-3 pe-1 text-sm">
                        <span className="shrink-0 text-muted-foreground text-xs">{t("cname")}</span>
                        <Code bare className="font-medium" title={cname}>
                            {cname}
                        </Code>
                        <IconButton variant="ghost" size="xs" aria-label={t("copyCname")} onClick={copyCname}>
                            <Copy aria-hidden="true" />
                        </IconButton>
                    </div>
                </div>
            </Panel>

            {shop.domains.length === 0 ? (
                <EmptyState icon={Globe} title={t("empty")} />
            ) : (
                <div className="mission-panel overflow-hidden">
                    <Table className="console-table">
                        <TableHeader>
                            <TableRow>
                                <TableHead>{t("domain")}</TableHead>
                                <TableHead>{t("kind")}</TableHead>
                                <TableHead>{t("dns")}</TableHead>
                                <TableHead>{t("tls")}</TableHead>
                                <TableHead>{t("lastChecked")}</TableHead>
                                <TableHead className="console-sticky-end">
                                    <span className="sr-only">{tc("actions")}</span>
                                </TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {shop.domains.map((d) => {
                                const custom = d.kind === "custom";
                                const days = certDaysLeft(d.cert_expires_at);
                                const expiryTone = certExpiryTone(days);
                                return (
                                    <TableRow key={d.id} className="transition-colors hover:bg-accent/40">
                                        <TableCell>
                                            <div className="flex min-w-0 flex-col items-start gap-0.5">
                                                <Code bare className="font-medium text-sm">
                                                    {d.domain}
                                                </Code>
                                                {d.last_check_error ? (
                                                    <Code bare className="max-w-xs text-danger text-xs">
                                                        <span title={d.last_check_error}>{d.last_check_error}</span>
                                                    </Code>
                                                ) : null}
                                            </div>
                                        </TableCell>
                                        <TableCell>
                                            <span className="inline-flex flex-wrap items-center gap-1.5">
                                                <span className="text-muted-foreground">
                                                    {custom ? t("kindCustom") : t("kindSubdomain")}
                                                </span>
                                                {d.is_primary ? <StatusPill tone="info">{t("primary")}</StatusPill> : null}
                                            </span>
                                        </TableCell>
                                        <TableCell>
                                            {custom ? (
                                                <StatusPill tone={dnsStatusTone(d.dns_status)}>
                                                    {t(DNS_KEYS[d.dns_status])}
                                                </StatusPill>
                                            ) : (
                                                <span className="text-muted-foreground text-xs">{t("dnsManaged")}</span>
                                            )}
                                        </TableCell>
                                        <TableCell>
                                            <div className="flex flex-col items-start gap-0.5">
                                                {custom ? (
                                                    <StatusPill tone={tlsStatusTone(d.tls_status)}>
                                                        {t(TLS_KEYS[d.tls_status])}
                                                    </StatusPill>
                                                ) : (
                                                    <StatusPill tone="success">{t("tlsWildcard")}</StatusPill>
                                                )}
                                                {d.cert_issuer || d.cert_expires_at ? (
                                                    <span className="flex flex-wrap items-center gap-x-1.5 text-muted-foreground text-xs">
                                                        {d.cert_issuer ? <Code bare>{d.cert_issuer}</Code> : null}
                                                        {d.cert_expires_at ? (
                                                            <span
                                                                className={cn(
                                                                    expiryTone === "danger" && "font-medium text-danger",
                                                                    expiryTone === "warning" && "text-warning",
                                                                )}
                                                                title={formatDateTime(d.cert_expires_at, locale)}
                                                            >
                                                                {days !== null && days < 0
                                                                    ? t("certExpired")
                                                                    : t("certExpires", {
                                                                          when: formatRelativeDays(d.cert_expires_at, locale),
                                                                      })}
                                                            </span>
                                                        ) : null}
                                                    </span>
                                                ) : null}
                                            </div>
                                        </TableCell>
                                        <TableCell className="text-sm">
                                            {d.last_checked_at ? (
                                                <span title={formatDateTime(d.last_checked_at, locale)}>
                                                    {formatRelativeTime(d.last_checked_at, locale)}
                                                </span>
                                            ) : (
                                                <span className="text-muted-foreground/70 text-xs">
                                                    {custom ? t("neverChecked") : t("notProbed")}
                                                </span>
                                            )}
                                        </TableCell>
                                        <TableCell className="console-sticky-end text-end">
                                            <DropdownMenu>
                                                <DropdownMenuTrigger
                                                    render={
                                                        <IconButton variant="ghost" aria-label={tc("actions")}>
                                                            <MoreHorizontal className="size-4" aria-hidden="true" />
                                                        </IconButton>
                                                    }
                                                />
                                                <DropdownMenuContent>
                                                    <DropdownMenuItem
                                                        disabled={!custom || recheck.isPending}
                                                        onClick={() => recheck.mutate(d.id)}
                                                    >
                                                        <RefreshCw className="size-4" aria-hidden="true" />
                                                        {t("recheck")}
                                                    </DropdownMenuItem>
                                                    <DropdownMenuItem onClick={copyCname}>
                                                        <Copy className="size-4" aria-hidden="true" />
                                                        {t("copyCname")}
                                                    </DropdownMenuItem>
                                                    <DropdownMenuSeparator />
                                                    <DropdownMenuItem
                                                        variant="danger"
                                                        disabled={d.is_primary}
                                                        onClick={() => {
                                                            setDetachTarget(d);
                                                        }}
                                                    >
                                                        <Trash2 className="size-4" aria-hidden="true" />
                                                        {t("detachEllipsis")}
                                                    </DropdownMenuItem>
                                                </DropdownMenuContent>
                                            </DropdownMenu>
                                        </TableCell>
                                    </TableRow>
                                );
                            })}
                        </TableBody>
                    </Table>
                </div>
            )}

            <OverlayTarget target={detachTarget}>
                {(domain, { open }) => (
                    <ConfirmDialog
                        open={open}
                        onOpenChange={(next) => {
                            if (!next) setDetachTarget(null);
                        }}
                        tone="danger"
                        title={t("detachTitle")}
                        description={t("detachBody", { domain: domain.domain })}
                        confirmLabel={t("detach")}
                        cancelLabel={tc("cancel")}
                        onConfirm={() => detach.mutateAsync(domain.id).then(() => undefined)}
                    />
                )}
            </OverlayTarget>
        </div>
    );
}
