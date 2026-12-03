"use client";

import { OverlayTarget } from "@raayti/panel-kit/motion";
import { useLocale, useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import { useFormState, useWatch } from "react-hook-form";

import { RecordCard } from "#/components/record/record-card";
import { StatusBadge, type StatusTone } from "#/components/StatusBadge";
import { ConfirmDialog } from "#/components/ui/alert-dialog";
import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import { Checkbox } from "#/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "#/components/ui/dialog";
import { MoneyInput } from "#/components/ui/money-input";
import { NumberField } from "#/components/ui/number-field";
import { SegmentedControl, SegmentedControlItem } from "#/components/ui/segmented-control";
import { ImageIcon, Layers, Pencil, Plus } from "#/icons";
import { localizeMoneyConfig } from "#/lib/currency/config";
import { useMoney } from "#/lib/currency/provider";
import { variantUrl } from "#/lib/media-variants";
import { useGlobalAttributes } from "#/lib/products/queries";
import { cn } from "#/lib/utils";

import { adjustPrice, saleSchedule, stockAttention, versionLabel } from "../product-facts";
import type { VersionDraft } from "../schema";
import { useMediaUrlMap } from "../sections/media-url-map";
import { type TermInfo, useTermIndex } from "../use-term-index";

import { ChoicesSheet } from "./choices-sheet";
import { useErrorText, useProductForm } from "./shared";
import { VersionSheet } from "./version-sheet";

const STATUS_TONE: Record<VersionDraft["status"], StatusTone> = {
    active: "success",
    inactive: "neutral",
    draft: "neutral",
    archived: "neutral",
};

type VersionFilter = "all" | "attention" | "archived";

/** The grid both the header row and each version row use; it stacks on a phone. */
const ROW_GRID = cn(
    "grid grid-cols-[1.25rem_2rem_minmax(0,1fr)] items-center gap-x-3 gap-y-2",
    "md:grid-cols-[1.25rem_2rem_minmax(0,1fr)_8.5rem_8.5rem_6rem_5.5rem]",
);

/** Names for versions: term names from every attribute the versions pin, plus the attribute names. */
export function useVersionNames(versions: readonly VersionDraft[]) {
    const tVersions = useTranslations("Products.record.versions");
    const attributes = useGlobalAttributes();
    const attributeIds = useMemo(
        () => [...new Set(versions.flatMap((version) => version.pins.map((pin) => pin.attributeId)))],
        [versions],
    );
    const index = useTermIndex(attributeIds);
    const termNames = useMemo(() => {
        const out: Record<number, string> = {};
        for (const term of Object.values(index.terms)) out[term.id] = term.name;
        return out;
    }, [index.terms]);
    const attributeNames = useMemo(() => {
        const out: Record<number, string> = {};
        for (const attribute of attributes.data ?? []) out[attribute.id] = attribute.name;
        return out;
    }, [attributes.data]);
    return {
        terms: index.terms,
        isLoading: index.isLoading,
        nameOf: (version: VersionDraft): string =>
            versionLabel(version.pins, termNames, attributeNames, tVersions("any")) ??
            (index.isLoading ? tVersions("loadingName") : tVersions("untitled")),
    };
}

/**
 * «نسخه‌ها» (`docs/detail-pages.md` §2.2 item 5), the variable product's one card for how it sells:
 *
 * - the **choices summary**: one row per attribute used for versions, its chosen values as tags in
 *   drag order, and «ویرایش انتخاب‌ها» (a sheet with search, drag order and inline create);
 * - the **versions table**: each version by its term names («مشکی / ۱۲۸GB»), its SKU, price, sale
 *   price, stock (with «کم» / «ناموجود») and status. Price and stock cells are form fields: nothing is
 *   sent until the header Save, which batches them (P0-1);
 * - selection gives a bulk bar (price, stock, activate / deactivate, remove); a row opens the
 *   version sheet with everything else about that version.
 *
 * Rows added by the choices sheet are marked «جدید» and are created on Save.
 */
export function VersionsCard({ defaultThreshold, coverMediaId }: { defaultThreshold: number; coverMediaId: number | null }) {
    const t = useTranslations("Products.record.versions");
    const { config: moneyConfig } = useMoney();
    const locale = useLocale();
    /** The row inputs carry no currency chip (it would eat a third of a cell), so the column heads name it. */
    const currencySymbol = localizeMoneyConfig(moneyConfig, locale).symbol;
    const tChoices = useTranslations("Products.record.choices");
    const { control, setValue } = useProductForm();
    const versions = useWatch({ control, name: "versions" });
    const links = useWatch({ control, name: "attributeLinks" });
    const names = useVersionNames(versions);
    const [choicesFor, setChoicesFor] = useState<{ opened: number } | null>(null);
    const openChoices = () => setChoicesFor({ opened: Date.now() });
    const [editing, setEditing] = useState<{ key: string } | null>(null);
    const [filter, setFilter] = useState<VersionFilter>("all");
    const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set());
    const [priceOpen, setPriceOpen] = useState(false);
    const [stockOpen, setStockOpen] = useState(false);
    const [removeOpen, setRemoveOpen] = useState(false);

    const choiceLinks = links.filter((link) => link.usedForVariation);
    const archivedCount = versions.filter((version) => version.status === "archived").length;
    const newCount = versions.filter((version) => version.id === null).length;
    const visible = versions
        .map((version, index) => ({ version, index }))
        .filter(({ version }) => {
            if (filter === "archived") return version.status === "archived";
            if (version.status === "archived") return false;
            if (filter === "attention") {
                return (
                    stockAttention(version.stock, defaultThreshold) !== "ok" ||
                    (version.status === "active" && version.regularPriceMinor === null)
                );
            }
            return true;
        });
    const selectedRows = versions.filter((version) => selected.has(version.key));
    const allVisibleSelected = visible.length > 0 && visible.every(({ version }) => selected.has(version.key));

    const writeVersions = (next: VersionDraft[]) => setValue("versions", next, { shouldDirty: true });
    const updateSelected = (patch: (version: VersionDraft) => VersionDraft) =>
        writeVersions(versions.map((version) => (selected.has(version.key) ? patch(version) : version)));
    const toggle = (key: string, on: boolean) =>
        setSelected((current) => {
            const next = new Set(current);
            if (on) next.add(key);
            else next.delete(key);
            return next;
        });

    return (
        <RecordCard
            title={t("title")}
            description={choiceLinks.length === 0 ? undefined : t("description")}
            action={
                choiceLinks.length === 0 ? undefined : (
                    <Button type="button" variant="ghost" size="sm" onClick={openChoices}>
                        <Pencil aria-hidden="true" />
                        {t("editChoices")}
                    </Button>
                )
            }
        >
            {choiceLinks.length === 0 ? (
                <div className="flex flex-col items-start gap-2 rounded-md bg-inset p-4">
                    <span className="flex items-center gap-2 font-medium text-foreground text-ui">
                        <Layers className="size-4 text-muted-foreground" aria-hidden="true" />
                        {t("noChoices")}
                    </span>
                    <p className="text-meta text-muted-foreground">{t("noChoicesHint")}</p>
                    <Button type="button" size="sm" onClick={openChoices}>
                        <Plus aria-hidden="true" />
                        {t("addChoices")}
                    </Button>
                </div>
            ) : (
                <ChoicesSummary links={choiceLinks} terms={names.terms} />
            )}

            {versions.length > 0 && (
                <div className="flex flex-col gap-2">
                    <div className="flex min-h-8 flex-wrap items-center justify-between gap-2">
                        {selectedRows.length > 0 ? (
                            <div className="flex flex-1 flex-wrap items-center gap-1.5 rounded-md bg-selected px-2 py-1">
                                <span className="me-1 font-medium text-foreground text-ui tabular-nums">
                                    {t("selected", { count: selectedRows.length })}
                                </span>
                                <Button type="button" variant="ghost" size="sm" onClick={() => setPriceOpen(true)}>
                                    {t("bulk.setPrice")}
                                </Button>
                                <Button type="button" variant="ghost" size="sm" onClick={() => setStockOpen(true)}>
                                    {t("bulk.setStock")}
                                </Button>
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => updateSelected((v) => ({ ...v, status: "active" }))}
                                >
                                    {t("bulk.activate")}
                                </Button>
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => updateSelected((v) => ({ ...v, status: "inactive" }))}
                                >
                                    {t("bulk.deactivate")}
                                </Button>
                                <Button type="button" variant="ghost" tone="danger" size="sm" onClick={() => setRemoveOpen(true)}>
                                    {t("bulk.remove")}
                                </Button>
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    className="ms-auto"
                                    onClick={() => setSelected(new Set())}
                                >
                                    {t("bulk.clear")}
                                </Button>
                            </div>
                        ) : (
                            <SegmentedControl
                                aria-label={t("filter.label")}
                                value={filter}
                                onValueChange={(next) => setFilter(next as VersionFilter)}
                            >
                                <SegmentedControlItem value="all">{t("filter.all")}</SegmentedControlItem>
                                <SegmentedControlItem value="attention">{t("filter.attention")}</SegmentedControlItem>
                                {archivedCount > 0 && (
                                    <SegmentedControlItem value="archived">{t("filter.archived")}</SegmentedControlItem>
                                )}
                            </SegmentedControl>
                        )}
                    </div>

                    <div className="flex flex-col">
                        <div
                            className={cn(
                                ROW_GRID,
                                "h-10 border-border-subtle border-b font-medium text-faint text-meta max-md:hidden",
                            )}
                        >
                            <span className="flex items-center">
                                <Checkbox
                                    aria-label={t("selectAll")}
                                    checked={allVisibleSelected}
                                    indeterminate={
                                        !allVisibleSelected && visible.some(({ version }) => selected.has(version.key))
                                    }
                                    onCheckedChange={(checked) =>
                                        setSelected((current) => {
                                            const next = new Set(current);
                                            for (const { version } of visible) {
                                                if (checked) next.add(version.key);
                                                else next.delete(version.key);
                                            }
                                            return next;
                                        })
                                    }
                                />
                            </span>
                            <span aria-hidden="true" className="col-span-2">
                                {t("columns.version")}
                            </span>
                            <span aria-hidden="true">
                                {t("columns.price")} <span className="font-normal">({currencySymbol})</span>
                            </span>
                            <span aria-hidden="true">
                                {t("columns.salePrice")} <span className="font-normal">({currencySymbol})</span>
                            </span>
                            <span aria-hidden="true">{t("columns.stock")}</span>
                            <span aria-hidden="true">{t("columns.status")}</span>
                        </div>
                        {visible.length === 0 ? (
                            <p className="py-6 text-center text-muted-foreground text-ui">{t("filterEmpty")}</p>
                        ) : (
                            <ul
                                aria-label={t("title")}
                                data-slot="versions"
                                className="flex flex-col divide-y divide-border-subtle"
                            >
                                {visible.map(({ version, index }) => (
                                    <VersionRow
                                        key={version.key}
                                        version={version}
                                        index={index}
                                        name={names.nameOf(version)}
                                        coverMediaId={coverMediaId}
                                        defaultThreshold={defaultThreshold}
                                        currencySymbol={currencySymbol}
                                        selected={selected.has(version.key)}
                                        onSelect={(on) => toggle(version.key, on)}
                                        onOpen={() => setEditing({ key: version.key })}
                                    />
                                ))}
                            </ul>
                        )}
                    </div>
                    {newCount > 0 && <p className="text-meta text-muted-foreground">{t("pendingNote", { count: newCount })}</p>}
                </div>
            )}
            {choiceLinks.length > 0 && versions.length === 0 && <p className="text-muted-foreground text-ui">{t("empty")}</p>}

            <OverlayTarget target={choicesFor} identity={(row) => row.opened}>
                {(_row, { open }) => (
                    <ChoicesSheet
                        open={open}
                        onOpenChange={(next) => (next ? undefined : setChoicesFor(null))}
                        title={tChoices("sheetTitle")}
                    />
                )}
            </OverlayTarget>
            <OverlayTarget target={editing} identity={(row) => row.key}>
                {(row, { open }) => (
                    <VersionSheet
                        open={open}
                        versionKey={row.key}
                        defaultThreshold={defaultThreshold}
                        nameOf={names.nameOf}
                        onClose={() => setEditing(null)}
                    />
                )}
            </OverlayTarget>
            <BulkPriceDialog
                open={priceOpen}
                count={selectedRows.length}
                onOpenChange={setPriceOpen}
                onApply={(target, change) =>
                    updateSelected((version) => ({
                        ...version,
                        [target]: adjustPrice(version[target], change),
                    }))
                }
            />
            <BulkStockDialog
                open={stockOpen}
                count={selectedRows.length}
                onOpenChange={setStockOpen}
                onApply={(quantity) =>
                    updateSelected((version) => ({ ...version, stock: { ...version.stock, manageStock: true, quantity } }))
                }
            />
            <ConfirmDialog
                open={removeOpen}
                onOpenChange={setRemoveOpen}
                title={t("removeConfirm.title", { count: selectedRows.length })}
                description={t("removeConfirm.body")}
                confirmLabel={t("removeConfirm.confirm")}
                cancelLabel={t("removeConfirm.cancel")}
                tone="danger"
                onConfirm={() => {
                    writeVersions(versions.filter((version) => !selected.has(version.key)));
                    setSelected(new Set());
                }}
            />
        </RecordCard>
    );
}

