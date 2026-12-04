"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { StatusBadge } from "#/components/StatusBadge";
import { Button } from "#/components/ui/button";
import { Check, Info, Minus } from "#/icons";
import { formatDate, formatNumber, formatPercent } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { proxyErrorStatus } from "#/lib/queries/api-client";
import { type RecsExplain, type RecsExplainItem, type RecsExplainList, useRecsExplain } from "#/lib/queries/recommendations";
import { routes } from "#/lib/routes";
import { SheetFrame, SheetLoading, SheetNotFound } from "#/lib/sheets";
import { cn } from "#/lib/utils";

import { evidencePasses, shownLine, statusTone } from "./recs-controls-lib";
import { recsExplainSheet } from "./recs-sheets-definition";

type T = ReturnType<typeof useTranslations<"Recommendations.explain">>;

const DATE: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short" };

/**
 * Content of `?sheets=recommendations.explain~<productId>`: each of the product's three lists as
 * stored and as shoppers see it now, and for every item its source, stored score, the distinct
 * people behind the pair against the support gate, its content similarity and, when hidden, why
 * (`docs/recommendations-reference.md`). The merchant's trust and debugging tool; read-only.
 */
export function RecsExplainSheet(): ReactNode {
    const params = recsExplainSheet.useParams();
    const query = useRecsExplain(params?.id ?? null);
    const t = useTranslations("Recommendations.explain");
    if (params === null || (query.isError && proxyErrorStatus(query.error) === 404)) return <SheetNotFound />;
    if (query.isError) {
        return (
            <SheetFrame title={t("title")}>
                <div className="flex flex-col items-center gap-3 py-10 text-center">
                    <span className="text-muted-foreground text-ui">{t("loadError")}</span>
                    <Button variant="outline" size="sm" onClick={() => void query.refetch()}>
                        {t("retry")}
                    </Button>
                </div>
            </SheetFrame>
        );
    }
    if (query.data === undefined) return <SheetLoading />;
    return <Explain data={query.data} t={t} />;
}

function Explain({ data, t }: { data: RecsExplain; t: T }) {
    const locale = useLocale() as Locale;
    const name = data.product.name ?? t("untitled", { id: data.product.id });
    return (
        <SheetFrame title={t("title")} description={<bdi>{name}</bdi>} bodyClassName="flex flex-col gap-5">
            <section className="flex flex-col gap-2">
                <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge tone={data.automatic ? "success" : "neutral"}>
                        {data.automatic ? t("automaticOn") : t("automaticOff")}
                    </StatusBadge>
                    {data.shop.tier === null ? null : (
                        <StatusBadge tone="neutral" dot={false}>
                            {t("tier", { tier: formatNumber(data.shop.tier, locale) })}
                        </StatusBadge>
                    )}
                </div>
                {data.product.published ? null : <Note>{t("draft")}</Note>}
                {data.excluded ? <Note>{t(`excluded.${data.excluded}`)}</Note> : null}
                <p className="text-muted-foreground text-meta">
                    {t("support", { count: formatNumber(data.support, locale) })}
                    {" · "}
                    {data.shop.last_run_at ? t("lastRun", { date: formatDate(data.shop.last_run_at, locale, DATE) }) : t("noRun")}
                </p>
                <p className="text-muted-foreground text-meta">
                    {t("gates", {
                        view: formatNumber(data.gates.co_view_people, locale),
                        cart: formatNumber(data.gates.co_cart_people, locale),
                        buy: formatNumber(data.gates.co_buy_buyers, locale),
                    })}
                </p>
            </section>
            {data.lists.map((list) => (
                <ListSection key={list.kind} list={list} gates={data.gates} t={t} locale={locale} />
            ))}
        </SheetFrame>
    );
}

function Note({ children }: { children: ReactNode }) {
    return (
        <p className="flex items-start gap-2 rounded-md border border-border p-2.5 text-ui">
            <Info className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span>{children}</span>
        </p>
    );
}

