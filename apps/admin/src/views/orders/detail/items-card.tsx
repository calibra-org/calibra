"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useId, useState } from "react";

import { type ProductPick, ProductPicker, useOrderLineAvailability } from "#/components/business/product-picker";
import { RecordCard } from "#/components/record/record-card";
import { StatusBadge } from "#/components/StatusBadge";
import { Button, IconButton } from "#/components/ui/button";
import { DataGridCellImage } from "#/components/ui/data-grid/cells";
import { Input } from "#/components/ui/input";
import { MoneyInput } from "#/components/ui/money-input";
import { NumberField } from "#/components/ui/number-field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/ui/select";
import { Pencil, Plus, RotateCcw, Trash2, X } from "#/icons";
import { formatDate, formatMoney, formatNumber } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { isPaymentReceived } from "#/lib/payment-status";
import { useOrderRefunds } from "#/lib/queries/orders";
import { useShippingMethods } from "#/lib/queries/shipping";
import { routes } from "#/lib/routes";
import type { AdminOrder, AdminOrderLineItem } from "#/lib/types";
import { cn } from "#/lib/utils";

import { type OrderActionPlan, paymentKind } from "../shared/order-actions";

import type { ItemsDraft } from "./items-draft";
import { refundedQuantities } from "./refund-plan";
import type { ItemsEditor } from "./use-items-editor";

interface ItemsCardProps {
    order: AdminOrder;
    plan: OrderActionPlan;
    editor: ItemsEditor;
}

/**
 * «اقلام» (`docs/detail-pages.md` §3.3 (3)): what was sold as a read view, with the receipt under it in
 * the same card. In the allowed states the header action «ویرایش اقلام» swaps in the edit mode:
 * quantities, prices, removals, added products (with their versions), fees, the shipping method and
 * coupons, all held in a draft that the header's «ذخیرهٔ اقلام» saves. A paid order points at refunds.
 */
export function ItemsCard({ order, plan, editor }: ItemsCardProps) {
    const t = useTranslations("Orders.record.items");
    const tEdit = useTranslations("Orders.record.itemsEdit");
    const locale = useLocale() as Locale;
    const { data: refundsData } = useOrderRefunds(order.id);
    const refunded = refundedQuantities(refundsData?.data ?? []);

    const action =
        plan.canEditItems && !editor.editing ? (
            <Button type="button" variant="ghost" size="sm" onClick={editor.start} data-testid="edit-items">
                <Pencil aria-hidden="true" />
                {t("edit")}
            </Button>
        ) : undefined;

    const footer = editor.editing ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-ui" data-testid="items-new-total">
                {tEdit.rich("newTotal", {
                    total: formatMoney(editor.estimate.total, locale),
                    delta: signedMoney(editor.estimate.delta, locale),
                    b: (chunks) => <span className="font-semibold tabular-nums">{chunks}</span>,
                })}
                <span className="ms-2 text-meta text-muted-foreground">{tEdit("estimate")}</span>
            </p>
            <Button type="button" variant="ghost" size="sm" onClick={editor.cancel} disabled={editor.isSaving}>
                {tEdit("cancel")}
            </Button>
        </div>
    ) : undefined;

    return (
        <RecordCard
            id="order-items"
            title={t("title")}
            description={plan.paidEditHint && !order.isLocked ? t("paidHint") : undefined}
            action={action}
            footer={footer}
        >
            {editor.editing ? (
                <ItemsEditView order={order} editor={editor} />
            ) : (
                <>
                    {order.lineItems.length === 0 ? (
                        <p className="text-muted-foreground text-ui">{t("empty")}</p>
                    ) : (
                        <ul className="-my-3 flex flex-col divide-y divide-border-subtle" data-testid="order-items">
                            {order.lineItems.map((line) => (
                                <ItemRow key={line.id} line={line} locale={locale} refunded={refunded.get(line.id) ?? 0} />
                            ))}
                        </ul>
                    )}
                    <Receipt order={order} locale={locale} />
                </>
            )}
        </RecordCard>
    );
}

