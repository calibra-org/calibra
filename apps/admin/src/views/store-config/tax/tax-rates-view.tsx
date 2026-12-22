"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { OverlayTarget } from "@raayti/panel-kit";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useCallback, useState } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import * as z from "zod";

import { DataTable } from "#/components/DataTable";
import { EmptyState } from "#/components/empty-state";
import { ListScopeBar, ScopeMedia } from "#/components/list-scope/list-scope-bar";
import { PageHeader, type PageHeaderProps } from "#/components/PageHeader";
import { SettingRow } from "#/components/record/setting-row";
import { SubTabs } from "#/components/SubTabs";
import { ConfirmDialog } from "#/components/ui/alert-dialog";
import { Button, IconButton } from "#/components/ui/button";
import { BooleanMark, DataGridCellCount, DataGridCellEntity } from "#/components/ui/data-grid/cells";
import { DataGridCellList } from "#/components/ui/data-grid/cells/list";
import { Dialog } from "#/components/ui/dialog";
import { HelperTooltip } from "#/components/ui/helper-tooltip";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { NumberField } from "#/components/ui/number-field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/ui/select";
import { Switch } from "#/components/ui/switch";
import { Textarea } from "#/components/ui/textarea";
import { toast } from "#/components/ui/toast";
import { Landmark, Pencil, Plus, Trash2 } from "#/icons";
import { formatNumber, formatPercent } from "#/lib/format";
import { proxyErrorMessage } from "#/lib/queries/api-client";
import { useGeneralSettings } from "#/lib/queries/general-settings";
import {
    type AdminTaxClass,
    type AdminTaxRate,
    type AdminTaxRateInput,
    useCreateTaxRate,
    useDeleteTaxRate,
    useReorderTaxRates,
    useTaxClasses,
    useTaxRates,
    useUpdateTaxRate,
} from "#/lib/queries/tax";
import { useSortableOrder } from "#/lib/queries/use-sortable-order";
import { routes } from "#/lib/routes";
import { scopeIdFrom, useTableView } from "#/lib/table-view";
import { cn } from "#/lib/utils";

import { TAX_TABS } from "./tax-tabs";

/** Stable empty list so the order hook's committed ids don't change identity while loading. */
const NO_RATES: AdminTaxRate[] = [];

/** The classes tab used to link here with `?class=<id>`; such links now open the grammar's scope. */
/** Select sentinel for "no restriction" — Select values must be non-empty strings. */
const ANY = "__any__";

/** «۹٪» for a whole rate, «۹٫۵٪» / «۰٫۲۵٪» only when the rate has a fraction. */
function rateDigits(rate: number): number {
    if (Number.isInteger(rate)) return 0;
    return Number.isInteger(rate * 10) ? 1 : 2;
}

/** Splits a comma / newline separated list into trimmed, non-empty entries. */
function parseList(raw: string): string[] {
    return raw
        .split(/[\n,،]/)
        .map((value) => value.trim())
        .filter((value) => value.length > 0);
}

/**
 * Tax-rates screen — the live rate stack from `GET /admin/tax-rates`, filterable by tax class (the
 * classes tab links here with `?class=<id>`), with create / edit / delete. Rows read top to bottom in
 * the order the checkout calculator evaluates them. With one class selected the rows reorder by drag
 * and drop, within their priority group (the stored `ordering` only breaks ties inside a priority).
 */
