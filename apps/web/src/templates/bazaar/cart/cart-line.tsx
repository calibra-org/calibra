"use client";

import { Bookmark, CircleAlert, PackageCheck } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

import { useMoney } from "#/components/money";
import { type LineIssue, lineIssues, lineLimit, snapshotLabels } from "#/lib/cart";
import { useCartActions, useLineQuantity } from "#/lib/client/use-cart";
import type { CartLine as CartLineData } from "#/lib/data";
import { formatNumber } from "#/lib/format";
import { routes } from "#/lib/routes";
import { cn } from "#/templates/bazaar/lib/cn";
import { ShopLink } from "#/templates/bazaar/ui/link";

import { ProductImage } from "../product/product-image";
import { Amount } from "../ui/amount";
import { Button } from "../ui/button";
import { Notice } from "../ui/notice";
import { QuantityStepper } from "../ui/quantity-stepper";
import { Spinner } from "../ui/spinner";
import { FOCUS_RING } from "../ui/styles";
import { useToast } from "../ui/toast";

import { focusAfterRemoval } from "./focus-after-removal";

/** Below this many units left, the line warns "only N left" (the cap itself comes from the API). */
const LOW_STOCK_HINT = 5;

/**
 * One cart line, marketplace style: image with the stepper under it on the start side, the title,
 * variant labels and stock/delivery meta, then the line total at the end. Quantity is optimistic
 * and settles into one request (`useLineQuantity`, the shared cart cache); a refusal snaps back to
 * the API's quantity with the reason under the line. Live problems (sold out, gone, fewer left,
 * repriced) show as a notice with the action that fixes them. Removing offers an undo.
 */