/** «+۱۲۰٬۰۰۰ تومان» / «−۸۰٬۰۰۰ تومان» / «۰ تومان» for the edit mode's change in total. */
function signedMoney(delta: number, locale: Locale): string {
    if (delta === 0) return formatMoney(0, locale);
    return delta > 0 ? `+${formatMoney(delta, locale)}` : formatMoney(delta, locale);
}

function lineName(line: AdminOrderLineItem, locale: Locale): string {
    return line.name[locale] || line.name.fa || `#${line.productId}`;
}

/** The muted second line: version values and the SKU («مشکی / ۱۲۸GB · SKU»). */
function lineFacts(variantLabel: string | null, sku: string | null): ReactNode {
    const hasSku = sku !== null && sku.length > 0;
    if (variantLabel === null && !hasSku) return null;
    return (
        <span className="text-meta text-muted-foreground">
            {variantLabel}
            {variantLabel !== null && hasSku ? " · " : null}
            {hasSku ? <bdi dir="ltr">{sku}</bdi> : null}
        </span>
    );
}

function ItemRow({ line, locale, refunded }: { line: AdminOrderLineItem; locale: Locale; refunded: number }) {
    const t = useTranslations("Orders.record.items");
    return (
        <li className="flex items-start gap-3 py-3" data-testid="order-item">
            <DataGridCellImage src={line.imageUrl} size={10} />
            <div className="flex min-w-0 flex-1 flex-col gap-0.5 sm:flex-row sm:items-start sm:gap-4">
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    {line.productId > 0 ? (
                        <Link
                            href={routes.products.detail.generate({ id: line.productId }) as never}
                            className="line-clamp-2 font-medium text-foreground text-ui hover:text-link hover:underline"
                        >
                            {lineName(line, locale)}
                        </Link>
                    ) : (
                        <span className="line-clamp-2 font-medium text-foreground text-ui">{lineName(line, locale)}</span>
                    )}
                    {lineFacts(line.variantLabel, line.sku)}
                    {refunded > 0 && (
                        <span className="text-meta text-muted-foreground">
                            {t("refundedQty", { count: formatNumber(refunded, locale) })}
                        </span>
                    )}
                </div>
                <span className="shrink-0 text-muted-foreground text-ui tabular-nums sm:pt-px">
                    {formatNumber(line.quantity, locale)} × {formatMoney(line.unitPrice, locale, { withSymbol: false })}
                </span>
            </div>
            <span className="shrink-0 font-medium text-foreground text-ui tabular-nums">{formatMoney(line.total, locale)}</span>
        </li>
    );
}

function ReceiptRow({
    label,
    value,
    strong = false,
    muted = false,
    testId,
}: {
    label: ReactNode;
    value: ReactNode;
    strong?: boolean;
    muted?: boolean;
    testId?: string;
}) {
    return (
        <div className="flex items-baseline justify-between gap-4" data-testid={testId}>
            <dt className={cn("min-w-0", strong ? "font-semibold text-body text-foreground" : "text-muted-foreground text-ui")}>
                {label}
            </dt>
            <dd
                className={cn(
                    "shrink-0 tabular-nums",
                    strong ? "font-semibold text-body text-foreground" : "text-ui",
                    muted ? "text-muted-foreground" : "text-foreground",
                )}
            >
                {value}
            </dd>
        </div>
    );
}

/**
 * The receipt under the items: subtotal, shipping (by method), discount (with its codes), each fee,
 * tax when there is any, the total; then what was paid, refunded and kept, or the one line saying
 * what is still due on an unpaid offline order.
 */