/**
 * «رنگ: [مشکی] [سفید] [آبی]»: each choice's chosen values as tags, colour swatches where they have one.
 * One grid for every choice: the label column is as wide as the longest name, so «رنگ» sits right beside
 * its values and several choices still line up.
 */
function ChoicesSummary({
    links,
    terms,
}: {
    links: { attributeId: number; termIds: number[] }[];
    terms: Record<number, TermInfo>;
}) {
    const attributes = useGlobalAttributes();
    return (
        <dl className="grid grid-cols-[max-content_minmax(0,1fr)] items-center gap-x-3 gap-y-2">
            {links.map((link) => (
                <div key={link.attributeId} className="contents">
                    <dt className="text-meta text-muted-foreground">
                        {attributes.data?.find((attribute) => attribute.id === link.attributeId)?.name ?? "…"}
                    </dt>
                    <dd className="flex flex-wrap items-center gap-1.5">
                        {link.termIds.map((id) => {
                            const term = terms[id];
                            return (
                                <span
                                    key={id}
                                    className="inline-flex h-6 items-center gap-1.5 rounded-md bg-muted px-2 text-foreground text-meta"
                                >
                                    {term?.colorHex ? (
                                        <span
                                            aria-hidden="true"
                                            className="size-3 rounded-sm border border-border"
                                            style={{ backgroundColor: term.colorHex }}
                                        />
                                    ) : null}
                                    {term?.name ?? "…"}
                                </span>
                            );
                        })}
                    </dd>
                </div>
            ))}
        </dl>
    );
}

