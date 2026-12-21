"use client";

import { ClientPartLine, ClientScreenLine, parseClientBrowser, parseClientScreen } from "@raayti/panel-kit/client-context";
import { useMutation } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { Code } from "#/components/Code";
import { HealthScore, type PillTone, StatusPill, tenantStatusTone } from "#/components/StatusPill";
import { NameAvatar, SupportStatusPill, ticketNumber } from "#/components/support/SupportParts";
import { Button } from "#/components/ui/button";
import { ProviderLogo } from "#/components/ui/provider-logo";
import { Skeleton } from "#/components/ui/skeleton";
import { ExternalLink, Frown, LogIn, Meh, Smile } from "#/icons";
import { platformSend } from "#/lib/api-client";
import { formatCalendarDate, formatDate, formatDateTime, formatMoneyExact, formatNumber, formatRelativeTime } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { useSupportCategories, useSupportTicketContext } from "#/lib/queries/support";
import { type ImpersonationGrant, openImpersonationTab } from "#/lib/queries/tenants";
import { routes } from "#/lib/routes";
import type { SupportTicket } from "#/lib/types";
import { cn } from "#/lib/utils";

/**
 * The ticket page's shop context column (`docs/support.md` §3 "Right: shop context sidebar"): the
 * shop with its plan, trial and health, the quick actions, domains with DNS / TLS state, payment
 * gateways with their 7-day failures, orders and GMV for 7 days, the members (the requester marked),
 * previous tickets with their rating, recent audit events, the errors link, and what the ticket
 * captured (context and linked records). «ورود به پنل فروشگاه» is enabled only while the shop has
 * granted temporary access on this ticket; otherwise it says why. It signs in through the ticket's own
 * route, which the API refuses without a live grant and whose token dies with it.
 */
