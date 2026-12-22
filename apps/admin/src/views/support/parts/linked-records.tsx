"use client";

import type { AdminSchemas } from "@raayti/sdk";
import type { Locale } from "@raayti/shared/i18n";
import { useQuery } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { Button, IconButton } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "#/components/ui/popover";
import { SegmentedControl, SegmentedControlItem } from "#/components/ui/segmented-control";
import { Spinner } from "#/components/ui/spinner";
import { FileText, Link2, Package, ReceiptText, RotateCcw, User, X } from "#/icons";
import type { SdkAdminOrderListRow } from "#/lib/adapters/orders";
import { formatNumber, formatOrderNumber } from "#/lib/format";
import { apiGet } from "#/lib/queries/api-client";
import type { SupportRef, SupportRefKind } from "#/lib/support/entry";

type Schemas = AdminSchemas["schemas"];

/**
 * «رکوردهای مرتبط» (`docs/support.md` §2 step 6): the orders, products, customers and pages a ticket
 * is about, as chips. Stored as refs (`{ kind, id }`), never copies; the thread shows each with its
 * current name. Prefilled from the entry point (an order's «گزارش مشکل» links that order).
 */

const PICKABLE: readonly SupportRefKind[] = ["order", "product", "customer", "return", "page"];

export interface LinkedRef extends SupportRef {
    label: string | null;
}

const KIND_ICON: Record<SupportRefKind, typeof ReceiptText> = {
    order: ReceiptText,
    product: Package,
    customer: User,
    page: FileText,
    return: RotateCcw,
    payment: ReceiptText,
    domain: Link2,
};

function localized(value: unknown, locale: Locale): string | null {
    if (typeof value === "string") return value;
    if (value && typeof value === "object") {
        const record = value as Record<string, unknown>;
        const text = record[locale] ?? record.fa ?? record.en;
        return typeof text === "string" && text.length > 0 ? text : null;
    }
    return null;
}

interface Row {
    id: number;
    label: string;
    secondary: string | null;
}

function useRecordSearch(kind: SupportRefKind, q: string, enabled: boolean) {
    const locale = useLocale() as Locale;
    return useQuery<Row[]>({
        queryKey: ["admin", "support", "ref-search", kind, q, { locale }],
        enabled,
        staleTime: 15_000,
        placeholderData: (previous) => previous,
        queryFn: async ({ signal }) => {
            const query = { q: q.length > 0 ? q : undefined, limit: 6 };
            switch (kind) {
                case "order": {
                    const res = await apiGet<{ data: SdkAdminOrderListRow[] }>("orders", { locale, signal, query });
                    return res.data.map((row) => ({
                        id: Number(row.id),
                        label: formatOrderNumber(Number(row.order_number ?? row.id), locale),
                        secondary: row.customer_name?.trim() || null,
                    }));
                }
                case "product": {
                    const res = await apiGet<{ data: Schemas["AdminProduct"][] }>("products", { locale, signal, query });
                    return res.data.map((row) => ({
                        id: Number(row.id),
                        label: localized(row.name, locale) ?? `#${row.id}`,
                        secondary: row.sku ?? null,
                    }));
                }
                case "customer": {
                    const res = await apiGet<{ data: Schemas["AdminCustomer"][] }>("customers", {
                        locale,
                        signal,
                        query: { ...query, include_stats: false },
                    });
                    return res.data.map((row) => {
                        const name = [row.first_name, row.last_name].filter(Boolean).join(" ").trim();
                        return { id: Number(row.id), label: name || row.phone || `#${row.id}`, secondary: row.phone ?? null };
                    });
                }
                case "return": {
                    const res = await apiGet<{ data: Schemas["AdminReturnRequest"][] }>("returns", {
                        locale,
                        signal,
                        query: { ...query, tab: "all" },
                    });
                    return res.data.map((row) => ({
                        id: Number(row.id),
                        label: formatNumber(row.return_number, locale),
                        secondary: row.customer?.name?.trim() || null,
                    }));
                }
                default: {
                    const res = await apiGet<{ data: Schemas["AdminPageSummary"][] }>("pages", { locale, signal, query });
                    return res.data.map((row) => ({
                        id: Number(row.id),
                        label: localized(row.title, locale) ?? row.slug,
                        secondary: null,
                    }));
                }
            }
        },
    });
}

/** The name of a prefilled ref (the entry point only knows the id). */
export function useRefLabel(ref: SupportRef | null): string | null {
    const locale = useLocale() as Locale;
    const query = useQuery<string | null>({
        queryKey: ["admin", "support", "ref-label", ref?.kind, ref?.id, { locale }],
        enabled: ref !== null,
        staleTime: 60_000,
        queryFn: async ({ signal }) => {
            if (ref === null) return null;
            const read = <T,>(path: string) => apiGet<{ data: T }>(path, { locale, signal }).then((res) => res.data);
            switch (ref.kind) {
                case "order": {
                    const row = await read<{ order_number?: number | null }>(`orders/${ref.id}`);
                    return formatOrderNumber(Number(row.order_number ?? ref.id), locale);
                }
                case "product":
                    return localized((await read<{ name?: unknown }>(`products/${ref.id}`)).name, locale);
                case "customer": {
                    const row = await read<{ first_name?: string | null; last_name?: string | null }>(`customers/${ref.id}`);
                    return [row.first_name, row.last_name].filter(Boolean).join(" ").trim() || null;
                }
                case "page":
                    return localized((await read<{ title?: unknown }>(`pages/${ref.id}`)).title, locale);
                case "return":
                    return formatNumber((await read<{ return_number: number }>(`returns/${ref.id}`)).return_number, locale);
                default:
                    return null;
            }
        },
    });
    return query.data ?? null;
}

