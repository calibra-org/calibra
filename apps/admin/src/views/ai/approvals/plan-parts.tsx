"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { StatusBadge } from "#/components/StatusBadge";
import { Button } from "#/components/ui/button";
import { ArrowEnd, Sparkles } from "#/icons";
import { formatDateTime, formatMoney, formatNumber } from "#/lib/format";
import type { McpPlanRendered } from "#/lib/queries/ai";
import { cn } from "#/lib/utils";
import { budgetUnit } from "#/views/ai/policy/policy-model";

import {
    aiNoteText,
    diffRows,
    knownAffected,
    knownBudgetMetric,
    knownEntityKind,
    knownField,
    knownSkipReason,
    knownValue,
    type RenderedItem,
    valueKind,
} from "./plan-model";

/** A signed Rial change: `+۱۲۰٬۰۰۰ تومان` / `−۱۲۰٬۰۰۰ تومان`. */
export function PlanDelta({ rial }: { rial: number }) {
    const locale = useLocale() as Locale;
    if (rial <= 0) return <span className="tabular-nums">{formatMoney(rial, locale)}</span>;
    const plus = locale === "fa" ? "‏+" : "+";
    return (
        <span className="tabular-nums">
            {plus}
            {formatMoney(rial, locale)}
        </span>
    );
}

/** One value of a diff, printed by its kind (money in the store's currency, dates in the shop's calendar). */
export function DiffValue({ field, value }: { field: string; value: unknown }) {
    const t = useTranslations("ai.approvals");
    const locale = useLocale() as Locale;
    const kind = valueKind(field, value);
    switch (kind) {
        case "empty":
            return <span className="text-faint">—</span>;
        case "money":
            return <span className="tabular-nums">{formatMoney(Number(value), locale)}</span>;
        case "number":
            return <span className="tabular-nums">{formatNumber(value as number, locale)}</span>;
        case "date":
            return <span>{formatDateTime(String(value), locale)}</span>;
        case "bool":
            return <span>{value === true ? t("yes") : t("no")}</span>;
        case "list": {
            const list = value as unknown[];
            if (list.length === 0) return <span className="text-faint">—</span>;
            const text = list.map((entry) => (typeof entry === "number" ? `#${entry}` : JSON.stringify(entry))).join("، ");
            return (
                <span className="line-clamp-2" title={text}>
                    <bdi>{text}</bdi>
                </span>
            );
        }
        case "text": {
            const known = knownValue(field, value);
            if (known !== null) return <span>{t(`values.${known}`)}</span>;
            return (
                <span className="line-clamp-2" title={String(value)}>
                    <bdi>{String(value)}</bdi>
                </span>
            );
        }
        default:
            return (
                <bdi dir="ltr" className="line-clamp-2 break-all font-mono text-meta">
                    {JSON.stringify(value)}
                </bdi>
            );
    }
}

function FieldLabel({ field }: { field: string }) {
    const t = useTranslations("ai.approvals");
    const known = knownField(field);
    return known === null ? <bdi dir="ltr">{field}</bdi> : <>{t(`fields.${known}`)}</>;
}

export function EntityLabel({ kind }: { kind: string }) {
    const t = useTranslations("ai.approvals");
    const known = knownEntityKind(kind);
    return known === null ? <bdi dir="ltr">{kind}</bdi> : <>{t(`entities.${known}`)}</>;
}

/** One item of the diff: what it is, then each field's before → after; unchanged fields stay quiet. */
function ItemDiff({ item }: { item: RenderedItem }) {
    const t = useTranslations("ai.approvals");
    const rows = diffRows(item);
    return (
        <li className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0">
            <div className="flex min-w-0 items-baseline gap-2">
                <span className="truncate font-medium text-ui" title={item.name ?? undefined}>
                    <bdi>{item.name ?? t("unnamed")}</bdi>
                </span>
                <span className="shrink-0 text-muted-foreground text-meta">
                    <EntityLabel kind={item.entity_kind} />
                    {item.entity_id > 0 ? ` #${item.entity_id}` : ` · ${t("newItem")}`}
                </span>
            </div>
            <dl className="grid grid-cols-[minmax(6rem,1fr)_minmax(0,1.5fr)_minmax(0,1.5fr)] gap-x-3 gap-y-1 text-ui">
                <div className="contents text-faint text-micro">
                    <dt className="sr-only">{t("diff.field")}</dt>
                    <dd className="col-start-2">{t("diff.before")}</dd>
                    <dd>{t("diff.after")}</dd>
                </div>
                {rows.map((row) => (
                    <div key={row.field} className={cn("contents", !row.changed && "text-muted-foreground")}>
                        <dt className="text-muted-foreground text-meta leading-5">
                            <FieldLabel field={row.field} />
                        </dt>
                        <dd className="min-w-0">
                            <span className={cn(row.changed && "text-muted-foreground line-through decoration-faint")}>
                                <DiffValue field={row.field} value={row.before} />
                            </span>
                        </dd>
                        <dd className="flex min-w-0 items-start gap-1.5">
                            {row.changed && (
                                <ArrowEnd className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                            )}
                            <span className={cn("min-w-0", row.changed && "font-medium")}>
                                <DiffValue field={row.field} value={row.after} />
                            </span>
                        </dd>
                    </div>
                ))}
            </dl>
        </li>
    );
}

/** How many items the page draws before «نمایش بیشتر»; a plan can hold thousands. */
export const ITEMS_STEP = 50;