export function TicketSidebar({ ticket }: { ticket: SupportTicket }) {
    const t = useTranslations("Support");
    const locale = useLocale();
    const context = useSupportTicketContext(ticket.id);
    const categories = useSupportCategories();
    const fieldLabels = topicFieldLabels(
        categories.data?.find((category) => category.key === ticket.category_key)?.fields,
        locale,
    );
    const impersonate = useMutation({
        mutationFn: () =>
            platformSend<{ data: ImpersonationGrant }>("POST", `support/tickets/${ticket.id}/impersonate`).then((r) => r.data),
        onSuccess: openImpersonationTab,
        onError: () => void context.refetch(),
    });

    if (context.isPending) {
        return (
            <div className="flex flex-col gap-3">
                {["s1", "s2", "s3", "s4"].map((k) => (
                    <Skeleton key={k} className="h-28 w-full" />
                ))}
            </div>
        );
    }
    const data = context.data;
    if (!data) return null;
    const shop = data.shop;
    const access = data.actions.impersonate;

    return (
        <div className="flex flex-col gap-3">
            <Section title={t("side.shop")}>
                <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 flex-col gap-1">
                        <Link
                            href={routes.tenants.detail.generate({ id: shop.id })}
                            className="truncate font-semibold text-sm hover:underline"
                        >
                            <bdi dir="auto">{shop.name}</bdi>
                        </Link>
                        <Code bare className="text-muted-foreground text-xs">
                            {shop.slug}
                        </Code>
                    </div>
                    <StatusPill tone={tenantStatusTone(shop.status)}>{t(`shopStatus.${shop.status}` as never)}</StatusPill>
                </div>
                <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
                    <Fact label={t("side.plan")}>{shop.plan?.name ?? "—"}</Fact>
                    <Fact label={t("side.health")}>
                        <HealthScore health={shop.health} />
                    </Fact>
                    {shop.subscription?.trial_ends_at ? (
                        <Fact label={t("side.trialEnds")}>
                            {formatCalendarDate(shop.subscription.trial_ends_at.slice(0, 10), locale)}
                        </Fact>
                    ) : (
                        <Fact label={t("side.periodEnds")}>
                            {shop.subscription?.current_period_end
                                ? formatDate(shop.subscription.current_period_end, locale)
                                : "—"}
                        </Fact>
                    )}
                    <Fact label={t("side.created")}>{formatDate(shop.created_at, locale)}</Fact>
                    <Fact label={t("side.orders7d")}>{formatNumber(data.orders_7d.count, locale)}</Fact>
                    <Fact label={t("side.gmv7d")}>{formatMoneyExact(data.orders_7d.gmv, locale)}</Fact>
                </dl>
                <div className="mt-3 flex flex-col gap-2">
                    <Button
                        variant="outline"
                        size="sm"
                        disabled={!access.allowed || impersonate.isPending}
                        onClick={() => impersonate.mutate()}
                    >
                        <LogIn className="size-4" aria-hidden="true" />
                        {t("side.impersonate")}
                    </Button>
                    <p className="text-muted-foreground text-xs leading-relaxed">
                        {access.allowed && access.until
                            ? t("side.accessUntil", { when: formatDateTime(access.until, locale) })
                            : t(access.reason === "requester_gone" ? "side.accessGone" : "side.accessNone")}
                    </p>
                    <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
                        {shop.storefront_url ? (
                            <a
                                href={shop.storefront_url}
                                target="_blank"
                                rel="noreferrer noopener"
                                className="inline-flex items-center gap-1 text-link hover:underline"
                            >
                                {t("side.storefront")}
                                <ExternalLink className="size-3" aria-hidden="true" />
                            </a>
                        ) : null}
                        {data.errors_url ? (
                            <a
                                href={data.errors_url}
                                target="_blank"
                                rel="noreferrer noopener"
                                className="inline-flex items-center gap-1 text-link hover:underline"
                            >
                                {t("side.errors")}
                                <ExternalLink className="size-3" aria-hidden="true" />
                            </a>
                        ) : null}
                        {data.actions.extend_trial ? (
                            <Link
                                href={routes.tenants.detail.generate({ id: shop.id }, { tab: "billing" })}
                                className="text-link hover:underline"
                            >
                                {t("side.extendTrial")}
                            </Link>
                        ) : null}
                    </div>
                </div>
            </Section>

            {ticket.refs.length > 0 || Object.keys(ticket.context).length > 0 || Object.keys(ticket.fields).length > 0 ? (
                <Section title={t("side.captured")}>
                    <ul className="flex flex-col gap-1.5 text-xs">
                        {Object.entries(ticket.fields).map(([key, value]) => (
                            <li key={`f-${key}`} className="flex justify-between gap-2">
                                <span className="shrink-0 text-muted-foreground">{fieldLabels[key] ?? key}</span>
                                <bdi dir="auto" className="truncate" title={value}>
                                    {value}
                                </bdi>
                            </li>
                        ))}
                        {ticket.refs.map((ref) => (
                            <li key={`${ref.kind}-${ref.id}`} className="flex justify-between gap-2">
                                <span className="text-muted-foreground">{t(`refKind.${ref.kind}` as never)}</span>
                                <bdi dir="auto" className={cn("truncate", !ref.exists && "text-faint line-through")}>
                                    {ref.label ?? `#${ref.id}`}
                                </bdi>
                            </li>
                        ))}
                        {Object.entries(ticket.context).flatMap(([key, value]) => contextRows(key, value, t, locale))}
                    </ul>
                </Section>
            ) : null}

            {data.domains.length > 0 ? (
                <Section title={t("side.domains")}>
                    <ul className="flex flex-col gap-2 text-xs">
                        {data.domains.map((domain) => (
                            <li key={domain.domain} className="flex flex-col gap-1">
                                <Code bare className="truncate font-medium text-foreground">
                                    {domain.domain}
                                </Code>
                                <span className="flex flex-wrap gap-1">
                                    {domain.dns_status ? (
                                        <StatusPill tone={domainTone(domain.dns_status)}>
                                            <bdi dir="ltr">DNS</bdi> {domain.dns_status}
                                        </StatusPill>
                                    ) : null}
                                    {domain.tls_status ? (
                                        <StatusPill tone={domainTone(domain.tls_status)}>
                                            <bdi dir="ltr">TLS</bdi> {domain.tls_status}
                                        </StatusPill>
                                    ) : null}
                                </span>
                                {domain.last_check_error ? <span className="text-danger">{domain.last_check_error}</span> : null}
                            </li>
                        ))}
                    </ul>
                </Section>
            ) : null}

            {data.gateways.length > 0 ? (
                <Section title={t("side.gateways")}>
                    <ul className="flex flex-col gap-1.5 text-xs">
                        {[...data.gateways]
                            .sort((a, b) => Number(b.enabled) - Number(a.enabled) || b.attempts_7d - a.attempts_7d)
                            .map((gateway) => (
                                <li key={gateway.code} className="flex items-center justify-between gap-2">
                                    <span className={cn("flex items-center gap-2", !gateway.enabled && "opacity-60")}>
                                        <ProviderLogo code={gateway.code} size="sm" name={gateway.code} />
                                        <bdi dir="ltr">{gateway.code}</bdi>
                                    </span>
                                    <span
                                        className={cn(
                                            "tabular-nums",
                                            gateway.failed_7d > 0 ? "text-danger" : "text-muted-foreground",
                                        )}
                                    >
                                        {gateway.attempts_7d > 0
                                            ? t("side.gatewayFailures", {
                                                  failed: formatNumber(gateway.failed_7d, locale),
                                                  total: formatNumber(gateway.attempts_7d, locale),
                                              })
                                            : t("side.gatewayIdle")}
                                    </span>
                                </li>
                            ))}
                    </ul>
                </Section>
            ) : null}

            <Section title={t("side.members")}>
                <ul className="flex flex-col gap-1.5 text-xs">
                    {data.members.map((member) => (
                        <li key={member.user_id} className="flex items-center gap-2">
                            <NameAvatar
                                name={member.name}
                                src={member.is_requester ? ticket.requester?.avatar_url : null}
                                className="size-5 text-[9px]"
                            />
                            <bdi dir="auto" className="min-w-0 flex-1 truncate">
                                {member.name ?? "—"}
                            </bdi>
                            <span className="text-muted-foreground">{t(`role.${member.role}` as never)}</span>
                            {member.is_requester ? <span className="text-info">{t("side.requester")}</span> : null}
                        </li>
                    ))}
                </ul>
            </Section>

            {data.previous_tickets.length > 0 ? (
                <Section title={t("side.previous")}>
                    <ul className="flex flex-col gap-1.5 text-xs">
                        {data.previous_tickets.map((prev) => (
                            <li key={prev.id} className="flex items-center gap-2">
                                <Link
                                    href={routes.support.ticket.generate({ id: prev.id })}
                                    className="min-w-0 flex-1 truncate hover:underline"
                                >
                                    <bdi dir="ltr" className="me-1 font-mono text-muted-foreground">
                                        #{ticketNumber(prev.number, locale)}
                                    </bdi>
                                    <bdi dir="auto">{prev.subject}</bdi>
                                </Link>
                                <CsatFace score={prev.csat_score} />
                                <SupportStatusPill status={prev.status} />
                            </li>
                        ))}
                    </ul>
                </Section>
            ) : null}

            {data.audit.length > 0 ? (
                <Section title={t("side.audit")}>
                    <ul className="flex flex-col gap-1 text-xs">
                        {data.audit.slice(0, 8).map((entry, index) => (
                            <li
                                // oxlint-disable-next-line react/no-array-index-key -- audit rows carry no id in this payload and never reorder
                                key={index}
                                className="flex justify-between gap-2"
                            >
                                <Code bare className="truncate text-[11px]">
                                    {entry.action}
                                </Code>
                                <span className="shrink-0 text-muted-foreground">
                                    {formatRelativeTime(entry.occurred_at, locale)}
                                </span>
                            </li>
                        ))}
                    </ul>
                </Section>
            ) : null}
        </div>
    );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
    return (
        <section className="mission-panel p-3">
            <h2 className="mb-2 font-semibold text-muted-foreground text-xs">{title}</h2>
            {children}
        </section>
    );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
    return (
        <div className="flex min-w-0 flex-col gap-0.5">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="truncate text-foreground">{children}</dd>
        </div>
    );
}