export function refKey(ref: SupportRef): string {
    return `${ref.kind}:${ref.id}`;
}

/** One linked record as a chip: kind icon, «سفارش ۱۰۲۴», and (when editable) a remove ×. */
export function RefChip({ value, onRemove }: { value: LinkedRef; onRemove?: () => void }) {
    const t = useTranslations("Support.common.refs");
    const Icon = KIND_ICON[value.kind];
    const label = t(`chip.${value.kind}`, { label: value.label ?? `#${value.id}` });
    return (
        <span className="inline-flex h-7 max-w-full items-center gap-1.5 rounded-md bg-muted ps-2 pe-1 text-meta text-foreground">
            <Icon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span className="truncate">{label}</span>
            {onRemove ? (
                <IconButton variant="ghost" size="xs" aria-label={t("remove", { label })} onClick={onRemove}>
                    <X className="size-3" aria-hidden="true" />
                </IconButton>
            ) : (
                <span className="w-1" />
            )}
        </span>
    );
}

/** The chips plus «افزودن رکورد»: a popover with the kind switch, a search and up to six matches. */
export function LinkedRecordsField({
    value,
    onChange,
    max,
}: {
    value: LinkedRef[];
    onChange: (next: LinkedRef[]) => void;
    max: number;
}) {
    const t = useTranslations("Support.common.refs");
    const locale = useLocale() as Locale;
    const [open, setOpen] = useState(false);
    const [kind, setKind] = useState<SupportRefKind>("order");
    const [q, setQ] = useState("");
    const [settled, setSettled] = useState("");
    useEffect(() => {
        const timer = setTimeout(() => setSettled(q.trim().replace(/^#/, "")), 250);
        return () => clearTimeout(timer);
    }, [q]);
    const search = useRecordSearch(kind, settled, open);
    const taken = new Set(value.map(refKey));
    const add = (row: Row) => {
        if (value.length >= max) return;
        onChange([...value, { kind, id: row.id, label: row.label }]);
        setOpen(false);
        setQ("");
    };
    return (
        <div className="flex flex-wrap items-center gap-1.5">
            {value.map((ref) => (
                <RefChip
                    key={refKey(ref)}
                    value={ref}
                    onRemove={() => onChange(value.filter((item) => refKey(item) !== refKey(ref)))}
                />
            ))}
            <Popover open={open} onOpenChange={setOpen}>
                <PopoverTrigger
                    render={
                        <Button
                            type="button"
                            variant="ghost"
                            size="xs"
                            disabledReason={value.length >= max ? t("max", { max: formatNumber(max, locale) }) : undefined}
                        >
                            <Link2 className="size-3.5" aria-hidden="true" />
                            {t("add")}
                        </Button>
                    }
                />
                <PopoverContent align="start" className="flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-2 p-2">
                    <SegmentedControl<SupportRefKind> size="sm" value={kind} onValueChange={setKind} aria-label={t("kindLabel")}>
                        {PICKABLE.map((option) => (
                            <SegmentedControlItem key={option} value={option}>
                                {t(`kinds.${option}`)}
                            </SegmentedControlItem>
                        ))}
                    </SegmentedControl>
                    <Input
                        value={q}
                        onChange={(event) => setQ(event.target.value)}
                        placeholder={t(`search.${kind}`)}
                        aria-label={t(`search.${kind}`)}
                        // oxlint-disable-next-line jsx-a11y/no-autofocus -- the popover exists to search; opening it is the request to type
                        autoFocus
                    />
                    <ul className="flex min-h-40 flex-col" aria-busy={search.isFetching}>
                        {search.isPending ? (
                            <li className="grid flex-1 place-items-center">
                                <Spinner size="sm" />
                            </li>
                        ) : (search.data ?? []).length === 0 ? (
                            <li className="grid flex-1 place-items-center px-2 text-center text-meta text-muted-foreground">
                                {t("noMatches")}
                            </li>
                        ) : (
                            (search.data ?? []).map((row) => {
                                const already = taken.has(`${kind}:${row.id}`);
                                return (
                                    <li key={row.id}>
                                        <button
                                            type="button"
                                            disabled={already}
                                            onClick={() => add(row)}
                                            className="flex h-9 w-full items-center gap-2 rounded-md px-2 text-start text-ui outline-none hover:bg-accent focus-visible:bg-accent disabled:opacity-50"
                                        >
                                            <span className="min-w-0 flex-1 truncate">
                                                {t(`chip.${kind}`, { label: row.label })}
                                            </span>
                                            {row.secondary ? (
                                                <bdi className="max-w-32 shrink-0 truncate text-meta text-muted-foreground">
                                                    {row.secondary}
                                                </bdi>
                                            ) : null}
                                        </button>
                                    </li>
                                );
                            })
                        )}
                    </ul>
                </PopoverContent>
            </Popover>
        </div>
    );
}