function Receipt({ order, locale }: { order: AdminOrder; locale: Locale }) {
    const t = useTranslations("Orders.record.totals");
    const shippingTitle = order.shippingLines
        .map((line) => line.methodTitle[locale] || line.methodTitle.fa)
        .filter(Boolean)
        .join("، ");
    const paid = isPaymentReceived(order.paymentStatus);
    const kind = paymentKind(order.paymentMethodCode);
    const awaiting = !paid && (order.status === "pending" || order.status === "on_hold");
    const dueLabel = kind === "cod" ? t("dueCod") : kind === "transfer" ? t("dueTransfer") : t("dueOnline");

    return (
        <dl
            className="flex flex-col gap-2 border-border-subtle border-t pt-3 sm:ms-auto sm:w-full sm:max-w-[24rem]"
            data-testid="order-receipt"
        >
            <ReceiptRow label={t("subtotal")} value={formatMoney(order.itemsTotal, locale)} />
            {(order.shippingLines.length > 0 || order.shippingTotal > 0) && (
                <ReceiptRow
                    label={shippingTitle.length > 0 ? shippingTitle : t("shipping")}
                    value={formatMoney(order.shippingTotal, locale)}
                />
            )}
            {order.discountTotal > 0 && (
                <ReceiptRow
                    label={
                        <span className="inline-flex flex-wrap items-center gap-1.5">
                            {t("discount")}
                            {order.couponCodes.map((code) => (
                                <span key={code} className="rounded-sm bg-secondary px-1.5 text-meta text-secondary-foreground">
                                    <bdi dir="ltr">{code}</bdi>
                                </span>
                            ))}
                        </span>
                    }
                    value={formatMoney(-order.discountTotal, locale)}
                />
            )}
            {order.feeLines.map((fee) => (
                <ReceiptRow key={fee.id} label={fee.name} value={formatMoney(fee.total, locale)} />
            ))}
            {order.taxTotal > 0 && <ReceiptRow label={t("tax")} value={formatMoney(order.taxTotal, locale)} />}
            <ReceiptRow label={t("total")} value={formatMoney(order.grandTotal, locale)} strong testId="receipt-total" />
            {paid && (
                <div className="mt-1 flex flex-col gap-2 border-border-subtle border-t pt-3">
                    <ReceiptRow
                        label={
                            order.paidAt === null
                                ? t("paid")
                                : t("paidOn", { date: formatDate(order.paidAt, locale, { day: "numeric", month: "long" }) })
                        }
                        value={formatMoney(order.grandTotal, locale)}
                    />
                    {order.refundedTotal > 0 && (
                        <>
                            <ReceiptRow label={t("refunded")} value={formatMoney(-order.refundedTotal, locale)} />
                            <ReceiptRow
                                label={t("net")}
                                value={formatMoney(order.grandTotal - order.refundedTotal, locale)}
                                strong
                            />
                        </>
                    )}
                </div>
            )}
            {awaiting && (
                <div className="mt-1 border-border-subtle border-t pt-3">
                    <ReceiptRow label={dueLabel} value={formatMoney(order.grandTotal, locale)} testId="receipt-due" />
                </div>
            )}
        </dl>
    );
}

