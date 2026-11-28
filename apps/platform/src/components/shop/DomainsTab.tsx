"use client";

import { useLocale, useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";

import { type PillTone, StatusPill, tlsStatusTone } from "#/components/StatusPill";
import { ConfirmDialog } from "#/components/ui/alert-dialog";
import { Button } from "#/components/ui/button";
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
import { formatDateTime, formatRelativeDays } from "#/lib/format";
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
    const [detachOpen, setDetachOpen] = useState(false);
    const [detachTarget, setDetachTarget] = useState<TenantDomain | null>(null);
    const cname = cnameTargetOf(shop);
    const copyCname = () => copyText(cname, th("copied"), th("copyFailed"));

    function onAttach(e: FormEvent) {
        e.preventDefault();
        attach.mutate(domain.trim(), { onSuccess: () => setDomain("") });
    }

    return (
        <div className="flex flex-col gap-3">
            <div className="mission-panel flex flex-col gap-3 p-3 lg:flex-row lg:items-center">
                <form onSubmit={onAttach} className="flex flex-1 items-center gap-2">
                    <Input
                        dir="ltr"
                        value={domain}
                        onChange={(e) => setDomain(e.target.value)}
                        placeholder={t("placeholder")}
                        aria-label={t("domain")}
                        className="h-8 max-w-sm"
                    />
                    <Button type="submit" size="sm" disabled={attach.isPending || domain.trim().length === 0}>
                        <Plus className="size-4" aria-hidden="true" />
                        {t("attach")}
                    </Button>
                </form>
                <div className="flex min-w-0 items-center gap-2 text-xs">
                    <span className="text-muted-foreground">{t("cnameHintShort")}</span>
                    <code dir="ltr" className="truncate rounded bg-muted px-1.5 py-0.5 font-mono tabular-nums">
                        CNAME → {cname}
                    </code>
                    <Button variant="ghost" size="icon" className="size-7" aria-label={t("copyCname")} onClick={copyCname}>
                        <Copy className="size-3.5" aria-hidden="true" />
                    </Button>
                </div>
            </div>

            {shop.domains.length === 0 ? (
                <EmptyState icon={Globe} title={t("empty")} />
            ) : (
                <div className="mission-panel overflow-x-auto">
                    <Table className="console-table">
                        <TableHeader>
                            <TableRow>
                                <TableHead>{t("domain")}</TableHead>
                                <TableHead>{t("kind")}</TableHead>
                                <TableHead>{t("dns")}</TableHead>
                                <TableHead>{t("tls")}</TableHead>
                                <TableHead>{t("certExpiry")}</TableHead>
                                <TableHead>{t("lastChecked")}</TableHead>
                                <TableHead className="w-10">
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
                                    <TableRow key={d.id} className="h-10 transition-colors hover:bg-accent/40">
                                        <TableCell>
                                            <div dir="ltr" className="text-start font-medium font-mono text-sm">
                                                {d.domain}
                                            </div>
                                            {d.last_check_error ? (
                                                <div
                                                    dir="ltr"
                                                    className="max-w-xs truncate text-start text-danger text-xs"
                                                    title={d.last_check_error}
                                                >
                                                    {d.last_check_error}
                                                </div>
                                            ) : null}
                                        </TableCell>
                                        <TableCell className="text-muted-foreground text-sm">
                                            {custom ? t("kindCustom") : t("kindSubdomain")}
                                            {d.is_primary ? <span className="ms-1 text-xs">· {t("primary")}</span> : null}
                                        </TableCell>
                                        <TableCell>
                                            {custom ? (
                                                <StatusPill tone={dnsStatusTone(d.dns_status)}>
                                                    {t(DNS_KEYS[d.dns_status])}
                                                </StatusPill>
                                            ) : (
                                                <span className="text-muted-foreground">—</span>
                                            )}
                                        </TableCell>
                                        <TableCell>
                                            {custom ? (
                                                <StatusPill tone={tlsStatusTone(d.tls_status)}>
                                                    {t(TLS_KEYS[d.tls_status])}
                                                </StatusPill>
                                            ) : (
                                                <span className="text-muted-foreground text-xs">{t("tlsWildcard")}</span>
                                            )}
                                            {d.cert_issuer ? (
                                                <div className="mt-0.5 text-muted-foreground text-xs">{d.cert_issuer}</div>
                                            ) : null}
                                        </TableCell>
                                        <TableCell
                                            className={cn(
                                                "text-sm tabular-nums",
                                                expiryTone === "danger" && "font-medium text-danger",
                                                expiryTone === "warning" && "text-warning",
                                            )}
                                            title={d.cert_expires_at ? formatDateTime(d.cert_expires_at, locale) : undefined}
                                        >
                                            {days !== null && days < 0
                                                ? t("certExpired")
                                                : formatRelativeDays(d.cert_expires_at, locale)}
                                        </TableCell>
                                        <TableCell className="text-muted-foreground text-sm tabular-nums">
                                            {d.last_checked_at ? formatDateTime(d.last_checked_at, locale) : t("neverChecked")}
                                        </TableCell>
                                        <TableCell className="text-end">
                                            <DropdownMenu>
                                                <DropdownMenuTrigger
                                                    render={
                                                        <Button variant="ghost" size="icon" aria-label={tc("actions")}>
                                                            <MoreHorizontal className="size-4" aria-hidden="true" />
                                                        </Button>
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
                                                            setDetachOpen(true);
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

            <ConfirmDialog
                open={detachOpen}
                onOpenChange={setDetachOpen}
                tone="danger"
                title={t("detachTitle")}
                description={t("detachBody", { domain: detachTarget?.domain ?? "" })}
                confirmLabel={t("detach")}
                cancelLabel={tc("cancel")}
                onConfirm={() => (detachTarget ? detach.mutateAsync(detachTarget.id).then(() => undefined) : undefined)}
            />
        </div>
    );
}
