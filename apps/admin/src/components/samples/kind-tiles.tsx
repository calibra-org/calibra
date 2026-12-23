"use client";

import { useTranslations } from "next-intl";
import type { ComponentType, SVGProps } from "react";

import { Cookie, CookingPot, Gem, Palette, Shirt, Smartphone, Sparkles, Store } from "#/icons";
import { SHOP_KINDS, type ShopKind } from "#/lib/shops/new-shop";
import { cn } from "#/lib/utils";

const KIND_ICON: Record<ShopKind, ComponentType<SVGProps<SVGSVGElement>>> = {
    fashion: Shirt,
    digital: Smartphone,
    beauty: Sparkles,
    home: CookingPot,
    food: Cookie,
    jewellery: Gem,
    handicraft: Palette,
    other: Store,
};

/** What a shop sells, one of eight tiles; pressing the chosen one takes it back. */
export function KindTiles({ value, onChange }: { value: ShopKind | null; onChange: (kind: ShopKind | null) => void }) {
    const t = useTranslations("NewShop.kind");
    return (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {SHOP_KINDS.map((key) => {
                const Icon = KIND_ICON[key];
                const chosen = value === key;
                return (
                    <button
                        key={key}
                        type="button"
                        aria-pressed={chosen}
                        onClick={() => onChange(chosen ? null : key)}
                        className={cn(
                            "flex min-h-11 items-center gap-2 rounded-md border px-2.5 py-2 text-start text-ui outline-none",
                            "transition-colors duration-150 hover:duration-0 motion-reduce:transition-none sm:min-h-20 sm:flex-col sm:justify-center sm:text-center",
                            "focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid focus-visible:outline-offset-1",
                            chosen
                                ? "border-selected-edge bg-selected font-medium text-foreground"
                                : "border-border text-muted-foreground hover:bg-accent hover:text-foreground",
                        )}
                        data-testid={`shop-kind-${key}`}
                    >
                        <Icon aria-hidden="true" className={cn("size-4.5 shrink-0", chosen && "text-primary")} />
                        {t(key)}
                    </button>
                );
            })}
        </div>
    );
}