/** The edit mode's body: editable rows, added products, fees, shipping and coupons. */
function ItemsEditView({ order, editor }: { order: AdminOrder; editor: ItemsEditor }) {
    const t = useTranslations("Orders.record.itemsEdit");
    const locale = useLocale() as Locale;
    const { draft, update } = editor;

    const setLine = (line: AdminOrderLineItem, patch: Partial<{ quantity: number; price: number }>) =>
        update((current) => {
            const base = current.lines[line.id] ?? { quantity: line.quantity, price: line.unitPrice };
            return { ...current, lines: { ...current.lines, [line.id]: { ...base, ...patch } } };
        });
    const toggleRemoved = (lineId: number) =>
        update((current) => ({
            ...current,
            removedLines: current.removedLines.includes(lineId)
                ? current.removedLines.filter((id) => id !== lineId)
                : [...current.removedLines, lineId],
        }));

    return (
        <div className="flex flex-col gap-4" data-testid="items-edit">
            <ul className="-my-3 flex flex-col divide-y divide-border-subtle">
                {order.lineItems.map((line) => {
                    const edit = draft.lines[line.id];
                    const removed = draft.removedLines.includes(line.id);
                    return (
                        <EditRow
                            key={line.id}
                            image={line.imageUrl}
                            name={lineName(line, locale)}
                            facts={lineFacts(line.variantLabel, line.sku)}
                            quantity={edit?.quantity ?? line.quantity}
                            price={edit?.price ?? line.unitPrice}
                            removed={removed}
                            onQuantity={(quantity) => setLine(line, { quantity })}
                            onPrice={(price) => setLine(line, { price })}
                            onRemove={() => toggleRemoved(line.id)}
                        />
                    );
                })}
                {draft.added.map((line) => (
                    <EditRow
                        key={line.key}
                        image={line.imageUrl}
                        name={line.name}
                        facts={lineFacts(line.variantLabel, line.sku)}
                        badge={<StatusBadge tone="info">{t("new")}</StatusBadge>}
                        quantity={line.quantity}
                        price={line.price}
                        removed={false}
                        onQuantity={(quantity) =>
                            update((current) => ({
                                ...current,
                                added: current.added.map((row) => (row.key === line.key ? { ...row, quantity } : row)),
                            }))
                        }
                        onPrice={(price) =>
                            update((current) => ({
                                ...current,
                                added: current.added.map((row) =>
                                    row.key === line.key ? { ...row, price, priceEdited: true } : row,
                                ),
                            }))
                        }
                        onRemove={() =>
                            update((current) => ({ ...current, added: current.added.filter((row) => row.key !== line.key) }))
                        }
                    />
                ))}
            </ul>
            <AddProduct
                added={addedCounts(order, draft)}
                onAdd={(line) => update((current) => ({ ...current, added: [...current.added, line] }))}
            />
            <div className="grid gap-4 border-border-subtle border-t pt-4 lg:grid-cols-2">
                <ShippingEditor order={order} draft={draft} update={update} />
                <CouponEditor order={order} draft={draft} update={update} />
            </div>
            <FeeEditor order={order} draft={draft} update={update} />
        </div>
    );
}

interface EditRowProps {
    image: string | null;
    name: string;
    facts: ReactNode;
    badge?: ReactNode;
    quantity: number;
    price: number;
    removed: boolean;
    onQuantity: (quantity: number) => void;
    onPrice: (price: number) => void;
    onRemove: () => void;
}

function EditRow({ image, name, facts, badge, quantity, price, removed, onQuantity, onPrice, onRemove }: EditRowProps) {
    const t = useTranslations("Orders.record.itemsEdit");
    const locale = useLocale() as Locale;
    const qtyId = useId();
    const priceId = useId();
    return (
        <li
            className={cn("flex flex-col gap-3 py-3 md:flex-row md:items-center", removed && "opacity-60")}
            data-testid="edit-row"
        >
            <div className="flex min-w-0 flex-1 items-center gap-3">
                <DataGridCellImage src={image} size={10} />
                <div className="flex min-w-0 flex-col gap-0.5">
                    <span
                        className={cn("flex items-center gap-2 font-medium text-foreground text-ui", removed && "line-through")}
                    >
                        <span className="line-clamp-2">{name}</span>
                        {badge}
                        {removed && <StatusBadge tone="danger">{t("removed")}</StatusBadge>}
                    </span>
                    {facts}
                </div>
            </div>
            {!removed && (
                <div className="flex items-center gap-2 ps-[52px] md:ps-0">
                    <label htmlFor={qtyId} className="sr-only">
                        {t("quantity")}
                    </label>
                    <NumberField
                        id={qtyId}
                        value={quantity}
                        min={1}
                        onValueChange={(next) => {
                            if (next !== null && next > 0) onQuantity(next);
                        }}
                        className="w-24 shrink-0"
                        incrementLabel={t("increase")}
                        decrementLabel={t("decrease")}
                    />
                    <label htmlFor={priceId} className="sr-only">
                        {t("price")}
                    </label>
                    <MoneyInput
                        id={priceId}
                        valueMinor={price}
                        onChangeMinor={(next) => {
                            if (next !== null && next >= 0) onPrice(next);
                        }}
                        className="w-40 min-w-0 shrink"
                    />
                    <span className="w-32 shrink-0 text-end font-medium text-ui tabular-nums">
                        {formatMoney(quantity * price, locale)}
                    </span>
                </div>
            )}
            <div className="flex justify-end md:shrink-0">
                {removed ? (
                    <Button type="button" variant="ghost" size="xs" onClick={onRemove}>
                        <RotateCcw aria-hidden="true" />
                        {t("undo")}
                    </Button>
                ) : (
                    <IconButton type="button" size="xs" tone="danger" aria-label={t("remove")} onClick={onRemove}>
                        <Trash2 aria-hidden="true" />
                    </IconButton>
                )}
            </div>
        </li>
    );
}

