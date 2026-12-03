"use client";

import { cn } from "@raayti/shared";
import { Bookmark, CircleAlert, Trash2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

import { acceptCurrentPrice, type CartResult, removeCartLine, saveForLater, updateCartLine } from "#/actions/cart";
import { QuantityStepper } from "#/components/cart/quantity-stepper";
import { Price, useMoney } from "#/components/money";
import { ProductImage } from "#/components/product/product-image";
import { Button, Spinner } from "#/components/ui/button";
import { Notice } from "#/components/ui/misc";
import { useToast } from "#/components/ui/toast";
import { clampToLimit, type LineIssue, lineIssues, lineLimit, snapshotLabels } from "#/lib/cart";
import type { Cart, CartLine as CartLineData } from "#/lib/data";
import { formatNumber } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { routes } from "#/lib/routes";
import { useActionRunner } from "#/lib/use-action";

/** How long the stepper waits for the shopper to stop tapping before it sends one request. */
export const QUANTITY_DEBOUNCE_MS = 450;

function quantityIn(cart: Cart | null | undefined, lineId: number): number | null {
    return cart?.items.find((item) => item.id === lineId)?.quantity ?? null;
}

/**
 * One cart line. The quantity stepper is optimistic: taps update the number at once, a quiet period
 * collapses rapid taps into one request, and the API's answer is the truth — a refused quantity
 * snaps back to what the API holds, with the reason under the line (and a retry toast when the
 * failure was the network's, not the shop's). Live stock / price problems show as a notice on the
 * line with the action that fixes them.
 */
export function CartLine({
    line,
    priority = false,
    onCart,
    onPendingChange,
    onRemoved,
    onSaved,
}: {
    line: CartLineData;
    priority?: boolean;
    onCart: (cart: Cart) => void;
    onPendingChange: (lineId: number, pending: boolean) => void;
    onRemoved: (line: CartLineData) => void;
    onSaved: (line: CartLineData) => void;
}) {
    const t = useTranslations("cart");
    const tc = useTranslations("common");
    const locale = useLocale();
    const toast = useToast();
    const run = useActionRunner();
    const { format } = useMoney();
    const [desired, setDesired] = useState(line.quantity);
    const [syncing, setSyncing] = useState(false);
    const [busy, setBusy] = useState<"remove" | "price" | "save" | null>(null);
    const [error, setError] = useState<string | null>(null);
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const seq = useRef(0);
    const dirty = desired !== line.quantity;
    const pending = dirty || syncing || busy !== null;

    useEffect(() => {
        onPendingChange(line.id, pending);
    }, [line.id, pending, onPendingChange]);

    useEffect(() => {
        if (!timer.current && !syncing) setDesired(line.quantity);
    }, [line.quantity, syncing]);

    useEffect(
        () => () => {
            if (timer.current) clearTimeout(timer.current);
        },
        [],
    );

    /** Apply a failed mutation: adopt the API's cart if it sent one, roll the stepper back, explain. */
    const onFailure = (result: Extract<CartResult, { ok: false }>, retry: () => void) => {
        if (result.cart) onCart(result.cart);
        setDesired(quantityIn(result.cart, line.id) ?? line.quantity);
        setError(result.error);
        if (result.retryable) {
            toast({ tone: "error", title: t("syncFailed"), body: result.error, action: { label: tc("retry"), onClick: retry } });
        }
    };

    const commit = async (next: number) => {
        timer.current = null;
        if (next === line.quantity) {
            setDesired(next);
            return;
        }
        const id = ++seq.current;
        setSyncing(true);
        const result = await run(() => updateCartLine(line.id, next));
        if (id !== seq.current) return;
        setSyncing(false);
        if (result.ok) {
            setError(null);
            onCart(result.data);
            setDesired(quantityIn(result.data, line.id) ?? next);
        } else {
            onFailure(result, () => void commit(next));
        }
    };

    const change = (requested: number, immediate = false) => {
        const next = clampToLimit(requested, line);
        setDesired(next);
        setError(null);
        if (timer.current) clearTimeout(timer.current);
        if (immediate) void commit(next);
        else timer.current = setTimeout(() => void commit(next), QUANTITY_DEBOUNCE_MS);
    };

    const remove = async () => {
        if (timer.current) clearTimeout(timer.current);
        timer.current = null;
        seq.current += 1;
        setBusy("remove");
        setError(null);
        const result = await run(() => removeCartLine(line.id));
        setBusy(null);
        if (result.ok) {
            onRemoved(line);
            onCart(result.data);
        } else onFailure(result, () => void remove());
    };

    /** "بعدا می‌خرم": park the line in "خرید بعدی" (variant, quantity and price kept). */
    const saveLater = async () => {
        if (timer.current) clearTimeout(timer.current);
        timer.current = null;
        seq.current += 1;
        setBusy("save");
        setError(null);
        const result = await run(() => saveForLater(line.id));
        setBusy(null);
        if (result.ok) {
            onSaved(line);
            onCart(result.data);
        } else onFailure(result, () => void saveLater());
    };

    const acceptPrice = async () => {
        setBusy("price");
        setError(null);
        const result = await run(() =>
            acceptCurrentPrice({
                lineId: line.id,
                productId: line.product_id,
                variationId: line.variation_id ?? null,
                quantity: line.quantity,
            }),
        );
        setBusy(null);
        if (result.ok) {
            onCart(result.data);
            toast({ tone: "success", title: t("priceAccepted") });
        } else onFailure(result, () => void acceptPrice());
    };

    const issues = lineIssues(line);
    const blocked = issues.some((issue) => issue.kind === "outOfStock" || issue.kind === "unavailable");
    const limit = lineLimit(line);
    const capped = line.max_quantity !== null && line.max_quantity !== undefined;
    const labels = snapshotLabels(line.attributes_snapshot);
    const href = routes.product.generate({ slug: line.product_id });

    const issueNotice = (issue: LineIssue) => {
        switch (issue.kind) {
            case "outOfStock":
            case "unavailable":
                return (
                    <Notice
                        key={issue.kind}
                        tone="danger"
                        live={false}
                        title={issue.kind === "outOfStock" ? t("issueOutOfStock") : t("issueUnavailable")}
                        action={
                            <Button size="sm" variant="outline" onClick={() => void remove()} loading={busy === "remove"}>
                                {t("removeFromCart")}
                            </Button>
                        }
                    >
                        {t("issueBlockedBody")}
                    </Notice>
                );
            case "overStock":
                return (
                    <Notice
                        key={issue.kind}
                        tone="warning"
                        live={false}
                        title={t("issueOverStock", {
                            available: issue.available,
                            formatted: formatNumber(issue.available, locale),
                        })}
                        action={
                            <Button size="sm" variant="outline" onClick={() => change(issue.available, true)} loading={syncing}>
                                {t("updateTo", { count: issue.available, formatted: formatNumber(issue.available, locale) })}
                            </Button>
                        }
                    >
                        {t("issueOverStockBody")}
                    </Notice>
                );
            case "dealLimit":
                return (
                    <Notice
                        key={issue.kind}
                        tone="warning"
                        live={false}
                        title={t(issue.reason === "remaining" ? "issueDealRemaining" : "issueDealLimit", {
                            formatted: formatNumber(issue.limit, locale),
                        })}
                        action={
                            <Button size="sm" variant="outline" onClick={() => change(issue.limit, true)} loading={syncing}>
                                {t("updateTo", { count: issue.limit, formatted: formatNumber(issue.limit, locale) })}
                            </Button>
                        }
                    >
                        {t("issueDealLimitBody")}
                    </Notice>
                );
            case "priceChanged":
                return (
                    <Notice
                        key={issue.kind}
                        tone="warning"
                        live={false}
                        title={issue.to > issue.from ? t("issuePriceUp") : t("issuePriceDown")}
                        action={
                            <>
                                <Button size="sm" variant="outline" onClick={() => void acceptPrice()} loading={busy === "price"}>
                                    {t("acceptPrice")}
                                </Button>
                                <Button size="sm" variant="ghost" onClick={() => void remove()} disabled={busy !== null}>
                                    {t("removeFromCart")}
                                </Button>
                            </>
                        }
                    >
                        {t("issuePriceBody", { from: format(issue.from), to: format(issue.to) })}
                    </Notice>
                );
        }
    };

    return (
        <li aria-busy={pending || undefined} className="py-5 first:pt-4 last:pb-4 sm:first:pt-5 sm:last:pb-5">
            <div className={cn("flex gap-3.5 sm:gap-5", busy === "remove" && "opacity-50 transition-opacity")}>
                <Link
                    href={href}
                    className={cn(
                        "relative size-22 shrink-0 overflow-hidden rounded-lg bg-muted sm:size-28",
                        blocked && "opacity-50 grayscale",
                    )}
                >
                    <ProductImage src={line.image} alt={line.name ?? ""} sizes="112px" priority={priority} />
                </Link>
                <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                    <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 space-y-1">
                            <Link
                                href={href}
                                className="line-clamp-2 text-sm leading-6 font-semibold text-foreground hover:text-accent-ink sm:text-[0.95rem]"
                            >
                                {line.name}
                            </Link>
                            {labels.length > 0 ? <p className="text-xs text-muted-foreground">{labels.join(" · ")}</p> : null}
                        </div>
                        <button
                            type="button"
                            onClick={() => void remove()}
                            disabled={busy !== null}
                            aria-label={t("removeItem", { name: line.name ?? "" })}
                            className="-me-1.5 -mt-1 grid size-9 shrink-0 place-items-center rounded-md text-muted-foreground transition hover:bg-danger-soft hover:text-danger-ink disabled:opacity-40"
                        >
                            {busy === "remove" ? <Spinner /> : <Trash2 aria-hidden="true" className="size-4.5" />}
                        </button>
                    </div>
                    <div className="mt-auto flex flex-wrap items-end justify-between gap-x-3 gap-y-2 pt-1">
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
                            {blocked ? null : (
                                <QuantityStepper
                                    value={desired}
                                    max={limit}
                                    onChange={(next) => change(next)}
                                    disabled={busy !== null}
                                    size="sm"
                                    label={t("quantityFor", { name: line.name ?? "" })}
                                />
                            )}
                            {syncing || dirty ? (
                                <output className="flex items-center gap-1.5 text-xs text-muted-foreground">
                                    <Spinner className="size-3.5" />
                                    <span className="sr-only sm:not-sr-only">{t("updating")}</span>
                                </output>
                            ) : !blocked && capped && desired >= limit && limit > 0 ? (
                                <span className="text-xs font-medium text-warning-ink">
                                    {t("limitReached", { count: limit, formatted: formatNumber(limit, locale) })}
                                </span>
                            ) : null}
                        </div>
                        <button
                            type="button"
                            onClick={() => void saveLater()}
                            disabled={busy !== null}
                            data-testid="save-for-later"
                            className="inline-flex items-center gap-1.5 rounded-md px-1.5 py-1 text-xs font-semibold text-accent-ink transition hover:bg-accent-soft disabled:opacity-40"
                        >
                            {busy === "save" ? (
                                <Spinner className="size-3.5" />
                            ) : (
                                <Bookmark aria-hidden="true" className="size-3.5" />
                            )}
                            {t("saveForLater")}
                        </button>
                        <p className="text-end leading-tight">
                            <span className="block text-2xs text-muted-foreground">{t("unitPrice")}</span>
                            <Price value={line.price} split className="text-base font-extrabold text-foreground" />
                        </p>
                    </div>
                </div>
            </div>
            {error ? (
                <p role="alert" className="mt-3 flex items-start gap-1.5 text-sm text-danger-ink">
                    <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                    {error}
                </p>
            ) : null}
            {issues.length > 0 ? <div className="mt-3 space-y-2">{issues.map(issueNotice)}</div> : null}
        </li>
    );
}