function VersionRow({
    version,
    index,
    name,
    coverMediaId,
    defaultThreshold,
    currencySymbol,
    selected,
    onSelect,
    onOpen,
}: {
    version: VersionDraft;
    index: number;
    name: string;
    coverMediaId: number | null;
    defaultThreshold: number;
    /** Shown in the phone caption above the price (the table head that names it is hidden there). */
    currencySymbol: string;
    selected: boolean;
    onSelect: (on: boolean) => void;
    onOpen: () => void;
}) {
    const t = useTranslations("Products.record.versions");
    const errorText = useErrorText();
    const { control, setValue } = useProductForm();
    const { errors } = useFormState({ control, name: `versions.${index}` as const });
    const rowErrors = errors.versions?.[index];
    const priceError = errorText(rowErrors?.regularPriceMinor?.message);
    const saleError = errorText(rowErrors?.salePriceMinor?.message);
    const { getMedia } = useMediaUrlMap();
    const imageUrl = variantUrl(getMedia(version.imageMediaId ?? coverMediaId ?? -1), "thumbnail");
    const attention = stockAttention(version.stock, defaultThreshold);
    const tStats = useTranslations("Products.record.stats");
    const saleEnded = saleSchedule(version.salePriceMinor, version.saleStartsAt, version.saleEndsAt).kind === "ended";
    const path = `versions.${index}` as const;
    const set = (key: "regularPriceMinor" | "salePriceMinor", value: number | null) =>
        setValue(key === "regularPriceMinor" ? `${path}.regularPriceMinor` : `${path}.salePriceMinor`, value, {
            shouldDirty: true,
        });

    return (
        <li
            data-selected={selected || undefined}
            className={cn(
                ROW_GRID,
                "py-2 transition-colors duration-150 hover:bg-inset hover:duration-0 motion-reduce:transition-none",
                selected && "bg-selected hover:bg-selected",
                version.status === "archived" && "opacity-70",
            )}
        >
            <span className="flex items-center">
                <Checkbox
                    aria-label={t("selectRow", { name })}
                    checked={selected}
                    onCheckedChange={(checked) => onSelect(checked)}
                />
            </span>
            <button
                type="button"
                onClick={onOpen}
                aria-label={t("open", { name })}
                className="col-span-2 grid min-w-0 grid-cols-[2rem_minmax(0,1fr)] items-center gap-3 rounded-sm text-start outline-none focus-visible:outline-2 focus-visible:outline-ring"
            >
                <span className="grid size-8 place-items-center overflow-hidden rounded-sm border border-border-subtle bg-inset">
                    {imageUrl === null ? (
                        <ImageIcon className="size-3.5 text-faint" aria-hidden="true" />
                    ) : (
                        // oxlint-disable-next-line nextjs/no-img-element -- media thumbnail, no Next/Image loader configured
                        <img src={imageUrl} alt="" loading="lazy" className="h-full w-full object-contain" />
                    )}
                </span>
                <span className="flex min-w-0 flex-col">
                    <span className="flex min-w-0 items-center gap-1.5">
                        <span className="truncate font-medium text-foreground text-ui" dir="auto">
                            {name}
                        </span>
                        {version.id === null && (
                            <Badge variant="secondary" tone="info" className="shrink-0">
                                {t("new")}
                            </Badge>
                        )}
                    </span>
                    <span className="flex min-w-0 items-center gap-2 text-meta text-muted-foreground">
                        {version.sku ? (
                            <bdi dir="ltr" className="truncate font-mono">
                                {version.sku}
                            </bdi>
                        ) : null}
                        <span className="md:hidden">
                            <StatusBadge tone={STATUS_TONE[version.status]}>{t(`statusOptions.${version.status}`)}</StatusBadge>
                        </span>
                    </span>
                </span>
            </button>
            <span data-field={`${path}.regularPriceMinor`} className="col-start-3 md:col-start-auto">
                <label htmlFor={`${path}.regularPriceMinor`} className="sr-only">
                    {t("priceFor", { name })}
                </label>
                <span aria-hidden="true" className="mb-0.5 block text-micro text-muted-foreground md:hidden">
                    {t("columns.price")} ({currencySymbol})
                </span>
                <MoneyInput
                    id={`${path}.regularPriceMinor`}
                    valueMinor={version.regularPriceMinor}
                    onChangeMinor={(next) => set("regularPriceMinor", next)}
                    nullable
                    min={0}
                    suffix=""
                    aria-invalid={priceError !== undefined}
                    className="h-8"
                />
                {priceError !== undefined && <span className="mt-0.5 block text-danger text-micro">{priceError}</span>}
            </span>
            <span data-field={`${path}.salePriceMinor`} className="col-start-3 md:col-start-auto max-md:hidden">
                <label htmlFor={`${path}.salePriceMinor`} className="sr-only">
                    {t("salePriceFor", { name })}
                </label>
                <MoneyInput
                    id={`${path}.salePriceMinor`}
                    valueMinor={version.salePriceMinor}
                    onChangeMinor={(next) => set("salePriceMinor", next)}
                    nullable
                    min={0}
                    suffix=""
                    aria-invalid={saleError !== undefined}
                    className="h-8"
                />
                {saleError !== undefined ? (
                    <span className="mt-0.5 block text-danger text-micro">{saleError}</span>
                ) : saleEnded ? (
                    <span className="mt-0.5 block text-danger text-micro">{tStats("saleEnded")}</span>
                ) : null}
            </span>
            <span className="col-start-3 flex flex-col md:col-start-auto">
                <span aria-hidden="true" className="mb-0.5 block text-micro text-muted-foreground md:hidden">
                    {t("columns.stock")}
                </span>
                <span className="flex items-center gap-1.5">
                    {version.stock.manageStock ? (
                        <>
                            <label htmlFor={`${path}.stock.quantity`} className="sr-only">
                                {t("stockFor", { name })}
                            </label>
                            <NumberField
                                id={`${path}.stock.quantity`}
                                value={version.stock.quantity}
                                onValueChange={(next) =>
                                    setValue(`${path}.stock.quantity`, Math.max(0, Math.round(next ?? 0)), { shouldDirty: true })
                                }
                                min={0}
                                hideSteppers
                                className="w-full"
                                inputClassName="h-8"
                            />
                        </>
                    ) : (
                        <span className="truncate text-meta text-muted-foreground">{t("untracked")}</span>
                    )}
                </span>
                {/** A caption under the field, like the sale column's «حراج به پایان رسیده»: a pill beside the input overflowed into the status column. */}
                {attention !== "ok" && (
                    <span className={cn("mt-0.5 block text-micro", attention === "out" ? "text-danger" : "text-warning")}>
                        {t(`stockPill.${attention}`)}
                    </span>
                )}
            </span>
            <span className="max-md:hidden">
                <StatusBadge tone={STATUS_TONE[version.status]}>{t(`statusOptions.${version.status}`)}</StatusBadge>
            </span>
        </li>
    );
}