let addedSeq = 0;

/** How many lines of each product the order will hold (kept lines plus new ones), for the picker's rows. */
function addedCounts(order: AdminOrder, draft: ItemsDraft): Map<number, number> {
    const counts = new Map<number, number>();
    for (const line of order.lineItems) {
        if (!draft.removedLines.includes(line.id)) counts.set(line.productId, (counts.get(line.productId) ?? 0) + 1);
    }
    for (const line of draft.added) counts.set(line.productId, (counts.get(line.productId) ?? 0) + 1);
    return counts;
}

/**
 * «افزودن محصول»: search a product; a variable one opens its versions in the same panel. The line is
 * priced at what the product (or version) sells for today and created on save. The panel stays
 * open for the next product.
 */
function AddProduct({
    added,
    onAdd,
}: {
    added: ReadonlyMap<number, number>;
    onAdd: (line: ItemsDraft["added"][number]) => void;
}) {
    const t = useTranslations("Orders.record.itemsEdit");
    const unavailable = useOrderLineAvailability();
    const fieldId = useId();
    const add = ({ product, variation }: ProductPick) => {
        addedSeq += 1;
        onAdd({
            key: `new-${addedSeq}`,
            productId: product.id,
            variationId: variation?.id ?? null,
            name: product.name,
            variantLabel: variation?.label ?? null,
            sku: variation?.sku ?? product.sku,
            imageUrl: variation?.thumbnailUrl ?? product.thumbnailUrl,
            quantity: 1,
            price: variation?.price ?? product.price ?? 0,
            priceEdited: true,
        });
    };

    return (
        <div className="flex flex-col gap-2" data-detail-action="add-item">
            <label htmlFor={fieldId} className="font-medium text-foreground text-ui">
                {t("addProduct")}
            </label>
            <ProductPicker
                id={fieldId}
                mode="add"
                variations
                added={added}
                unavailable={unavailable}
                onAdd={add}
                placeholder={t("searchProduct")}
            />
        </div>
    );
}

interface DraftEditorProps {
    order: AdminOrder;
    draft: ItemsDraft;
    update: ItemsEditor["update"];
}

const NO_SHIPPING = "__none";

/** «روش ارسال»: a method from the shop's catalog (by name, never its code) and its cost. */
function ShippingEditor({ order, draft, update }: DraftEditorProps) {
    const t = useTranslations("Orders.record.itemsEdit");
    const locale = useLocale() as Locale;
    const { data: methods = [] } = useShippingMethods();
    const methodId = useId();
    const costId = useId();
    const saved = order.shippingLines[0];
    const current =
        draft.shipping === undefined
            ? saved === undefined
                ? null
                : {
                      methodCode: saved.methodCode ?? "",
                      title: saved.methodTitle[locale] || saved.methodTitle.fa,
                      total: Number(saved.total),
                  }
            : draft.shipping;

    return (
        <div className="flex flex-col gap-2">
            <label htmlFor={methodId} className="font-medium text-foreground text-ui">
                {t("shippingMethod")}
            </label>
            <Select
                value={current === null ? NO_SHIPPING : current.methodCode}
                onValueChange={(value) => {
                    if (value === NO_SHIPPING || typeof value !== "string") {
                        update((next) => ({ ...next, shipping: saved === undefined ? undefined : null }));
                        return;
                    }
                    const method = methods.find((row) => row.code === value);
                    update((next) => ({
                        ...next,
                        shipping: { methodCode: value, title: method?.title ?? value, total: current?.total ?? 0 },
                    }));
                }}
            >
                <SelectTrigger id={methodId}>
                    <SelectValue>
                        {(value) =>
                            value === NO_SHIPPING || typeof value !== "string"
                                ? t("noShipping")
                                : (methods.find((row) => row.code === value)?.title ?? current?.title ?? value)
                        }
                    </SelectValue>
                </SelectTrigger>
                <SelectContent>
                    <SelectItem value={NO_SHIPPING}>{t("noShipping")}</SelectItem>
                    {current !== null && !methods.some((row) => row.code === current.methodCode) && (
                        <SelectItem value={current.methodCode}>{current.title}</SelectItem>
                    )}
                    {methods.map((row) => (
                        <SelectItem key={row.id} value={row.code}>
                            {row.title}
                        </SelectItem>
                    ))}
                </SelectContent>
            </Select>
            {current !== null && (
                <>
                    <label htmlFor={costId} className="sr-only">
                        {t("shippingCost")}
                    </label>
                    <MoneyInput
                        id={costId}
                        valueMinor={current.total}
                        onChangeMinor={(next) =>
                            update((draftNow) => ({ ...draftNow, shipping: { ...current, total: Math.max(0, next ?? 0) } }))
                        }
                    />
                </>
            )}
        </div>
    );
}

