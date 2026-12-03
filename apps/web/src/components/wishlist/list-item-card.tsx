"use client";

import { ShoppingBag, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useTransition } from "react";

import { addToCart } from "#/actions/cart";
import { moveToList, removeFromList } from "#/actions/lists";
import { ProductCard } from "#/components/product/product-card";
import { Button, buttonClass } from "#/components/ui/button";
import { Select } from "#/components/ui/field";
import { useToast } from "#/components/ui/toast";
import type { Product, Wishlist } from "#/lib/data";
import { Link, useRouter } from "#/lib/i18n/navigation";
import { routes } from "#/lib/routes";
import { useActionRunner } from "#/lib/use-action";

/**
 * A product on one of the shopper's lists: its live card (today's price and stock) plus add to cart
 * (variable products go to the product page to pick a variant), move to another list, and remove.
 */
export function ListItemCard({ listId, product, lists }: { listId: number; product: Product; lists: Wishlist[] }) {
    const t = useTranslations("wishlist");
    const tp = useTranslations("product");
    const toast = useToast();
    const run = useActionRunner();
    const router = useRouter();
    const [pending, startTransition] = useTransition();
    const others = lists.filter((list) => list.id !== listId);
    const soldOut = product.stock_status === "out_of_stock";

    const add = () =>
        startTransition(async () => {
            const result = await run(() => addToCart({ productId: product.id, variationId: null, quantity: 1 }));
            if (result.ok)
                toast({
                    tone: "success",
                    title: tp("added"),
                    action: { label: tp("viewCart"), onClick: () => router.push(routes.cart.generate()) },
                });
            else toast({ tone: "error", title: result.error });
        });
    const remove = () =>
        startTransition(async () => {
            const result = await run(() => removeFromList(listId, product.id));
            if (!result.ok) toast({ tone: "error", title: result.error });
        });
    const move = (toId: number) =>
        startTransition(async () => {
            const result = await run(() => moveToList(listId, product.id, toId));
            if (result.ok) toast({ tone: "success", title: t("moved", { name: lists.find((l) => l.id === toId)?.name ?? "" }) });
            else toast({ tone: "error", title: result.error });
        });

    return (
        <div className="flex h-full flex-col gap-2" data-testid="list-item">
            <div className="flex-1">
                <ProductCard product={product} />
            </div>
            {soldOut ? (
                <Link href={routes.product.generate({ slug: product.id })} className={buttonClass("soft", "sm", "w-full")}>
                    {t("notifyFromList")}
                </Link>
            ) : product.type === "variable" ? (
                <Link href={routes.product.generate({ slug: product.id })} className={buttonClass("outline", "sm", "w-full")}>
                    {tp("chooseOptions")}
                </Link>
            ) : (
                <Button size="sm" className="w-full" onClick={add} loading={pending}>
                    <ShoppingBag aria-hidden="true" className="size-4" />
                    {tp("addToCart")}
                </Button>
            )}
            <div className="flex items-center gap-2">
                {others.length > 0 ? (
                    <Select
                        aria-label={t("moveTo")}
                        value=""
                        onChange={(event) => event.target.value && move(Number(event.target.value))}
                        className="min-w-0 flex-1 text-xs"
                    >
                        <option value="">{t("moveTo")}</option>
                        {others.map((list) => (
                            <option key={list.id} value={list.id}>
                                {list.name}
                            </option>
                        ))}
                    </Select>
                ) : (
                    <span className="flex-1" />
                )}
                <button
                    type="button"
                    onClick={remove}
                    disabled={pending}
                    aria-label={t("removeFromList", { name: product.name ?? "" })}
                    className="grid size-11 shrink-0 place-items-center rounded-lg border border-border text-muted-foreground hover:bg-danger-soft hover:text-danger-ink"
                >
                    <Trash2 aria-hidden="true" className="size-4" />
                </button>
            </div>
        </div>
    );
}