/** «تنظیم قیمت…»: a fixed price or a ±% change, on the price or the sale price of the selected versions. */
function BulkPriceDialog({
    open,
    count,
    onOpenChange,
    onApply,
}: {
    open: boolean;
    count: number;
    onOpenChange: (open: boolean) => void;
    onApply: (
        target: "regularPriceMinor" | "salePriceMinor",
        change: { mode: "set"; amount: number } | { mode: "percent"; percent: number },
    ) => void;
}) {
    const t = useTranslations("Products.record.versions.priceDialog");
    const [mode, setMode] = useState<"set" | "percent">("set");
    const [target, setTarget] = useState<"regularPriceMinor" | "salePriceMinor">("regularPriceMinor");
    const [amount, setAmount] = useState<number | null>(null);
    const [percent, setPercent] = useState<number | null>(null);
    const ready = mode === "set" ? amount !== null : percent !== null && percent !== 0;
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent size="sm">
                <DialogHeader>
                    <DialogTitle>{t("title", { count })}</DialogTitle>
                    <DialogDescription className="sr-only">{t("title", { count })}</DialogDescription>
                </DialogHeader>
                <div className="flex flex-col gap-4">
                    <div className="flex flex-col gap-1.5">
                        <span id="bulk-price-target" className="font-medium text-foreground text-ui">
                            {t("target")}
                        </span>
                        <SegmentedControl
                            aria-labelledby="bulk-price-target"
                            value={target}
                            onValueChange={(next) => setTarget(next)}
                            size="md"
                        >
                            <SegmentedControlItem value="regularPriceMinor">{t("targetRegular")}</SegmentedControlItem>
                            <SegmentedControlItem value="salePriceMinor">{t("targetSale")}</SegmentedControlItem>
                        </SegmentedControl>
                    </div>
                    <div className="flex flex-col gap-1.5">
                        <span id="bulk-price-mode" className="font-medium text-foreground text-ui">
                            {t("mode")}
                        </span>
                        <SegmentedControl
                            aria-labelledby="bulk-price-mode"
                            value={mode}
                            onValueChange={(next) => setMode(next)}
                            size="md"
                        >
                            <SegmentedControlItem value="set">{t("set")}</SegmentedControlItem>
                            <SegmentedControlItem value="percent">{t("percent")}</SegmentedControlItem>
                        </SegmentedControl>
                    </div>
                    {mode === "set" ? (
                        <div className="flex flex-col gap-1.5">
                            <label htmlFor="bulk-price-amount" className="font-medium text-foreground text-ui">
                                {t("amount")}
                            </label>
                            <MoneyInput id="bulk-price-amount" valueMinor={amount} onChangeMinor={setAmount} nullable min={0} />
                        </div>
                    ) : (
                        <div className="flex flex-col gap-1.5">
                            <label htmlFor="bulk-price-percent" className="font-medium text-foreground text-ui">
                                {t("percentValue")}
                            </label>
                            <NumberField
                                id="bulk-price-percent"
                                value={percent}
                                onValueChange={setPercent}
                                nullable
                                min={-99}
                                max={1000}
                                suffix="٪"
                                aria-describedby="bulk-price-percent-hint"
                            />
                            <p id="bulk-price-percent-hint" className="text-meta text-muted-foreground">
                                {t("percentHint")}
                            </p>
                        </div>
                    )}
                </div>
                <DialogFooter>
                    <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
                        {t("cancel")}
                    </Button>
                    <Button
                        type="button"
                        variant="primary"
                        disabled={!ready}
                        onClick={() => {
                            if (mode === "set" && amount !== null) onApply(target, { mode: "set", amount });
                            if (mode === "percent" && percent !== null) onApply(target, { mode: "percent", percent });
                            onOpenChange(false);
                        }}
                    >
                        {t("apply")}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

/** «تنظیم موجودی…»: one quantity for the selected versions (turns tracking on). */
function BulkStockDialog({
    open,
    count,
    onOpenChange,
    onApply,
}: {
    open: boolean;
    count: number;
    onOpenChange: (open: boolean) => void;
    onApply: (quantity: number) => void;
}) {
    const t = useTranslations("Products.record.versions.stockDialog");
    const [quantity, setQuantity] = useState<number | null>(null);
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent size="sm">
                <DialogHeader>
                    <DialogTitle>{t("title", { count })}</DialogTitle>
                    <DialogDescription>{t("hint")}</DialogDescription>
                </DialogHeader>
                <div className="flex flex-col gap-1.5">
                    <label htmlFor="bulk-stock-quantity" className="font-medium text-foreground text-ui">
                        {t("quantity")}
                    </label>
                    <NumberField
                        id="bulk-stock-quantity"
                        value={quantity}
                        onValueChange={setQuantity}
                        nullable
                        min={0}
                        step={1}
                    />
                </div>
                <DialogFooter>
                    <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
                        {t("cancel")}
                    </Button>
                    <Button
                        type="button"
                        variant="primary"
                        disabled={quantity === null}
                        onClick={() => {
                            if (quantity !== null) onApply(Math.max(0, Math.round(quantity)));
                            onOpenChange(false);
                        }}
                    >
                        {t("apply")}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