/** «کد تخفیف»: the applied codes with ×, and a code to apply on save. */
function CouponEditor({ order, draft, update }: DraftEditorProps) {
    const t = useTranslations("Orders.record.itemsEdit");
    const reasons = useTranslations("Common.reasons");
    const inputId = useId();
    const [code, setCode] = useState("");
    const applied = order.couponLines.filter((line) => line.code !== "");
    const addCode = () => {
        const value = code.trim();
        if (value === "") return;
        update((current) => (current.coupons.includes(value) ? current : { ...current, coupons: [...current.coupons, value] }));
        setCode("");
    };
    const chip = (label: string, onRemove: () => void, struck = false, fresh = false) => (
        <span
            key={label}
            className={cn(
                "inline-flex h-6 items-center gap-1 rounded-sm bg-secondary ps-2 pe-0.5 text-meta text-secondary-foreground",
                struck && "line-through opacity-60",
            )}
        >
            <bdi dir="ltr">{label}</bdi>
            {fresh && <span className="text-changed">·</span>}
            <IconButton type="button" size="xs" aria-label={t("removeCoupon", { code: label })} onClick={onRemove}>
                {struck ? <RotateCcw aria-hidden="true" /> : <X aria-hidden="true" />}
            </IconButton>
        </span>
    );
    return (
        <div className="flex flex-col gap-2">
            <label htmlFor={inputId} className="font-medium text-foreground text-ui">
                {t("coupon")}
            </label>
            <div className="flex gap-2">
                <Input
                    id={inputId}
                    dir="ltr"
                    autoComplete="off"
                    value={code}
                    onChange={(event) => setCode(event.target.value)}
                    onKeyDown={(event) => {
                        if (event.key === "Enter") {
                            event.preventDefault();
                            addCode();
                        }
                    }}
                />
                <Button type="button" onClick={addCode} disabledReason={code.trim() === "" ? reasons("codeRequired") : undefined}>
                    {t("applyCoupon")}
                </Button>
            </div>
            {(applied.length > 0 || draft.coupons.length > 0) && (
                <div className="flex flex-wrap gap-1.5">
                    {applied.map((line) => {
                        const removed = draft.removedCoupons.includes(line.code);
                        return chip(
                            line.code,
                            () =>
                                update((current) => ({
                                    ...current,
                                    removedCoupons: removed
                                        ? current.removedCoupons.filter((value) => value !== line.code)
                                        : [...current.removedCoupons, line.code],
                                })),
                            removed,
                        );
                    })}
                    {draft.coupons.map((value) =>
                        chip(
                            value,
                            () =>
                                update((current) => ({
                                    ...current,
                                    coupons: current.coupons.filter((entry) => entry !== value),
                                })),
                            false,
                            true,
                        ),
                    )}
                </div>
            )}
        </div>
    );
}

