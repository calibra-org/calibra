"use client";

import {
    type InvoiceIssue,
    type InvoiceLineComputation,
    INVOICE_LIMITS,
    QUANTITY_SCALE,
    wholeTomanPrice,
} from "@raayti/invoicing";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { type KeyboardEvent, type ReactNode, useEffect, useMemo, useRef, useState } from "react";

import { type ProductPick, ProductPicker, useOrderLineAvailability } from "#/components/business/product-picker";
import { RecordCard } from "#/components/record/record-card";
import { StatusBadge } from "#/components/StatusBadge";
import { Button, IconButton } from "#/components/ui/button";
import { DataGridCellImage } from "#/components/ui/data-grid/cells";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "#/components/ui/dropdown-menu";
import { Input } from "#/components/ui/input";
import { MoneyInput } from "#/components/ui/money-input";
import { NumberField } from "#/components/ui/number-field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/ui/select";
import { SortableHandle, type SortableHandleProps, SortableItem, SortableList } from "#/components/ui/sortable-list";
import { MoreHorizontal, Pencil, Plus, StickyNote, Trash2, TriangleAlert } from "#/icons";
import { formatMoney, formatPercent } from "#/lib/format";
import { useProductPickerRows } from "#/lib/queries/product-picker";
import type { SalesInvoiceWarning } from "#/lib/queries/sales-invoices";

import { DiscountInput } from "./percent-or-amount";
import {
    customLine,
    type InvoiceFormLine,
    type InvoiceFormState,
    isUnavailable,
    lineFromPick,
    toCustomLine,
} from "./sales-invoice-form";
import { UnitField } from "./unit-field";
import type { InvoiceEditor } from "./use-invoice-editor";

const PICKER_ID = "invoice-product";
const TAX_PRESETS = [0, 900, 1000] as const;

let lineSeq = 0;
const nextKey = () => `new-${Date.now().toString(36)}-${(lineSeq += 1)}`;
const qtyId = (key: string) => `invoice-${key}-qty`;
const nameId = (key: string) => `invoice-${key}-name`;