function shownText(list: RecsExplainList, t: T): string {
    const line = shownLine(list);
    if (line.kind === "other") return t("shownAs.other", { kind: t(`kinds.${line.list}`) });
    return t(`shownAs.${line.kind}`);
}

function ListSection({ list, gates, t, locale }: { list: RecsExplainList; gates: RecsExplain["gates"]; t: T; locale: Locale }) {
    return (
        <section className="flex flex-col gap-2" aria-labelledby={`recs-explain-${list.kind}`}>
            <div className="flex flex-col gap-0.5">
                <h3 id={`recs-explain-${list.kind}`} className="font-semibold text-body">
                    {t(`kinds.${list.kind}`)}
                </h3>
                <p className="text-muted-foreground text-meta">
                    {shownText(list, t)}
                    {" · "}
                    {list.computed_at ? t("computedAt", { date: formatDate(list.computed_at, locale, DATE) }) : t("notStored")}
                </p>
            </div>
            {list.items.length === 0 ? (
                <p className="rounded-md bg-inset p-3 text-muted-foreground text-ui">{t("empty")}</p>
            ) : (
                <ul className="flex flex-col divide-y divide-border rounded-md border border-border">
                    {list.items.map((item) => (
                        <ItemRow key={item.product_id} item={item} gates={gates} t={t} locale={locale} />
                    ))}
                </ul>
            )}
        </section>
    );
}

function ItemRow({ item, gates, t, locale }: { item: RecsExplainItem; gates: RecsExplain["gates"]; t: T; locale: Locale }) {
    const tone = statusTone(item.status);
    const passes = evidencePasses(item, gates);
    const status =
        item.status === "shown"
            ? t("statuses.shown", { position: formatNumber(item.shown_position ?? 0, locale) })
            : t(`statuses.${item.status}`);
    return (
        <li className="flex flex-col gap-1 px-3 py-2">
            <div className="flex min-w-0 items-center justify-between gap-2">
                {item.status === "missing" ? (
                    <span className="min-w-0 truncate text-muted-foreground text-ui">
                        <bdi>{item.name ?? t("untitled", { id: item.product_id })}</bdi>
                    </span>
                ) : (
                    <Link
                        href={routes.products.detail.generate({ id: item.product_id })}
                        className="min-w-0 truncate text-link text-ui"
                        title={t("openProduct")}
                    >
                        <bdi>{item.name ?? t("untitled", { id: item.product_id })}</bdi>
                    </Link>
                )}
                <StatusBadge tone={tone === "shown" ? "success" : tone === "merchant" ? "warning" : "neutral"}>
                    {status}
                </StatusBadge>
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground text-meta">
                <span className="font-medium text-foreground">{t(`sources.${item.source}`)}</span>
                {item.score === null ? null : (
                    <span className="tabular-nums">
                        {t("score", { score: formatNumber(Math.round(item.score * 100) / 100, locale) })}
                    </span>
                )}
                <span className="inline-flex items-center gap-1 tabular-nums">
                    {t("evidence", {
                        view: formatNumber(item.evidence.co_view, locale),
                        cart: formatNumber(item.evidence.co_cart, locale),
                        buy: formatNumber(item.evidence.co_buy, locale),
                    })}
                    {passes === null ? null : (
                        <span
                            className={cn("inline-flex items-center", passes ? "text-success" : "text-muted-foreground")}
                            title={passes ? t("passes") : t("below")}
                        >
                            {passes ? (
                                <Check className="size-3.5" aria-hidden="true" />
                            ) : (
                                <Minus className="size-3.5" aria-hidden="true" />
                            )}
                            <span className="sr-only">{passes ? t("passes") : t("below")}</span>
                        </span>
                    )}
                </span>
                {item.similarity === null ? null : (
                    <span className="tabular-nums">
                        {t("similarity", { value: formatPercent(item.similarity * 100, locale, 0) })}
                    </span>
                )}
            </div>
        </li>
    );
}
