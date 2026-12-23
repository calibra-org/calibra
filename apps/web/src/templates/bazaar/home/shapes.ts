import type { CardProduct } from "#/lib/client/card-product";
import { offerEndsAt } from "#/lib/client/countdown";

import { isSoldOut } from "../lib/product";

/**
 * The shapes the home's loading states are drawn from: just enough about a section's products to
 * give its placeholder the real one's exact height, small enough to be cached per shop beside the
 * page. Pure.
 */

/** The rows only some product cards carry. */
export interface CardShape {
    /** A live offer's countdown. */
    countdown?: true;
    /** A capped deal's "72% sold" meter. */
    sold?: true;
}

/** How many cards of a rail a placeholder draws: enough to run off the edge of the widest container. */
export const RAIL_CARDS_SHOWN = 8;

/** The rows' heights with their gap (`CARD_FOOT`), only to tell which card is the tallest. */
const COUNTDOWN_ROW = 30;
const SOLD_ROW = 32;

const extraHeight = (card: CardShape) => (card.countdown ? COUNTDOWN_ROW : 0) + (card.sold ? SOLD_ROW : 0);

function cardShape(product: CardProduct, countdowns: boolean): CardShape {
    return {
        ...(countdowns && product.on_sale && offerEndsAt(product) ? { countdown: true as const } : {}),
        ...((product.deal?.sold_percent ?? null) !== null && !isSoldOut(product) ? { sold: true as const } : {}),
    };
}

/**
 * The first cards of a rail as {@link CardShape}s. A rail is as tall as its tallest card, which may
 * be one further along: it then takes the last place, past the edge, so the height is still right.
 */
export function cardShapes(
    products: readonly CardProduct[],
    { countdowns = true, limit = RAIL_CARDS_SHOWN }: { countdowns?: boolean; limit?: number } = {},
): CardShape[] {
    const all = products.map((product) => cardShape(product, countdowns));
    const shown = all.slice(0, limit);
    const tallest = all.reduce<CardShape>((best, card) => (extraHeight(card) > extraHeight(best) ? card : best), {});
    if (shown.length === limit && !shown.some((card) => extraHeight(card) === extraHeight(tallest))) shown.push(tallest);
    return shown;
}

/** A rail nobody has measured yet: plain cards. */
export const PLAIN_CARDS: readonly CardShape[] = Array.from({ length: RAIL_CARDS_SHOWN }, () => ({}));