/** A CSAT score as its face (3 great, 2 okay, 1 unhappy), with the word for screen readers. */
export function CsatFace({ score }: { score: number | null }) {
    const t = useTranslations("Support");
    if (score === null) return null;
    const Icon = score >= 3 ? Smile : score === 2 ? Meh : Frown;
    const label = t(score >= 3 ? "csat.great" : score === 2 ? "csat.okay" : "csat.unhappy");
    return (
        <span
            title={label}
            className={cn("shrink-0", score >= 3 ? "text-success" : score === 2 ? "text-warning" : "text-danger")}
        >
            <Icon className="size-3.5" aria-hidden="true" />
            <span className="sr-only">{label}</span>
        </span>
    );
}

/**
 * One captured context entry as rows: the browser as a browser row and an OS row with their logos
 * and versions, the screen with a phone or monitor icon, the role in words, the page as a left-to-right
 * path; anything else as its text.
 */
function contextRows(key: string, value: unknown, t: SupportT, locale: string): ReactNode[] {
    const label = (name: string) => (CONTEXT_KEYS.has(name) ? t(`side.context.${name}` as never) : name);
    const row = (name: string, content: ReactNode, title?: string) => (
        <li key={`c-${name}`} className="flex min-h-5 items-center justify-between gap-2">
            <span className="shrink-0 text-muted-foreground">{label(name)}</span>
            <span className="flex min-w-0 justify-end truncate" title={title}>
                {content}
            </span>
        </li>
    );
    if (value === null || value === undefined || value === "") return [];
    if (key === "browser") {
        const parsed = parseClientBrowser(value);
        if (parsed.browser || parsed.os) {
            return [
                parsed.browser ? row("browser", <ClientPartLine part={parsed.browser} locale={locale} />) : null,
                parsed.os ? row("os", <ClientPartLine part={parsed.os} locale={locale} />) : null,
            ].filter(Boolean);
        }
    }
    if (key === "screen") {
        const screen = parseClientScreen(value);
        if (screen) return [row("screen", <ClientScreenLine screen={screen} />)];
    }
    if (key === "role" && (value === "owner" || value === "admin" || value === "staff")) {
        return [row("role", t(`role.${value}`))];
    }
    if (key === "failed_requests" && Array.isArray(value)) {
        return [row("failed_requests", <span className="tabular-nums">{formatNumber(value.length, locale)}</span>)];
    }
    const text = contextText(value);
    return [
        row(
            key,
            <bdi dir={key === "page" || key === "timezone" ? "ltr" : "auto"} className="truncate">
                {text}
            </bdi>,
            text,
        ),
    ];
}