/** «اقلام»: catalog products and free rows, in the order they print (§6.3). */
export function InvoiceItemsCard({ editor, taxRateBp }: { editor: InvoiceEditor; taxRateBp: number }) {
    const t = useTranslations("SalesInvoices.lines");
    const { form, setForm, totals, warnings } = editor;
    const unavailable = useOrderLineAvailability();
    const added = useMemo(() => {
        const counts = new Map<number, number>();
        for (const line of form.lines) {
            if (line.productId !== null) counts.set(line.productId, (counts.get(line.productId) ?? 0) + 1);
        }
        return counts;
    }, [form.lines]);

    /** A stored row carries no picture; the catalog's current one stands in for it. */
    const missingImages = useMemo(
        () => [
            ...new Set(form.lines.flatMap((line) => (line.productId !== null && line.imageUrl === null ? [line.productId] : []))),
        ],
        [form.lines],
    );
    const pictures = new Map(
        useProductPickerRows(missingImages).flatMap((row) => (row.status === "ready" ? [[row.id, row.row.thumbnailUrl]] : [])),
    );

    const lastAdded = useRef<string | null>(null);
    /** Set by «ردیف دلخواه»: the new row's name takes the focus once it is on the page. */
    const [focusName, setFocusName] = useState<string | null>(null);
    useEffect(() => {
        if (focusName !== null) document.getElementById(nameId(focusName))?.focus();
    }, [focusName]);

    const setLines = (next: (lines: InvoiceFormLine[]) => InvoiceFormLine[]) =>
        setForm((current: InvoiceFormState) => ({ ...current, lines: next(current.lines) }));
    const addPick = (pick: ProductPick) => {
        const key = nextKey();
        lastAdded.current = key;
        setLines((lines) => [...lines, lineFromPick(pick, key, taxRateBp)]);
    };
    const addCustom = () => {
        const key = nextKey();
        setLines((lines) => [...lines, customLine(key, taxRateBp)]);
        setFocusName(key);
    };
    const full = form.lines.length >= INVOICE_LIMITS.lines.max;

    return (
        <RecordCard title={t("title")}>
            <div className="flex flex-col gap-2 sm:flex-row">
                <label htmlFor={PICKER_ID} className="sr-only">
                    {t("addProduct")}
                </label>
                <ProductPicker
                    id={PICKER_ID}
                    mode="add"
                    variations
                    className="flex-1"
                    disabled={full}
                    added={added}
                    unavailable={unavailable}
                    onAdd={addPick}
                    focusAfterAdd={() => (lastAdded.current === null ? null : document.getElementById(qtyId(lastAdded.current)))}
                    placeholder={t("addProduct")}
                />
                <Button
                    type="button"
                    variant="outline"
                    className="h-9 shrink-0"
                    onClick={addCustom}
                    disabledReason={full ? t("full") : undefined}
                >
                    <Plus aria-hidden="true" />
                    {t("addCustom")}
                </Button>
            </div>
            {form.lines.length === 0 ? (
                <p className="text-muted-foreground text-ui">{t("empty")}</p>
            ) : (
                <SortableList
                    id="invoice-lines"
                    items={form.lines}
                    getId={(line) => line.key}
                    getLabel={(line) => line.name || t("customRow")}
                    onReorder={(ids) =>
                        setLines((lines) =>
                            ids.flatMap((id) => {
                                const line = lines.find((row) => row.key === id);
                                return line === undefined ? [] : [line];
                            }),
                        )
                    }
                    renderOverlay={(line) => (
                        <div className="rounded-md bg-card px-3 py-2.5 font-medium text-ui">{line.name || t("customRow")}</div>
                    )}
                >
                    <ul className="-my-1 flex flex-col divide-y divide-border-subtle" data-testid="invoice-lines">
                        {form.lines.map((line, index) => (
                            <SortableItem key={line.key} id={line.key} className="bg-card py-3">
                                {(handle) => (
                                    <LineRow
                                        line={line}
                                        imageUrl={line.imageUrl ?? pictures.get(line.productId ?? 0) ?? null}
                                        handle={handle}
                                        computed={totals.computation?.lines[index] ?? null}
                                        issue={totals.issues.find((row) => row.line === index)}
                                        warnings={warnings.get(line.key) ?? []}
                                        taxEnabled={form.taxEnabled}
                                        onChange={(next) =>
                                            setLines((lines) =>
                                                lines.map((row) => (row.key === line.key ? { ...row, ...next } : row)),
                                            )
                                        }
                                        onRemove={() => setLines((lines) => lines.filter((row) => row.key !== line.key))}
                                    />
                                )}
                            </SortableItem>
                        ))}
                    </ul>
                </SortableList>
            )}
        </RecordCard>
    );
}

interface LineRowProps {
    line: InvoiceFormLine;
    imageUrl: string | null;
    handle: SortableHandleProps;
    computed: InvoiceLineComputation | null;
    issue: InvoiceIssue | undefined;
    warnings: readonly SalesInvoiceWarning[];
    taxEnabled: boolean;
    onChange: (next: Partial<InvoiceFormLine>) => void;
    onRemove: () => void;
}

const CUSTOM_QUANTITY_FORMAT = { maximumFractionDigits: 3 } as const;

/** One row: what it is and its total on top, then quantity, unit, price, discount and tax. */
/** An empty custom row's name fails the length rule's minimum: say what is missing, not "too long". */
function issueKey(issue: InvoiceIssue, name: string): string {
    if (issue.code === "E_SALES_INVOICE_TEXT_LENGTH" && issue.field === "name" && name.trim() === "") return "NAME_REQUIRED";
    return issue.code;
}

