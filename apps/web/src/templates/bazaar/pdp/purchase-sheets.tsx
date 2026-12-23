"use client";

import { CircleCheck } from "lucide-react";
import { useTranslations } from "next-intl";

import { routes } from "#/lib/routes";

import { ProductCard } from "../product/product-card";
import { ProductImage } from "../product/product-image";
import { Button, ButtonLink } from "../ui/button";
import { Sheet } from "../ui/sheet";

import { AlertSheet } from "./alert-sheet";
import { usePurchase } from "./purchase";

/**
 * The sheets the purchase state opens: the back-in-stock / price-drop alert form and the "added to
 * cart" confirmation. Mounted once per page.
 */
export function PurchaseSheets() {
    return (
        <>
            <AlertSheet />
            <AddedSheet />
        </>
    );
}

function AddedSheet() {
    const t = useTranslations("bazaar.pdp");
    const { product, photo, addedOpen, setAddedOpen, suggestions } = usePurchase();
    return (
        <Sheet
            open={addedOpen}
            onOpenChange={setAddedOpen}
            title={
                <span className="flex items-center gap-2 text-success-ink">
                    <CircleCheck aria-hidden="true" className="size-5" />
                    {t("addedTitle")}
                </span>
            }
            footer={
                <div className="flex gap-2">
                    <ButtonLink href={routes.cart.generate()} size="lg" className="flex-1" onClick={() => setAddedOpen(false)}>
                        {t("viewCart")}
                    </ButtonLink>
                    <Button variant="outline" size="lg" className="flex-1" onClick={() => setAddedOpen(false)}>
                        {t("continueShopping")}
                    </Button>
                </div>
            }
        >
            <div className="flex flex-col gap-4" data-testid="added-sheet">
                <div className="flex items-center gap-3">
                    <div className="relative size-16 shrink-0 overflow-hidden rounded-card border border-divider bg-surface">
                        <ProductImage src={photo} alt={product.name} sizes="64px" />
                    </div>
                    <p className="line-clamp-2 text-body font-medium text-foreground">
                        <bdi>{product.name}</bdi>
                    </p>
                </div>
                {suggestions.length > 0 ? (
                    <section aria-label={t("goesWellWith")} className="flex flex-col gap-1 border-t border-divider pt-3">
                        <h3 className="text-body font-bold text-foreground">{t("goesWellWith")}</h3>
                        <ul className="divide-y divide-divider">
                            {suggestions.slice(0, 4).map((item) => (
                                <li key={item.id}>
                                    <ProductCard product={item} variant="mini" />
                                </li>
                            ))}
                        </ul>
                    </section>
                ) : null}
            </div>
        </Sheet>
    );
}