/** The rendered items, a page at a time. */
export function PlanItems({ items }: { items: RenderedItem[] }) {
    const t = useTranslations("ai.approvals");
    const locale = useLocale() as Locale;
    const [shown, setShown] = useState(ITEMS_STEP);
    if (items.length === 0) return <p className="text-muted-foreground text-ui">{t("noItems")}</p>;
    return (
        <div className="flex flex-col gap-3">
            <ul className="flex flex-col divide-y divide-border-subtle">
                {items.slice(0, shown).map((item, index) => (
                    <ItemDiff key={`${item.entity_kind}:${item.entity_id}:${index}`} item={item} />
                ))}
            </ul>
            {items.length > shown && (
                <Button size="sm" className="self-center" onClick={() => setShown((count) => count + ITEMS_STEP)}>
                    {t("showMore", { count: formatNumber(items.length - shown, locale) })}
                </Button>
            )}
        </div>
    );
}

/** A limit in its unit: a percentage, a count or money. */
export function BudgetValue({ metric, value }: { metric: string; value: number }) {
    const locale = useLocale() as Locale;
    const unit = budgetUnit(metric);
    if (unit === "rial") return <span className="tabular-nums">{formatMoney(value, locale)}</span>;
    if (unit === "percent") return <span className="tabular-nums">{formatNumber(value, locale)}٪</span>;
    return <span className="tabular-nums">{formatNumber(value, locale)}</span>;
}

export function BudgetLabel({ metric }: { metric: string }) {
    const t = useTranslations("ai.policy.budgets.metrics");
    const known = knownBudgetMetric(metric);
    return known === null ? <bdi dir="ltr">{metric}</bdi> : <>{t(`${known}.label`)}</>;
}

/** The budgets the plan touches (§7.4): the limit, what the requester used today and what the plan would add. */
export function PlanBudgets({ budgets }: { budgets: McpPlanRendered["budgets"] }) {
    const t = useTranslations("ai.approvals");
    if (budgets.length === 0) return null;
    return (
        <ul className="flex flex-col divide-y divide-border-subtle">
            {budgets.map((budget) => (
                <li
                    key={budget.metric}
                    className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2 first:pt-0 last:pb-0"
                >
                    <span className="flex min-w-0 items-center gap-2 font-medium text-ui">
                        <BudgetLabel metric={budget.metric} />
                        {budget.over && (
                            <StatusBadge tone={budget.approvable ? "warning" : "danger"} dot={false}>
                                {budget.approvable ? t("budgets.over") : t("budgets.hard")}
                            </StatusBadge>
                        )}
                    </span>
                    <span className="flex flex-wrap items-center gap-x-3 text-muted-foreground text-meta">
                        <span>
                            {t("budgets.limit")} <BudgetValue metric={budget.metric} value={budget.limit} />
                        </span>
                        <span>
                            {t("budgets.used")} <BudgetValue metric={budget.metric} value={budget.used} />
                        </span>
                        <span className="text-foreground">
                            {t("budgets.attempted")} <BudgetValue metric={budget.metric} value={budget.attempted} />
                        </span>
                    </span>
                </li>
            ))}
        </ul>
    );
}

/** Items the plan will pass over because they changed since it was made. */
export function PlanSkipped({ skipped }: { skipped: McpPlanRendered["skipped"] }) {
    const t = useTranslations("ai.approvals");
    if (skipped.length === 0) return null;
    return (
        <ul className="flex flex-col gap-1 text-ui">
            {skipped.map((entry, index) => {
                const reason = knownSkipReason(entry.reason);
                return (
                    <li key={`${entry.entity_kind}:${entry.entity_id}:${index}`} className="flex flex-wrap gap-x-2">
                        <span>
                            <EntityLabel kind={entry.entity_kind} /> #{entry.entity_id}
                        </span>
                        <span className="text-muted-foreground">
                            {reason === null ? <bdi dir="ltr">{entry.reason}</bdi> : t(`skipReasons.${reason}`)}
                        </span>
                    </li>
                );
            })}
        </ul>
    );
}

/** What else a destructive plan takes with it. */
export function PlanAffected({ affected }: { affected: Record<string, number> }) {
    const t = useTranslations("ai.approvals");
    const locale = useLocale() as Locale;
    const entries = Object.entries(affected).filter(([, count]) => count > 0);
    if (entries.length === 0) return null;
    return (
        <ul className="flex flex-col gap-1 text-ui">
            {entries.map(([key, count]) => {
                const known = knownAffected(key);
                return (
                    <li key={key}>
                        {known === null ? (
                            <>
                                <bdi dir="ltr">{key}</bdi>: {formatNumber(count, locale)}
                            </>
                        ) : (
                            t(`affected.${known}`, { count: formatNumber(count, locale) })
                        )}
                    </li>
                );
            })}
        </ul>
    );
}

/**
 * The AI app's own note (§7.3 step 2): its words, never checked by Raayti, so it sits apart from
 * everything the API rendered and says so. Plain text only, never parsed as markup, with bidi
 * controls dropped from the note and the app's self-chosen name (see {@link aiNoteText}).
 */
export function AiNoteBox({ note, appName }: { note: string; appName: string | null }) {
    const t = useTranslations("ai.approvals");
    const name = aiNoteText(appName);
    return (
        <aside className="flex flex-col gap-2 rounded-lg border border-border border-dashed bg-inset px-4 py-3">
            <p className="flex items-center gap-2 font-medium text-muted-foreground text-meta">
                <Sparkles className="size-4 shrink-0" aria-hidden="true" />
                {name === null ? t("aiNote.label") : t("aiNote.labelNamed", { app: name })}
            </p>
            <p dir="auto" className="whitespace-pre-line text-start text-ui">
                {note}
            </p>
        </aside>
    );
}