function LineRow({ line, imageUrl, handle, computed, issue, warnings, taxEnabled, onChange, onRemove }: LineRowProps) {
    const t = useTranslations("SalesInvoices.lines");
    const issuesT = useTranslations("SalesInvoices.issues");
    const locale = useLocale() as Locale;
    const [noteOpen, setNoteOpen] = useState(line.note !== "");
    const id = (part: string) => `invoice-${line.key}-${part}`;
    const isProduct = line.kind === "product";
    const unavailable = isProduct && isUnavailable(warnings);
    /**
     * A row freshly picked while sold out can only come from a stale panel; the server's warning says the
     * rest. A row just turned into a custom one left the catalog, and its warnings with it.
     */
    const shown = isProduct ? warnings.filter((warning) => warning.code !== "price_changed") : [];

    /** Enter in the quantity goes back to the search, for the next product (§6.3). */
    const onQuantityKey = (event: KeyboardEvent) => {
        if (event.key !== "Enter") return;
        event.preventDefault();
        document.getElementById(PICKER_ID)?.click();
    };

    return (
        <div className="flex flex-col gap-2.5">
            <div className="flex min-w-0 items-center gap-2">
                <SortableHandle {...handle} className="-ms-1.5" />
                {isProduct ? <DataGridCellImage src={imageUrl} size={10} /> : null}
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    {isProduct ? (
                        <>
                            <bdi className="line-clamp-2 font-medium text-foreground text-ui">{line.name}</bdi>
                            <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-meta text-muted-foreground">
                                {line.variant === null ? null : <bdi>{line.variant}</bdi>}
                                {line.sku === null ? null : <bdi dir="ltr">{line.sku}</bdi>}
                                {line.stock === null ? null : <StockPill stock={line.stock} />}
                            </span>
                        </>
                    ) : (
                        <Input
                            id={nameId(line.key)}
                            aria-label={t("name")}
                            placeholder={t("namePlaceholder")}
                            maxLength={INVOICE_LIMITS.name.max}
                            value={line.name}
                            onChange={(event) => onChange({ name: event.target.value })}
                        />
                    )}
                </div>
                <span className="shrink-0 text-end font-medium text-foreground text-ui tabular-nums" data-testid="line-total">
                    {computed === null ? "—" : formatMoney(computed.total, locale)}
                </span>
                <DropdownMenu>
                    <DropdownMenuTrigger
                        render={
                            <IconButton type="button" variant="ghost" size="sm" aria-label={t("menu", { name: line.name })}>
                                <MoreHorizontal aria-hidden="true" />
                            </IconButton>
                        }
                    />
                    <DropdownMenuContent align="end">
                        <DropdownMenuItem onClick={() => setNoteOpen(true)}>
                            <StickyNote aria-hidden="true" />
                            {t("note")}
                        </DropdownMenuItem>
                        {unavailable ? (
                            <DropdownMenuItem onClick={() => onChange(toCustomLine(line))}>
                                <Pencil aria-hidden="true" />
                                {t("toCustom")}
                            </DropdownMenuItem>
                        ) : null}
                        <DropdownMenuItem variant="danger" onClick={onRemove}>
                            <Trash2 aria-hidden="true" />
                            {t("remove")}
                        </DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>
            </div>

            <div className="grid grid-cols-2 gap-x-2 gap-y-2.5 sm:ps-7.5 lg:grid-cols-[6rem_6rem_minmax(0,1fr)_minmax(0,1.35fr)_auto]">
                <LineField label={t("quantity")} htmlFor={qtyId(line.key)}>
                    <div onKeyDown={onQuantityKey} role="presentation">
                        <NumberField
                            id={qtyId(line.key)}
                            value={line.quantityMilli / QUANTITY_SCALE}
                            min={isProduct ? 1 : 0.001}
                            step={1}
                            hideSteppers
                            format={isProduct ? undefined : CUSTOM_QUANTITY_FORMAT}
                            onValueChange={(next) => onChange({ quantityMilli: quantityMilli(next, isProduct) })}
                            aria-invalid={issue?.field === "quantityMilli"}
                        />
                    </div>
                </LineField>
                <LineField label={t("unit")} htmlFor={id("unit")}>
                    <UnitField id={id("unit")} value={line.unit} onChange={(unit) => onChange({ unit })} />
                </LineField>
                <LineField label={t("unitPrice")} htmlFor={id("price")}>
                    <MoneyInput
                        id={id("price")}
                        valueMinor={line.unitPrice}
                        onChangeMinor={(next) => onChange({ unitPrice: next ?? 0 })}
                        aria-invalid={issue?.field === "unitPrice"}
                    />
                </LineField>
                <LineField label={t("discount")} htmlFor={id("discount")}>
                    <DiscountInput
                        id={id("discount")}
                        value={line.discount}
                        onChange={(discount) => onChange({ discount })}
                        invalid={issue?.field === "discount"}
                    />
                </LineField>
                {taxEnabled ? (
                    <LineField label={t("tax")} htmlFor={id("tax")}>
                        <TaxField id={id("tax")} value={line.taxRateBp} onChange={(taxRateBp) => onChange({ taxRateBp })} />
                    </LineField>
                ) : null}
            </div>

            {noteOpen ? (
                <div className="sm:ps-7.5">
                    <Input
                        aria-label={t("note")}
                        placeholder={t("notePlaceholder")}
                        maxLength={INVOICE_LIMITS.note.max}
                        value={line.note}
                        onChange={(event) => onChange({ note: event.target.value })}
                    />
                </div>
            ) : null}

            {isProduct && line.catalogPrice !== null && wholeTomanPrice(line.catalogPrice) !== line.unitPrice ? (
                <p className="text-meta text-muted-foreground sm:ps-7.5">
                    {t("sitePrice", { price: formatMoney(line.catalogPrice, locale) })}
                </p>
            ) : null}
            {issue === undefined ? null : (
                <p className="text-danger text-meta sm:ps-7.5" role="alert">
                    {issuesT(issueKey(issue, line.name))}
                </p>
            )}
            {shown.map((warning) => (
                <p key={warning.code} className="flex items-center gap-1.5 text-meta text-warning sm:ps-7.5">
                    <TriangleAlert className="size-3.5 shrink-0" aria-hidden="true" />
                    {t(`warnings.${warning.code}`)}
                </p>
            ))}
        </div>
    );
}