export function TaxRatesView({ header }: { header: Pick<PageHeaderProps, "title" | "subtitle"> }) {
    const locale = useLocale() as Locale;
    const t = useTranslations("Tax.rates");
    const reasons = useTranslations("Common.reasons");
    const commonT = useTranslations("Common");
    const cols = t.raw("table") as Record<string, string>;
    /**
     * The class lives in the URL (`filter[]=tax_class_id:eq:<id>`), so the classes tab's rate count
     * links straight to one class's rates and a reload keeps it. A chosen class is the list's scope:
     * the scope bar names it in place of the class select, with «نمایش همه» to go back to every rate.
     */
    const tv = useTableView();
    const classId = scopeIdFrom(tv.query.filter, "tax_class_id");
    const setClassId = useCallback(
        (next: number | null) => tv.setFilter(next === null ? [] : [{ field: "tax_class_id", op: "eq", value: next }]),
        [tv],
    );

    const classes = useTaxClasses();
    const rates = useTaxRates(classId);
    const settings = useGeneralSettings();
    const remove = useDeleteTaxRate();
    const reorderMutation = useReorderTaxRates(classId);
    const order = useSortableOrder({
        items: rates.data ?? NO_RATES,
        getId: (row: AdminTaxRate) => row.id,
        persist: reorderMutation.mutateAsync,
    });
    const priorityOf = new Map(order.ordered.map((row) => [row.id, row.priority]));
    const [editing, setEditing] = useState<AdminTaxRate | "new" | null>(null);
    const [deleting, setDeleting] = useState<AdminTaxRate | null>(null);

    const classById = new Map((classes.data ?? []).map((c) => [c.id, c]));
    const anywhere = <span className="text-muted-foreground">{t("anywhere")}</span>;
    const provinceName = (code: string | null) => {
        if (code === null) return anywhere;
        return settings.data?.options.provinces.find((p) => p.code === code)?.name[locale] ?? code;
    };
    const countryName = (code: string | null) => {
        if (code === null) return anywhere;
        return settings.data?.options.countries.find((c) => c.code === code)?.name[locale] ?? code;
    };

    const confirmDelete = () => {
        if (deleting === null) return;
        remove.mutate(deleting.id, {
            onSuccess: () => toast.add({ title: t("deleted"), timeout: 2500, data: { tone: "success" } }),
            onError: (error) =>
                toast.add({ title: proxyErrorMessage(error) ?? t("deleteError"), timeout: 4000, data: { tone: "error" } }),
            onSettled: () => setDeleting(null),
        });
    };

    return (
        <>
            <PageHeader
                title={header.title}
                subtitle={header.subtitle}
                primaryAction={
                    <Button
                        variant="primary"
                        size="sm"
                        onClick={() => setEditing("new")}
                        disabledReason={
                            classes.data === undefined
                                ? reasons(classes.isError ? "loadFailed" : "loading")
                                : classes.data.length === 0
                                  ? t("noClasses")
                                  : undefined
                        }
                    >
                        <Plus aria-hidden="true" />
                        {t("add")}
                    </Button>
                }
            />
            <SubTabs namespace="Tax.tabs" tabs={TAX_TABS} />
            {classId === null ? (
                <div className="flex flex-wrap items-center gap-2">
                    <Select
                        value={classId === null ? ANY : String(classId)}
                        onValueChange={(value) => setClassId(value === ANY ? null : Number(value))}
                    >
                        <SelectTrigger className="h-7 w-48" aria-label={t("classFilter")}>
                            <SelectValue>
                                {(value) => (value === ANY ? t("allClasses") : (classById.get(Number(value))?.name ?? ""))}
                            </SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value={ANY}>{t("allClasses")}</SelectItem>
                            {(classes.data ?? []).map((c) => (
                                <SelectItem key={c.id} value={String(c.id)}>
                                    {c.name}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </div>
            ) : (
                <ListScopeBar
                    label={t("scope.kind")}
                    name={classes.data === undefined ? undefined : (classById.get(classId)?.name ?? `#${classId}`)}
                    href={routes.tax.classes.generate()}
                    hrefLabel={t("scope.open")}
                    media={<ScopeMedia icon={<Landmark />} />}
                    summary={
                        rates.data === undefined
                            ? undefined
                            : t("scope.count", { count: formatNumber(rates.data.length, locale) })
                    }
                    clearLabel={t("scope.showAll")}
                    onClear={() => setClassId(null)}
                />
            )}

            {!(rates.isPending || classes.isPending) && (rates.isError || rates.data === undefined) ? (
                <div className="flex flex-col items-center gap-3 rounded-lg border border-border bg-card py-10 text-center">
                    <p className="text-muted-foreground text-ui">{commonT("errorLoading")}</p>
                    <Button variant="outline" size="sm" onClick={() => rates.refetch()}>
                        {commonT("retry")}
                    </Button>
                </div>
            ) : (
                <DataTable<AdminTaxRate>
                    isLoading={rates.isPending || classes.isPending}
                    isRefetching={rates.isPlaceholderData}
                    columns={[
                        {
                            id: "label",
                            header: cols.label,
                            card: "title",
                            /** Across every class, the label sits over its class name. */
                            lines: classId === null ? 2 : 1,
                            /** The rate is the row's anchor, so the label stays 400. */
                            cell: (row) => (
                                <DataGridCellEntity
                                    name={row.label}
                                    anchor={false}
                                    secondary={classId === null ? (classById.get(row.tax_class_id)?.name ?? "—") : undefined}
                                />
                            ),
                        },
                        { id: "country", header: cols.country, cell: (row) => countryName(row.country) },
                        { id: "province", header: cols.province, cell: (row) => provinceName(row.region_code) },
                        {
                            id: "postcodes",
                            header: cols.postcodes,
                            cell: (row) => (
                                <ListSummary values={[...(row.postcodes ?? []), ...(row.cities ?? [])]} title={cols.postcodes} />
                            ),
                        },
                        {
                            id: "rate",
                            header: cols.rate,
                            /** «۹٪» at 600: the figure the row exists for. */
                            cell: (row) => (
                                <span className="font-semibold text-foreground text-ui tabular-nums">
                                    {formatPercent(row.rate, locale, rateDigits(row.rate))}
                                </span>
                            ),
                        },
                        {
                            id: "priority",
                            header: cols.priority,
                            cell: (row) => <DataGridCellCount value={row.priority} locale={locale} emphasis={false} />,
                        },
                        {
                            id: "compound",
                            header: cols.compound,
                            cell: (row) => <BooleanMark value={row.compound} />,
                        },
                        {
                            id: "shipping",
                            header: cols.shipping,
                            cell: (row) => <BooleanMark value={row.applies_to_shipping} />,
                        },
                        {
                            id: "actions",
                            revealOnHover: true,
                            header: <span className="sr-only">{commonT("actions")}</span>,
                            cell: (row) => (
                                <div className="flex justify-end gap-0.5">
                                    <IconButton
                                        variant="ghost"
                                        size="xs"
                                        aria-label={commonT("edit")}
                                        onClick={() => setEditing(row)}
                                    >
                                        <Pencil aria-hidden="true" />
                                    </IconButton>
                                    <IconButton
                                        variant="ghost"
                                        size="xs"
                                        tone="danger"
                                        aria-label={commonT("delete")}
                                        onClick={() => setDeleting(row)}
                                    >
                                        <Trash2 aria-hidden="true" />
                                    </IconButton>
                                </div>
                            ),
                            className: "w-24 text-end",
                            pinned: "end",
                            card: "actions",
                        },
                    ]}
                    stackOnMobile
                    rows={order.ordered}
                    getRowKey={(row) => row.id}
                    onRowOpen={(row) => setEditing(row)}
                    sortable={
                        classId === null
                            ? undefined
                            : {
                                  id: `tax-rates-${classId}`,
                                  getLabel: (row) => row.label,
                                  onReorder: (ids) => order.reorder(ids as number[]),
                                  canMove: (move) =>
                                      priorityOf.get(Number(move.id)) === priorityOf.get(order.ordered[move.to]?.id ?? -1) ||
                                      t("samePriorityOnly"),
                                  disabled: order.isSaving,
                              }
                    }
                    emptyState={
                        <TaxRatesEmpty
                            noClasses={(classes.data ?? []).length === 0}
                            filtered={classId !== null}
                            onShowAll={() => setClassId(null)}
                            onAdd={() => setEditing("new")}
                        />
                    }
                />
            )}

            {/** Under the table: it appears with the rows, and would push them down from above. */}
            {rates.data !== undefined && rates.data.length > 1 ? (
                <p className="text-muted-foreground text-meta">{classId === null ? t("reorderPickClass") : t("reorderHint")}</p>
            ) : null}

            <OverlayTarget target={editing}>
                {(target, { open }) =>
                    classes.data ? (
                        <TaxRateDialog
                            open={open}
                            rate={target === "new" ? null : target}
                            classes={classes.data}
                            defaultClassId={classId ?? classes.data[0]?.id ?? 0}
                            countries={settings.data?.options.countries ?? []}
                            provinces={settings.data?.options.provinces ?? []}
                            onClose={() => setEditing(null)}
                        />
                    ) : null
                }
            </OverlayTarget>

            <OverlayTarget target={deleting}>
                {(row, { open }) => (
                    <ConfirmDialog
                        open={open}
                        onOpenChange={(next) => {
                            if (!next) setDeleting(null);
                        }}
                        title={t("deleteTitle", { label: row.label })}
                        description={t("deleteBody")}
                        confirmLabel={commonT("delete")}
                        cancelLabel={commonT("cancel")}
                        tone="danger"
                        isConfirming={remove.isPending}
                        onConfirm={confirmDelete}
                    />
                )}
            </OverlayTarget>
        </>
    );
}

/** Postcode / city restrictions as the shared list cell; no restriction reads «همه‌جا». */
function ListSummary({ values, title }: { values: string[]; title: string }) {
    const t = useTranslations("Tax.rates");
    const locale = useLocale() as Locale;
    return (
        <DataGridCellList
            items={values.map((value, index) => ({ key: `${index}:${value}`, label: value }))}
            locale={locale}
            title={title}
            empty={<span className="text-muted-foreground">{t("anywhere")}</span>}
        />
    );
}

interface Option {
    code: string;
    name: { fa: string; en: string };
    enabled?: boolean;
}

interface TaxRateDialogProps {
    open: boolean;
    rate: AdminTaxRate | null;
    classes: AdminTaxClass[];
    defaultClassId: number;
    countries: Option[];
    provinces: Option[];
    onClose: () => void;
}

/** Create / edit dialog. Stays mounted through its exit animation; keyed per open so the form re-seeds from the row being edited. */
function TaxRateDialog({ open, rate, classes, defaultClassId, countries, provinces, onClose }: TaxRateDialogProps) {
    const locale = useLocale() as Locale;
    const t = useTranslations("Tax.rates");
    const cols = t.raw("table") as Record<string, string>;
    const commonT = useTranslations("Common");
    const create = useCreateTaxRate();
    const update = useUpdateTaxRate();
    const pending = create.isPending || update.isPending;

    const schema = z.object({
        taxClassId: z.number().int().min(1),
        label: z.string().trim().min(1, t("labelRequired")).max(200),
        rate: z.number().min(0, t("rateRange")).max(100, t("rateRange")),
        country: z.string(),
        regionCode: z.string(),
        postcodes: z.string(),
        cities: z.string(),
        priority: z.number().int().min(1).max(32767),
        compound: z.boolean(),
        appliesToShipping: z.boolean(),
    });
    type FormValues = z.infer<typeof schema>;

    const form = useForm<FormValues>({
        resolver: zodResolver(schema),
        defaultValues: {
            taxClassId: rate?.tax_class_id ?? defaultClassId,
            label: rate?.label ?? "",
            rate: rate?.rate ?? 0,
            country: rate?.country ?? ANY,
            regionCode: rate?.region_code ?? ANY,
            postcodes: (rate?.postcodes ?? []).join("\n"),
            cities: (rate?.cities ?? []).join("\n"),
            priority: rate?.priority ?? 1,
            compound: rate?.compound ?? false,
            appliesToShipping: rate?.applies_to_shipping ?? false,
        },
    });
    const { control, register, handleSubmit, setValue, formState } = form;
    const country = useWatch({ control, name: "country" });
    const provincesEnabled = country === "IR";

    const onSubmit = handleSubmit((values) => {
        const body: AdminTaxRateInput = {
            tax_class_id: values.taxClassId,
            label: values.label,
            rate: values.rate,
            country: values.country === ANY ? null : values.country,
            region_code: values.country === "IR" && values.regionCode !== ANY ? values.regionCode : null,
            postcodes: parseList(values.postcodes),
            cities: parseList(values.cities),
            priority: values.priority,
            compound: values.compound,
            applies_to_shipping: values.appliesToShipping,
        };
        const handlers = {
            onSuccess: () => {
                toast.add({ title: t("saved"), timeout: 2500, data: { tone: "success" } });
                onClose();
            },
            onError: (error: unknown) =>
                toast.add({ title: proxyErrorMessage(error) ?? t("saveError"), timeout: 4000, data: { tone: "error" } }),
        };
        if (rate === null) create.mutate(body, handlers);
        else update.mutate({ id: rate.id, body }, handlers);
    });

    return (
        <Dialog
            open={open}
            size="lg"
            onOpenChange={(open) => {
                if (!open) onClose();
            }}
            title={rate === null ? t("addTitle") : t("editTitle")}
            footer={
                <>
                    <Button type="button" variant="ghost" onClick={onClose} disabled={pending}>
                        {commonT("cancel")}
                    </Button>
                    <Button variant="primary" type="submit" form="tax-rate-form" isLoading={pending}>
                        {commonT("save")}
                    </Button>
                </>
            }
        >
            <form id="tax-rate-form" onSubmit={onSubmit} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label={t("class")} htmlFor="tax-rate-class">
                    <Controller
                        control={control}
                        name="taxClassId"
                        render={({ field }) => (
                            <Select value={String(field.value)} onValueChange={(value) => field.onChange(Number(value))}>
                                <SelectTrigger id="tax-rate-class">
                                    <SelectValue>
                                        {(value) => classes.find((c) => c.id === Number(value))?.name ?? ""}
                                    </SelectValue>
                                </SelectTrigger>
                                <SelectContent>
                                    {classes.map((c) => (
                                        <SelectItem key={c.id} value={String(c.id)}>
                                            {c.name}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        )}
                    />
                </Field>
                <Field label={cols.label} htmlFor="tax-rate-label" error={formState.errors.label?.message}>
                    <Input id="tax-rate-label" aria-invalid={formState.errors.label !== undefined} {...register("label")} />
                </Field>
                <Field label={cols.country} htmlFor="tax-rate-country">
                    <Controller
                        control={control}
                        name="country"
                        render={({ field }) => (
                            <Select
                                value={field.value}
                                onValueChange={(value) => {
                                    field.onChange(value);
                                    if (value !== "IR") setValue("regionCode", ANY);
                                }}
                            >
                                <SelectTrigger id="tax-rate-country">
                                    <SelectValue>
                                        {(value) =>
                                            value === ANY
                                                ? t("anywhere")
                                                : (countries.find((c) => c.code === value)?.name[locale] ?? String(value))
                                        }
                                    </SelectValue>
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value={ANY}>{t("anywhere")}</SelectItem>
                                    {countries.map((c) => (
                                        <SelectItem key={c.code} value={c.code} disabled={c.enabled === false}>
                                            {c.name[locale]}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        )}
                    />
                </Field>
                <Field label={cols.province} htmlFor="tax-rate-province">
                    <Controller
                        control={control}
                        name="regionCode"
                        render={({ field }) => (
                            <Select value={field.value} onValueChange={field.onChange} disabled={!provincesEnabled}>
                                <SelectTrigger id="tax-rate-province">
                                    <SelectValue>
                                        {(value) =>
                                            value === ANY
                                                ? t("anywhere")
                                                : (provinces.find((p) => p.code === value)?.name[locale] ?? String(value))
                                        }
                                    </SelectValue>
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value={ANY}>{t("anywhere")}</SelectItem>
                                    {provinces.map((p) => (
                                        <SelectItem key={p.code} value={p.code}>
                                            {p.name[locale]}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        )}
                    />
                </Field>
                <Field label={t("postcodes")} htmlFor="tax-rate-postcodes" hint={t("listHelp")}>
                    <Textarea id="tax-rate-postcodes" rows={3} dir="ltr" className="resize-none" {...register("postcodes")} />
                </Field>
                <Field label={t("cities")} htmlFor="tax-rate-cities" hint={t("listHelp")}>
                    <Textarea id="tax-rate-cities" rows={3} className="resize-none" {...register("cities")} />
                </Field>
                <div className="grid grid-cols-1 gap-4 sm:col-span-2 sm:grid-cols-3">
                    <Field label={cols.rate} htmlFor="tax-rate-rate" error={formState.errors.rate?.message}>
                        <Controller
                            control={control}
                            name="rate"
                            render={({ field }) => (
                                <NumberField
                                    id="tax-rate-rate"
                                    value={field.value}
                                    onValueChange={(next) => field.onChange(next ?? 0)}
                                    min={0}
                                    max={100}
                                    step={0.25}
                                    suffix={locale === "fa" ? "٪" : "%"}
                                    format={{ maximumFractionDigits: 4 }}
                                />
                            )}
                        />
                    </Field>
                    <Field label={cols.priority} htmlFor="tax-rate-priority" help={t("priorityHelp")}>
                        <Controller
                            control={control}
                            name="priority"
                            render={({ field }) => (
                                <NumberField
                                    id="tax-rate-priority"
                                    value={field.value}
                                    onValueChange={(next) => field.onChange(next ?? 1)}
                                    min={1}
                                />
                            )}
                        />
                    </Field>
                </div>
                <div className="flex flex-col gap-3 sm:col-span-2">
                    <SettingRow
                        htmlFor="tax-rate-compound"
                        label={cols.compound}
                        hint={t("compoundHelp")}
                        control={
                            <Controller
                                control={control}
                                name="compound"
                                render={({ field }) => (
                                    <Switch
                                        id="tax-rate-compound"
                                        aria-describedby="tax-rate-compound-hint"
                                        checked={field.value}
                                        onCheckedChange={field.onChange}
                                    />
                                )}
                            />
                        }
                    />
                    <SettingRow
                        htmlFor="tax-rate-shipping"
                        label={cols.appliesToShipping}
                        hint={t("shippingHelp")}
                        control={
                            <Controller
                                control={control}
                                name="appliesToShipping"
                                render={({ field }) => (
                                    <Switch
                                        id="tax-rate-shipping"
                                        aria-describedby="tax-rate-shipping-hint"
                                        checked={field.value}
                                        onCheckedChange={field.onChange}
                                    />
                                )}
                            />
                        }
                    />
                </div>
            </form>
        </Dialog>
    );
}

function Field({
    label,
    htmlFor,
    hint,
    help,
    error,
    className,
    children,
}: {
    label: string;
    htmlFor: string;
    hint?: string;
    /** Longer guidance shown in a tooltip beside the label; the fixed-height label row keeps a row of fields on one baseline. */
    help?: string;
    error?: string;
    className?: string;
    children: ReactNode;
}) {
    return (
        <div className={cn("flex flex-col gap-1.5", className)}>
            <div className="flex h-5 items-center gap-1">
                <Label htmlFor={htmlFor}>{label}</Label>
                {help ? <HelperTooltip>{help}</HelperTooltip> : null}
            </div>
            {children}
            {error ? (
                <p className="text-danger text-meta">{error}</p>
            ) : hint ? (
                <p className="text-muted-foreground text-meta">{hint}</p>
            ) : null}
        </div>
    );
}

/** No classes yet (rates need one first), a class filter that hides every rate, or no rates yet. */
function TaxRatesEmpty({
    noClasses,
    filtered,
    onShowAll,
    onAdd,
}: {
    noClasses: boolean;
    filtered: boolean;
    onShowAll: () => void;
    onAdd: () => void;
}) {
    const t = useTranslations("Tax.rates");
    const tShared = useTranslations("EmptyState");
    if (noClasses) {
        return (
            <EmptyState
                illustration="receipt"
                title={t("noClasses")}
                description={t("noClassesDescription")}
                action={{ label: t("goToClasses"), href: routes.tax.classes.generate() }}
            />
        );
    }
    if (filtered) {
        return (
            <EmptyState
                intent="no-results"
                illustration="receipt"
                title={t("empty")}
                description={t("emptyFilteredDescription")}
                action={{ label: tShared("showAll"), onClick: onShowAll }}
            />
        );
    }
    return (
        <EmptyState
            illustration="receipt"
            title={t("emptyNone")}
            description={t("emptyDescription")}
            action={{ label: t("add"), onClick: onAdd }}
        />
    );
}
