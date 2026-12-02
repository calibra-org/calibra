"use client";

import type { Locale } from "@raayti/shared/i18n";
import { Plus, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { ProductPicker } from "#/components/business/product-picker";
import { Button, IconButton } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import { MoneyInput } from "#/components/ui/money-input";
import { NumberField } from "#/components/ui/number-field";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "#/components/ui/table";
import { toast } from "#/components/ui/toast";
import { formatMoney } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import {
    useAddOrderFee,
    useAddOrderLineItem,
    useAddOrderShippingLine,
    useApplyOrderCoupon,
    useDeleteOrderLineItem,
    useRecalculateOrderTotals,
    useUpdateOrderLineItem,
} from "#/lib/queries/orders";
import type { AdminOrder, AdminOrderLineItem } from "#/lib/types";
import { cn } from "#/lib/utils";
import { UserText } from "#/views/orders/shared/address-parts";

interface ItemsCardProps {
    order: AdminOrder;
    locale: Locale;
}

/**
 * Editable line item table — quantity stepper, price input, remove with undo. The table also
 * hosts the add-item / add-fee / add-shipping / apply-coupon toolbar. Dirty rows track local
 * changes; the sticky footer surfaces"Save all"+"Cancel all"so admins can batch flush.
 *
 * Locked orders fall through to a read-only render with an explanatory tooltip — the user has to
 *"Edit anyway"from the LockedBanner before edits become possible.
 */
export function ItemsCard({ order, locale }: ItemsCardProps) {
    const t = useTranslations("Orders.detail");
    const tItems = useTranslations("Orders.detail.itemsEditor");
    const updateLine = useUpdateOrderLineItem();
    const deleteLine = useDeleteOrderLineItem();
    const addLineItem = useAddOrderLineItem();
    const addFee = useAddOrderFee();
    const addShipping = useAddOrderShippingLine();
    const applyCoupon = useApplyOrderCoupon();
    const recalc = useRecalculateOrderTotals();

    const readOnly = order.isLocked;

    const [dirty, setDirty] = useState<Record<number, { quantity: number; priceMinor: number }>>({});
    /**
     * Reset dirty state when the upstream order shape changes (a mutation just landed). The dep
     * is a join of the row-identifying tuple so the effect only re-fires on real shape change.
     */
    const lineFingerprint = order.lineItems.map((l) => `${l.id}:${l.quantity}:${l.unitPrice}`).join(",");
    // oxlint-disable-next-line react/exhaustive-deps -- setDirty is stable; the fingerprint string is the only signal we care about
    useEffect(() => {
        setDirty({});
    }, [lineFingerprint]);

    const onPatchRow = (id: number, patch: Partial<{ quantity: number; priceMinor: number }>) => {
        setDirty((current) => {
            const source = current[id] ?? {
                quantity: order.lineItems.find((l) => l.id === id)?.quantity ?? 1,
                priceMinor: order.lineItems.find((l) => l.id === id)?.unitPrice ?? 0,
            };
            return { ...current, [id]: { ...source, ...patch } };
        });
    };

    const onCancelAll = () => setDirty({});

    const onSaveAll = async () => {
        const entries = Object.entries(dirty);
        if (entries.length === 0) return;
        let failed = 0;
        for (const [rawId, change] of entries) {
            try {
                await updateLine.mutateAsync({
                    id: order.id,
                    line_id: Number(rawId),
                    quantity: change.quantity,
                    price_override_minor: change.priceMinor,
                });
            } catch {
                failed += 1;
            }
        }
        if (failed === 0) toast.add({ title: tItems("savedAll"), timeout: 2500, data: { tone: "success" } });
        else toast.add({ title: tItems("saveAllPartial", { failed }), timeout: 4000, data: { tone: "error" } });
        setDirty({});
    };

    const onRemove = async (line: AdminOrderLineItem) => {
        try {
            await deleteLine.mutateAsync({ id: order.id, line_id: line.id });
            toast.add({ title: tItems("removed"), timeout: 2500, data: { tone: "success" } });
        } catch {
            toast.add({ title: tItems("removeFailed"), timeout: 3500, data: { tone: "error" } });
        }
    };

    const dirtyCount = Object.keys(dirty).length;

    return (
        <div className="@container flex flex-col gap-4">
            <ItemsAddBar
                readOnly={readOnly}
                onAddProduct={(productId, quantity, price) =>
                    addLineItem.mutateAsync({
                        id: order.id,
                        product_id: productId,
                        quantity,
                        price_override_minor: price ?? null,
                    })
                }
                onRecalculate={() => recalc.mutateAsync({ id: order.id })}
            />

            {order.lineItems.length === 0 ? (
                <p className="text-muted-foreground text-ui">{tItems("empty")}</p>
            ) : (
                <>
                    {/** Below a 42rem card the five columns can't fit, so each line stacks as a card instead of a sideways-scrolling table. */}
                    <ul className="flex flex-col divide-y divide-border-subtle @2xl:hidden">
                        {order.lineItems.map((line) => (
                            <LineCard
                                key={line.id}
                                line={line}
                                locale={locale}
                                readOnly={readOnly}
                                dirty={dirty[line.id]}
                                onPatch={(patch) => onPatchRow(line.id, patch)}
                                onRemove={() => onRemove(line)}
                            />
                        ))}
                    </ul>
                    <Table className="hidden @2xl:table">
                        <TableHeader>
                            <TableRow>
                                <TableHead className="px-2">{t("items")}</TableHead>
                                <TableHead className="text-end">{tItems("quantity")}</TableHead>
                                <TableHead className="text-end">{tItems("price")}</TableHead>
                                <TableHead className="px-2 text-end">{tItems("total")}</TableHead>
                                <TableHead className="w-12 px-2" />
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {order.lineItems.map((line) => (
                                <LineRow
                                    key={line.id}
                                    line={line}
                                    locale={locale}
                                    readOnly={readOnly}
                                    dirty={dirty[line.id]}
                                    onPatch={(patch) => onPatchRow(line.id, patch)}
                                    onRemove={() => onRemove(line)}
                                />
                            ))}
                        </TableBody>
                    </Table>
                </>
            )}

            {!readOnly && (
                <ItemsAdjustments
                    onAddFee={(title, amount) => addFee.mutateAsync({ id: order.id, title, amount_minor: amount })}
                    onAddShipping={(method, title, total) =>
                        addShipping.mutateAsync({ id: order.id, method_code: method, title, total_minor: total })
                    }
                    onApplyCoupon={(code) => applyCoupon.mutateAsync({ id: order.id, code })}
                />
            )}

            {dirtyCount > 0 && (
                <div className="sticky bottom-2 z-10 mt-2 flex items-center justify-between rounded-md border border-border bg-popover px-3 py-2 text-ui shadow-popover">
                    <span className="text-foreground">{tItems("dirtyBar", { count: dirtyCount })}</span>
                    <div className="flex items-center gap-2">
                        <Button size="sm" variant="ghost" onClick={onCancelAll}>
                            {tItems("cancelAll")}
                        </Button>
                        <Button size="sm" onClick={onSaveAll} disabled={updateLine.isPending} data-detail-action="save-all">
                            {tItems("saveAll")}
                        </Button>
                    </div>
                </div>
            )}
        </div>
    );
}

interface LineRowProps {
    line: AdminOrderLineItem;
    locale: Locale;
    readOnly: boolean;
    dirty: { quantity: number; priceMinor: number } | undefined;
    onPatch: (patch: Partial<{ quantity: number; priceMinor: number }>) => void;
    onRemove: () => void;
}

function LineRow({ line, locale, readOnly, dirty, onPatch, onRemove }: LineRowProps) {
    const tItems = useTranslations("Orders.detail.itemsEditor");
    const quantity = dirty?.quantity ?? line.quantity;
    const priceMinor = dirty?.priceMinor ?? line.unitPrice;
    const lineTotal = quantity * priceMinor;
    const isDirty = dirty !== undefined;
    return (
        <TableRow className={isDirty ? "bg-warning-subtle" : undefined}>
            <TableCell className="min-w-48 whitespace-normal px-2 py-2">
                <div className="flex items-center gap-3">
                    {line.imageUrl !== null ? (
                        // oxlint-disable-next-line nextjs/no-img-element -- mock CDN
                        <img src={line.imageUrl} alt="" className="size-8 shrink-0 rounded-md object-cover" />
                    ) : (
                        <div className="size-8 shrink-0 rounded-md bg-muted" aria-hidden="true" />
                    )}
                    <div className="flex min-w-0 flex-col">
                        <Link href={`/products/${line.productId}` as never} className="font-medium hover:underline">
                            <UserText value={line.name[locale]} />
                        </Link>
                        <span className="font-mono text-muted-foreground text-meta">{line.sku || "—"}</span>
                    </div>
                </div>
            </TableCell>
            <TableCell className="text-end">
                <NumberField
                    value={quantity}
                    min={1}
                    disabled={readOnly}
                    onValueChange={(next) => {
                        if (next !== null && next > 0) onPatch({ quantity: next });
                    }}
                    className="ms-auto w-24"
                    incrementLabel={tItems("increaseQuantity")}
                    decrementLabel={tItems("decreaseQuantity")}
                />
            </TableCell>
            <TableCell className="text-end">
                <MoneyInput
                    valueMinor={priceMinor}
                    disabled={readOnly}
                    onChangeMinor={(next) => {
                        if (next !== null && next >= 0) onPatch({ priceMinor: next });
                    }}
                    className="ms-auto w-44"
                    aria-invalid={false}
                />
            </TableCell>
            <TableCell className="whitespace-nowrap px-2 text-end font-medium tabular-nums">
                {formatMoney(lineTotal, locale)}
            </TableCell>
            <TableCell className="px-2 text-end">
                <IconButton
                    type="button"
                    size="xs"
                    tone="danger"
                    disabled={readOnly}
                    onClick={onRemove}
                    aria-label={tItems("removeLine")}
                >
                    <Trash2 aria-hidden="true" />
                </IconButton>
            </TableCell>
        </TableRow>
    );
}

/** Stacked line item for narrow cards: name + SKU, then quantity + unit price, then line total + delete. */
function LineCard({ line, locale, readOnly, dirty, onPatch, onRemove }: LineRowProps) {
    const tItems = useTranslations("Orders.detail.itemsEditor");
    const quantity = dirty?.quantity ?? line.quantity;
    const priceMinor = dirty?.priceMinor ?? line.unitPrice;
    return (
        <li className={`flex flex-col gap-3 py-3 ${dirty !== undefined ? "bg-warning-subtle" : ""}`}>
            <div className="flex items-center gap-3">
                {line.imageUrl !== null ? (
                    // oxlint-disable-next-line nextjs/no-img-element -- mock CDN
                    <img src={line.imageUrl} alt="" className="size-10 shrink-0 rounded-md object-cover" />
                ) : (
                    <div className="size-10 shrink-0 rounded-md bg-muted" aria-hidden="true" />
                )}
                <div className="flex min-w-0 flex-col">
                    <Link href={`/products/${line.productId}` as never} className="font-medium text-ui hover:underline">
                        <UserText value={line.name[locale]} />
                    </Link>
                    <span className="font-mono text-muted-foreground text-meta">{line.sku || "—"}</span>
                </div>
            </div>
            <div className="flex items-center gap-2">
                <NumberField
                    value={quantity}
                    min={1}
                    disabled={readOnly}
                    onValueChange={(next) => {
                        if (next !== null && next > 0) onPatch({ quantity: next });
                    }}
                    className="w-24 shrink-0"
                    aria-label={tItems("quantity")}
                    incrementLabel={tItems("increaseQuantity")}
                    decrementLabel={tItems("decreaseQuantity")}
                />
                <MoneyInput
                    valueMinor={priceMinor}
                    disabled={readOnly}
                    onChangeMinor={(next) => {
                        if (next !== null && next >= 0) onPatch({ priceMinor: next });
                    }}
                    className="min-w-0 flex-1"
                    aria-label={tItems("price")}
                    aria-invalid={false}
                />
            </div>
            <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-ui tabular-nums">{formatMoney(quantity * priceMinor, locale)}</span>
                <IconButton
                    type="button"
                    size="xs"
                    tone="danger"
                    disabled={readOnly}
                    onClick={onRemove}
                    aria-label={tItems("removeLine")}
                >
                    <Trash2 aria-hidden="true" />
                </IconButton>
            </div>
        </li>
    );
}

interface ItemsAddBarProps {
    readOnly: boolean;
    onAddProduct: (productId: number, quantity: number, priceMinor: number | null) => Promise<unknown>;
    onRecalculate: () => Promise<unknown>;
}

/** Above the items: add a product, and recalculate. A locked order shows its notice instead. */
function ItemsAddBar({ readOnly, onAddProduct, onRecalculate }: ItemsAddBarProps) {
    const tItems = useTranslations("Orders.detail.itemsEditor");

    const addProduct = async (id: number) => {
        if (!Number.isFinite(id) || id <= 0) return;
        try {
            await onAddProduct(id, 1, null);
            toast.add({ title: tItems("productAdded"), timeout: 2000, data: { tone: "success" } });
        } catch {
            toast.add({ title: tItems("productAddFailed"), timeout: 3500, data: { tone: "error" } });
        }
    };

    if (readOnly) {
        return <p className="text-muted-foreground text-meta">{tItems("lockedNotice")}</p>;
    }

    return (
        <div className="grid grid-cols-1 gap-2 @xl:grid-cols-[1fr_auto]" data-detail-action="add-item">
            <ProductPicker
                selectedIds={[]}
                onSelectionChange={() => undefined}
                onAdd={(option) => void addProduct(Number(option.id))}
                placeholder={tItems("addProduct")}
                hideChips
            />
            <Button
                variant="outline"
                onClick={() =>
                    onRecalculate().then(() =>
                        toast.add({ title: tItems("recalculated"), timeout: 2000, data: { tone: "success" } }),
                    )
                }
            >
                {tItems("recalculate")}
            </Button>
        </div>
    );
}

type Adjustment = "fee" | "shipping" | "coupon";

interface ItemsAdjustmentsProps {
    onAddFee: (title: string, amountMinor: number) => Promise<unknown>;
    onAddShipping: (method: string, title: string, totalMinor: number) => Promise<unknown>;
    onApplyCoupon: (code: string) => Promise<unknown>;
}

/**
 * Below the items (spec §8.A): fees, shipping and coupons are adjustments to the order, so they sit
 * under the lines as quiet ghost "+ Add …" actions; each opens its small inline form on demand
 * instead of three always-open rows outweighing the items themselves.
 */
function ItemsAdjustments({ onAddFee, onAddShipping, onApplyCoupon }: ItemsAdjustmentsProps) {
    const tItems = useTranslations("Orders.detail.itemsEditor");
    const [open, setOpen] = useState<Adjustment | null>(null);
    const [feeTitle, setFeeTitle] = useState("");
    const [feeAmount, setFeeAmount] = useState<number | null>(null);
    const [shipMethod, setShipMethod] = useState("");
    const [shipTitle, setShipTitle] = useState("");
    const [shipTotal, setShipTotal] = useState<number | null>(null);
    const [coupon, setCoupon] = useState("");

    const addFeeRow = async () => {
        const amount = feeAmount;
        if (feeTitle.trim().length === 0 || amount === null || amount < 0) return;
        try {
            await onAddFee(feeTitle.trim(), amount);
            setFeeTitle("");
            setFeeAmount(null);
            toast.add({ title: tItems("feeAdded"), timeout: 2000, data: { tone: "success" } });
        } catch {
            toast.add({ title: tItems("feeAddFailed"), timeout: 3500, data: { tone: "error" } });
        }
    };

    const addShippingRow = async () => {
        const total = shipTotal;
        if (shipMethod.trim().length === 0 || shipTitle.trim().length === 0 || total === null || total < 0) return;
        try {
            await onAddShipping(shipMethod.trim(), shipTitle.trim(), total);
            setShipMethod("");
            setShipTitle("");
            setShipTotal(null);
            toast.add({ title: tItems("shippingAdded"), timeout: 2000, data: { tone: "success" } });
        } catch {
            toast.add({ title: tItems("shippingAddFailed"), timeout: 3500, data: { tone: "error" } });
        }
    };

    const apply = async () => {
        const code = coupon.trim();
        if (code.length === 0) return;
        try {
            await onApplyCoupon(code);
            setCoupon("");
            toast.add({ title: tItems("couponApplied"), timeout: 2000, data: { tone: "success" } });
        } catch {
            toast.add({ title: tItems("couponFailed"), timeout: 3500, data: { tone: "error" } });
        }
    };

    const toggle = (next: Adjustment) => setOpen((current) => (current === next ? null : next));
    const trigger = (key: Adjustment, label: string) => (
        <Button
            type="button"
            variant="ghost"
            size="xs"
            aria-expanded={open === key}
            className={cn("text-muted-foreground", open === key && "bg-accent text-foreground")}
            onClick={() => toggle(key)}
        >
            <Plus aria-hidden="true" />
            {label}
        </Button>
    );

    return (
        <div className="flex flex-col gap-2 border-border border-t pt-3">
            <div className="flex flex-wrap items-center gap-1">
                {trigger("fee", tItems("addFee"))}
                {trigger("shipping", tItems("addShipping"))}
                {trigger("coupon", tItems("applyCoupon"))}
            </div>
            {open === "fee" && (
                <div className="grid grid-cols-1 gap-2 rounded-md bg-inset p-3 @xl:grid-cols-[1fr_180px_auto]">
                    <Input
                        value={feeTitle}
                        onChange={(event) => setFeeTitle(event.target.value)}
                        placeholder={tItems("feeTitle")}
                    />
                    <MoneyInput valueMinor={feeAmount} onChangeMinor={setFeeAmount} nullable placeholder={tItems("feeAmount")} />
                    <Button onClick={addFeeRow} disabled={feeTitle.trim().length === 0 || feeAmount === null}>
                        {tItems("addFee")}
                    </Button>
                </div>
            )}
            {open === "shipping" && (
                <div className="grid grid-cols-1 gap-2 rounded-md bg-inset p-3 @xl:grid-cols-[120px_1fr_180px_auto]">
                    <Input
                        value={shipMethod}
                        onChange={(event) => setShipMethod(event.target.value)}
                        placeholder={tItems("shipMethod")}
                    />
                    <Input
                        value={shipTitle}
                        onChange={(event) => setShipTitle(event.target.value)}
                        placeholder={tItems("shipTitle")}
                    />
                    <MoneyInput valueMinor={shipTotal} onChangeMinor={setShipTotal} nullable placeholder={tItems("shipTotal")} />
                    <Button onClick={addShippingRow}>{tItems("addShipping")}</Button>
                </div>
            )}
            {open === "coupon" && (
                <div className="grid grid-cols-1 gap-2 rounded-md bg-inset p-3 @xl:grid-cols-[1fr_auto]">
                    <Input
                        value={coupon}
                        onChange={(event) => setCoupon(event.target.value)}
                        placeholder={tItems("couponCode")}
                    />
                    <Button onClick={apply} disabled={coupon.trim().length === 0}>
                        {tItems("applyCoupon")}
                    </Button>
                </div>
            )}
        </div>
    );
}