function quantityMilli(value: number | null, whole: boolean): number {
    const quantity = value ?? 0;
    return whole ? Math.max(1, Math.round(quantity)) * QUANTITY_SCALE : Math.max(1, Math.round(quantity * QUANTITY_SCALE));
}

function LineField({ label, htmlFor, children }: { label: string; htmlFor: string; children: ReactNode }) {
    return (
        <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor={htmlFor} className="text-meta text-muted-foreground">
                {label}
            </label>
            {children}
        </div>
    );
}

const STOCK_TONE = { in_stock: "success", on_backorder: "warning", out_of_stock: "danger" } as const;

function StockPill({ stock }: { stock: keyof typeof STOCK_TONE }) {
    const t = useTranslations("SalesInvoices.lines.stock");
    return <StatusBadge tone={STOCK_TONE[stock]}>{t(stock)}</StatusBadge>;
}

/** «۰٪ / ۹٪ / ۱۰٪ / سفارشی». */
function TaxField({ id, value, onChange }: { id: string; value: number; onChange: (next: number) => void }) {
    const t = useTranslations("SalesInvoices.lines");
    const locale = useLocale() as Locale;
    const preset = (TAX_PRESETS as readonly number[]).includes(value);
    const [custom, setCustom] = useState(!preset);
    const label = (key: unknown) => (key === "custom" ? t("taxCustom") : formatPercent(Number(key) / 100, locale));
    return (
        <div className="flex items-center gap-1.5">
            <Select
                value={custom ? "custom" : String(value)}
                onValueChange={(next) => {
                    setCustom(next === "custom");
                    if (next !== "custom") onChange(Number(next));
                }}
            >
                <SelectTrigger id={id} className="min-w-20">
                    <SelectValue>{label}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                    {[...TAX_PRESETS.map(String), "custom"].map((key) => (
                        <SelectItem key={key} value={key}>
                            {label(key)}
                        </SelectItem>
                    ))}
                </SelectContent>
            </Select>
            {custom ? (
                <>
                    <label htmlFor={`${id}-rate`} className="sr-only">
                        {t("taxCustomRate")}
                    </label>
                    <NumberField
                        id={`${id}-rate`}
                        className="w-20"
                        hideSteppers
                        suffix="٪"
                        min={0}
                        max={100}
                        format={{ maximumFractionDigits: 2 }}
                        value={value / 100}
                        onValueChange={(next) => onChange(Math.round((next ?? 0) * 100))}
                    />
                </>
            ) : null}
        </div>
    );
}