type SupportT = ReturnType<typeof useTranslations<"Support">>;

/** Context keys the dashboard captures (`sanitizeContext`), labelled under `side.context.*`. */
const CONTEXT_KEYS = new Set([
    "page",
    "role",
    "plan",
    "browser",
    "os",
    "screen",
    "app_build",
    "locale",
    "timezone",
    "failed_requests",
]);

/** A topic's question labels by field key, in the console's locale (the raw key when unknown). */
function topicFieldLabels(fields: ReadonlyArray<Record<string, unknown>> | undefined, locale: string): Record<string, string> {
    const out: Record<string, string> = {};
    for (const field of fields ?? []) {
        const key = typeof field.key === "string" ? field.key : null;
        const label = field.label as { fa?: string; en?: string } | undefined;
        const text = locale === "fa" ? (label?.fa ?? label?.en) : (label?.en ?? label?.fa);
        if (key && text) out[key] = text;
    }
    return out;
}

function contextText(value: unknown): string {
    if (value === null || value === undefined) return "—";
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return String(value);
    if (Array.isArray(value))
        return value.map((item) => (typeof item === "object" ? JSON.stringify(item) : String(item))).join(", ");
    return JSON.stringify(value);
}

/** A domain check state as a tone: verified / active / issued read as success, failures as danger. */
function domainTone(state: string): PillTone {
    if (["active", "verified", "issued", "ok", "valid"].includes(state)) return "success";
    if (["failed", "error", "invalid", "expired"].includes(state)) return "danger";
    return "warning";
}