/** Fees: the saved ones (removable) and new ones added with a title and an amount. */
function FeeEditor({ order, draft, update }: DraftEditorProps) {
    const t = useTranslations("Orders.record.itemsEdit");
    const reasons = useTranslations("Common.reasons");
    const locale = useLocale() as Locale;
    const titleId = useId();
    const amountId = useId();
    const [open, setOpen] = useState(false);
    const [title, setTitle] = useState("");
    const [amount, setAmount] = useState<number | null>(null);
    const addFee = () => {
        if (title.trim() === "" || amount === null || amount < 0) return;
        addedSeq += 1;
        const fee = { key: `fee-${addedSeq}`, title: title.trim(), amount };
        update((current) => ({ ...current, fees: [...current.fees, fee] }));
        setTitle("");
        setAmount(null);
        setOpen(false);
    };
    return (
        <div className="flex flex-col gap-2">
            {(order.feeLines.length > 0 || draft.fees.length > 0) && (
                <ul className="flex flex-col divide-y divide-border-subtle rounded-md bg-inset px-3">
                    {order.feeLines.map((fee) => {
                        const removed = draft.removedFees.includes(fee.id);
                        return (
                            <li
                                key={fee.id}
                                className={cn("flex items-center justify-between gap-3 py-2 text-ui", removed && "opacity-60")}
                            >
                                <span className={cn(removed && "line-through")}>{fee.name}</span>
                                <span className="flex items-center gap-2">
                                    <span className="tabular-nums">{formatMoney(fee.total, locale)}</span>
                                    <IconButton
                                        type="button"
                                        size="xs"
                                        tone={removed ? undefined : "danger"}
                                        aria-label={removed ? t("undo") : t("removeFee", { title: fee.name })}
                                        onClick={() =>
                                            update((current) => ({
                                                ...current,
                                                removedFees: removed
                                                    ? current.removedFees.filter((id) => id !== fee.id)
                                                    : [...current.removedFees, fee.id],
                                            }))
                                        }
                                    >
                                        {removed ? <RotateCcw aria-hidden="true" /> : <Trash2 aria-hidden="true" />}
                                    </IconButton>
                                </span>
                            </li>
                        );
                    })}
                    {draft.fees.map((fee) => (
                        <li key={fee.key} className="flex items-center justify-between gap-3 py-2 text-ui">
                            <span className="flex items-center gap-2">
                                {fee.title}
                                <StatusBadge tone="info">{t("new")}</StatusBadge>
                            </span>
                            <span className="flex items-center gap-2">
                                <span className="tabular-nums">{formatMoney(fee.amount, locale)}</span>
                                <IconButton
                                    type="button"
                                    size="xs"
                                    tone="danger"
                                    aria-label={t("removeFee", { title: fee.title })}
                                    onClick={() =>
                                        update((current) => ({
                                            ...current,
                                            fees: current.fees.filter((row) => row.key !== fee.key),
                                        }))
                                    }
                                >
                                    <Trash2 aria-hidden="true" />
                                </IconButton>
                            </span>
                        </li>
                    ))}
                </ul>
            )}
            {open ? (
                <div className="grid gap-2 rounded-md bg-inset p-3 md:grid-cols-[minmax(0,1fr)_12rem_auto] md:items-end">
                    <div className="flex flex-col gap-1.5">
                        <label htmlFor={titleId} className="font-medium text-foreground text-ui">
                            {t("feeTitle")}
                        </label>
                        <Input id={titleId} value={title} onChange={(event) => setTitle(event.target.value)} />
                    </div>
                    <div className="flex flex-col gap-1.5">
                        <label htmlFor={amountId} className="font-medium text-foreground text-ui">
                            {t("feeAmount")}
                        </label>
                        <MoneyInput id={amountId} valueMinor={amount} onChangeMinor={setAmount} nullable />
                    </div>
                    <div className="flex gap-2">
                        <Button
                            type="button"
                            onClick={addFee}
                            disabledReason={
                                title.trim() === ""
                                    ? t("feeTitleRequired")
                                    : amount === null
                                      ? reasons("amountRequired")
                                      : undefined
                            }
                        >
                            {t("addFee")}
                        </Button>
                        <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                            {t("cancel")}
                        </Button>
                    </div>
                </div>
            ) : (
                <Button type="button" variant="ghost" size="sm" className="self-start" onClick={() => setOpen(true)}>
                    <Plus aria-hidden="true" />
                    {t("addFee")}
                </Button>
            )}
        </div>
    );
}