export function CartLine({
    line,
    priority = false,
    onPendingChange,
    onSaved,
}: {
    line: CartLineData;
    priority?: boolean;
    onPendingChange: (lineId: number, pending: boolean) => void;
    onSaved: (line: CartLineData) => void;
}) {
    const t = useTranslations("cart");
    const tb = useTranslations("bazaar.cart");
    const locale = useLocale();
    const toast = useToast();
    const { format } = useMoney();
    const actions = useCartActions();
    const quantity = useLineQuantity(line);
    const [busy, setBusy] = useState<"remove" | "price" | "save" | null>(null);
    const row = useRef<HTMLLIElement>(null);
    const [error, setError] = useState<string | null>(null);
    const pending = quantity.isSyncing || busy !== null;

    useEffect(() => {
        onPendingChange(line.id, pending);
    }, [line.id, pending, onPendingChange]);
    useEffect(() => () => onPendingChange(line.id, false), [line.id, onPendingChange]);

    const name = line.name ?? "";
    const issues = lineIssues(line);
    const blocked = issues.some((issue) => issue.kind === "outOfStock" || issue.kind === "unavailable");
    const limit = lineLimit(line);
    const labels = snapshotLabels(line.attributes_snapshot);
    const href = routes.product.generate({ slug: line.product_id });
    const lowStock = !blocked && line.max_quantity !== null && line.max_quantity > 0 && line.max_quantity <= LOW_STOCK_HINT;
    const shownError = error ?? quantity.error;

    const remove = async () => {
        const restoreFocus = focusAfterRemoval(row.current);
        setBusy("remove");
        setError(null);
        const result = await quantity.remove();
        setBusy(null);
        if (!result.ok) {
            setError(result.error);
            return;
        }
        restoreFocus();
        toast({
            tone: "info",
            title: t("removed", { name }),
            action: {
                label: t("undo"),
                onClick: () => {
                    void actions.add
                        .run({ productId: line.product_id, variationId: line.variation_id ?? null, quantity: line.quantity })
                        .then((undo) => {
                            if (!undo.ok) toast({ tone: "error", title: undo.error });
                        });
                },
            },
        });
    };

    const saveLater = async () => {
        const restoreFocus = focusAfterRemoval(row.current);
        setBusy("save");
        setError(null);
        const result = await actions.saveForLater.run(line.id);
        setBusy(null);
        if (result.ok) {
            onSaved(line);
            restoreFocus();
        } else setError(result.error);
    };

    const acceptPrice = async () => {
        setBusy("price");
        setError(null);
        const result = await actions.acceptCurrentPrice.run({
            lineId: line.id,
            productId: line.product_id,
            variationId: line.variation_id ?? null,
            quantity: line.quantity,
        });
        setBusy(null);
        if (result.ok) toast({ tone: "success", title: t("priceAccepted") });
        else setError(result.error);
    };

    const issueNotice = (issue: LineIssue) => {
        switch (issue.kind) {
            case "outOfStock":
            case "unavailable":
                return (
                    <Notice
                        key={issue.kind}
                        tone="danger"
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
                        title={t("issueOverStock", {
                            available: issue.available,
                            formatted: formatNumber(issue.available, locale),
                        })}
                        action={
                            <Button
                                size="sm"
                                variant="outline"
                                onClick={() => quantity.setValue(issue.available)}
                                loading={quantity.isSyncing}
                            >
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
                        title={t(issue.reason === "remaining" ? "issueDealRemaining" : "issueDealLimit", {
                            formatted: formatNumber(issue.limit, locale),
                        })}
                        action={
                            <Button
                                size="sm"
                                variant="outline"
                                onClick={() => quantity.setValue(issue.limit)}
                                loading={quantity.isSyncing}
                            >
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
        <li
            ref={row}
            aria-busy={pending || undefined}
            data-testid="cart-line"
            className={cn("py-4 transition-opacity", busy === "remove" && "opacity-50")}
        >
            <div className="flex gap-3 lg:gap-5">
                <div className="flex w-26 shrink-0 flex-col items-center gap-3 lg:w-32">
                    <ShopLink
                        href={href}
                        tabIndex={-1}
                        aria-hidden="true"
                        className={cn(
                            "relative block aspect-square w-full overflow-hidden rounded-card bg-surface",
                            blocked && "opacity-50 grayscale",
                        )}
                    >
                        <ProductImage src={line.image} alt={name} sizes="(min-width: 1024px) 128px, 104px" priority={priority} />
                    </ShopLink>
                    {blocked ? null : (
                        <QuantityStepper
                            value={quantity.value}
                            max={Math.max(1, limit)}
                            onChange={quantity.setValue}
                            onRemove={() => void remove()}
                            disabled={busy !== null}
                            busy={quantity.isSyncing && quantity.value === line.quantity}
                            size="sm"
                            label={t("quantityFor", { name })}
                        />
                    )}
                </div>
                <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                    <ShopLink
                        href={href}
                        className={cn(
                            "line-clamp-2 text-body leading-7 font-medium text-foreground hover:text-accent-ink",
                            FOCUS_RING,
                        )}
                    >
                        {name}
                    </ShopLink>
                    {labels.length > 0 ? (
                        <ul className="flex flex-wrap gap-x-3 gap-y-0.5 text-body-sm text-muted-foreground">
                            {labels.map((label) => (
                                <li key={label}>{label}</li>
                            ))}
                        </ul>
                    ) : null}
                    {!blocked ? (
                        <p className="flex items-center gap-1.5 text-body-sm text-muted-foreground">
                            <PackageCheck aria-hidden="true" className="size-4 shrink-0 text-success-ink" />
                            {tb("inStock")}
                        </p>
                    ) : null}
                    {lowStock ? (
                        <p className="text-body-sm font-medium text-sale-ink">
                            {tb("onlyLeft", { formatted: formatNumber(line.max_quantity ?? 0, locale) })}
                        </p>
                    ) : null}
                    <div className="mt-auto flex flex-wrap items-end justify-between gap-x-3 gap-y-2 pt-2">
                        <div className="flex flex-col">
                            {line.quantity > 1 ? (
                                <span className="text-caption text-muted-foreground">
                                    {tb("each", { price: format(line.price) })}
                                </span>
                            ) : null}
                            <Amount value={line.subtotal} size="md" className="text-foreground" />
                        </div>
                        <div className="flex items-center gap-1">
                            <button
                                type="button"
                                onClick={() => void saveLater()}
                                disabled={busy !== null}
                                data-testid="save-for-later"
                                className={cn(
                                    "inline-flex h-8 items-center gap-1.5 rounded-control px-2 text-body-sm font-bold text-accent-ink transition-colors hover:bg-accent-soft disabled:opacity-40",
                                    FOCUS_RING,
                                )}
                            >
                                {busy === "save" ? (
                                    <Spinner className="size-3.5" />
                                ) : (
                                    <Bookmark aria-hidden="true" className="size-4" />
                                )}
                                {t("saveForLater")}
                            </button>
                        </div>
                    </div>
                </div>
            </div>
            {shownError ? (
                <p role="alert" className="mt-3 flex items-start gap-1.5 text-body-sm text-danger-ink">
                    <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                    {shownError}
                </p>
            ) : null}
            {issues.length > 0 ? <div className="mt-3 space-y-2">{issues.map(issueNotice)}</div> : null}
        </li>
    );
}
