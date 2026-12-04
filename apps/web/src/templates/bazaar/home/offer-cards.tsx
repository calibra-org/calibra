import type { ReactNode } from "react";

import { cn } from "#/templates/bazaar/lib/cn";
import { ShopLink } from "#/templates/bazaar/ui/link";

import type { OfferCardData } from "../lib/personal";
import { DiscountBadge } from "../product/price-block";
import { ProductImage } from "../product/product-image";
import { ChevronForward } from "../ui/layout";
import { Rail } from "../ui/rail";
import { buttonClasses, FOCUS_RING } from "../ui/styles";

/**
 * The 2×2 offer cards (today's "Top offers in ‹category›" and the personal cards, D13): a title, an
 * optional subtitle line (reserved on every card, so a personal card never makes the row taller),
 * four photo tiles (products with their discount pill, or sub-categories with their name) and a
 * "see products" button. About 1.2 cards per view on phones (scroll), four across on desktop. Shared
 * by the server-rendered fallback and the personal island; `wrap` lets the island measure each card.
 */
export function OfferCards({
    cards,
    label,
    cta,
    wrap,
}: {
    cards: readonly OfferCardData[];
    label: string;
    cta: string;
    wrap?: (card: OfferCardData, node: ReactNode) => ReactNode;
}) {
    if (cards.length === 0) return null;
    return (
        <Rail label={label} itemClassName="w-72 lg:w-[calc((100%-1.5rem)/4)]" className="gap-2 pb-1">
            {cards.map((card) => {
                const node = (
                    <section
                        key={card.key}
                        aria-label={card.title}
                        className="flex h-full flex-col gap-3 rounded-banner border border-divider bg-surface p-3"
                    >
                        <div className="flex flex-col">
                            <h2 className="line-clamp-1 text-body font-bold text-foreground">{card.title}</h2>
                            <span
                                className={cn(
                                    "line-clamp-1 text-caption leading-4 text-muted-foreground",
                                    !card.subtitle && "invisible",
                                )}
                                aria-hidden={card.subtitle ? undefined : true}
                            >
                                {card.subtitle || " "}
                            </span>
                        </div>
                        <ul className="grid grid-cols-2 gap-px overflow-hidden rounded-tile bg-divider">
                            {card.tiles.map((tile) => (
                                <li key={tile.href} className="bg-surface" data-rec-id={tile.recId}>
                                    <ShopLink href={tile.href} className={cn("relative block aspect-square", FOCUS_RING)}>
                                        <ProductImage src={tile.image} alt={tile.alt} sizes="(min-width: 1024px) 150px, 135px" />
                                        {tile.label ? (
                                            <span className="absolute inset-x-1 bottom-1 truncate rounded-pill bg-surface/90 px-2 py-0.5 text-center text-caption font-bold text-foreground shadow-xs">
                                                {tile.label}
                                            </span>
                                        ) : (
                                            <DiscountBadge percent={tile.percent} className="absolute start-1.5 bottom-1.5" />
                                        )}
                                    </ShopLink>
                                </li>
                            ))}
                        </ul>
                        <ShopLink
                            href={card.href}
                            className={buttonClasses({ variant: "outline", size: "sm", block: true, className: "mt-auto" })}
                        >
                            {cta}
                            <ChevronForward className="size-3.5" />
                        </ShopLink>
                    </section>
                );
                return wrap ? wrap(card, node) : node;
            })}
        </Rail>
    );
}
