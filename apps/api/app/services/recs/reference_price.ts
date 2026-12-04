import { currentTenantId, currentTrx } from "#services/tenant_context";

/**
 * The honest-discount check behind "Deals for you" (PR-10, `docs/recommendations.md` §4.8, D23).
 * A discount counts only against the product's **lowest effective price in the 30 days before the
 * discount began**, and a product whose regular price rose in that window is dropped: inflating a
 * "regular" price and then announcing a discount is exactly what Iranian consumer law forbids.
 *
 * When a discount began is the first available of: the live deal's `starts_at`, the product's
 * `sale_starts_at`, then the price-history row where the effective price fell into the current run of
 * discounted rows. A discount already running when the history was seeded has no known start: it is
 * measured against the seed row's regular price, and the "raised regular price" rule cannot see it
 * (fully in force 30 days after deploy, §5.2).
 */

/** `product_price_changes.cause` codes. */
export const PRICE_CAUSE = { seed: 0, edit: 1, sale_window: 2, deal: 3, import: 4 } as const;

/** The reference window before a discount began. */
export const REFERENCE_WINDOW_DAYS = 30;

/** The smallest honest discount that makes a product a deal (§4.8: pool = honest discount ≥ 5%). */
export const MIN_HONEST_DISCOUNT = 0.05;

const DAY_MS = 86_400_000;

/** One `product_price_changes` row. Prices in minor units. */
export interface PriceChange {
    changedAt: Date;
    regular: number;
    effective: number;
    cause: number;
}

export interface HonestDiscount {
    /** The 30-day reference price (minor units), `null` when there is no history at all. */
    refPrice: number | null;
    /** `1 − price / refPrice`, never below 0. */
    discount: number;
    /** When the current discount began, `null` when unknown (running since before the seed) or not discounted. */
    startedAt: Date | null;
    /** The regular price rose in the 30 days before the discount began: the product is not a deal. */
    regularRaised: boolean;
    /** An honest deal: discounted by at least {@link MIN_HONEST_DISCOUNT} and no regular-price raise. */
    qualifies: boolean;
}

const NOT_A_DEAL: HonestDiscount = { refPrice: null, discount: 0, startedAt: null, regularRaised: false, qualifies: false };

/**
 * When the current run of discounted rows began, or `null` when it reaches the seed row (a discount
 * already running at deploy). A run reaching the oldest row of a product created after the seed began
 * with that row: the product was inserted already discounted.
 */
function startFromHistory(rows: PriceChange[]): Date | null {
    let start: PriceChange | null = null;
    for (let index = rows.length - 1; index >= 0; index -= 1) {
        const row = rows[index]!;
        if (row.effective >= row.regular) break;
        if (row.cause === PRICE_CAUSE.seed) return null;
        start = row;
    }
    return start?.changedAt ?? null;
}

/**
 * The honest discount of one product from its price history (pure; any row order). `price` and
 * `regular` are its current effective and regular prices; `knownStart` the deal's or sale's start
 * when the product has one.
 */
export function honestDiscount(input: {
    history: PriceChange[];
    price: number;
    regular: number;
    knownStart?: Date | null;
}): HonestDiscount {
    const { price, regular } = input;
    if (!(price < regular) || price <= 0) return NOT_A_DEAL;
    const rows = [...input.history].sort((a, b) => a.changedAt.getTime() - b.changedAt.getTime());
    if (rows.length === 0) return NOT_A_DEAL;

    /**
     * Only a seed row's regular price may stand in for an unknown reference (a discount already running
     * when the history was seeded, §5.2). A product created later never sold at the regular price it was
     * inserted with: with no earlier rows, its reference is its own first effective price (no deal).
     */
    const seed = rows.find((row) => row.cause === PRICE_CAUSE.seed) ?? null;
    const fallbackRef = seed ? seed.regular : rows[0]!.effective;
    const known =
        input.knownStart && (seed === null || input.knownStart.getTime() > seed.changedAt.getTime())
            ? input.knownStart
            : null;
    const startedAt = known ?? startFromHistory(rows);

    let refPrice: number;
    let regularRaised = false;
    if (startedAt === null) {
        refPrice = fallbackRef;
    } else {
        const windowStart = startedAt.getTime() - REFERENCE_WINDOW_DAYS * DAY_MS;
        const before = rows.filter((row) => row.changedAt.getTime() <= windowStart).at(-1);
        const inside = rows.filter(
            (row) => row.changedAt.getTime() > windowStart && row.changedAt.getTime() < startedAt.getTime(),
        );
        const candidates = before ? [before, ...inside] : inside;
        if (candidates.length === 0) {
            refPrice = fallbackRef;
        } else {
            refPrice = Math.min(...candidates.map((row) => row.effective));
            const atStart = rows.filter((row) => row.changedAt.getTime() <= startedAt.getTime()).at(-1);
            const regulars = [...candidates.map((row) => row.regular), atStart?.regular ?? regular];
            regularRaised = regulars.some((value, index) => index > 0 && value > regulars[index - 1]!);
        }
    }

    const discount = refPrice > 0 ? Math.max(0, 1 - price / refPrice) : 0;
    return {
        refPrice,
        discount,
        startedAt,
        regularRaised,
        qualifies: !regularRaised && discount >= MIN_HONEST_DISCOUNT,
    };
}

interface ProductPriceRow {
    id: string | number;
    regular_price: string | number | null;
    current_price: string | number | null;
    sale_starts_at: Date | null;
    deal_starts_at: Date | null;
}

interface HistoryRow {
    product_id: string | number;
    changed_at: Date;
    regular_price: string | number;
    effective_price: string | number;
    cause: number;
}

/**
 * The honest discount of each given product of the current shop, read under its RLS context (one
 * products query and one history query). Products that are not on sale map to a non-qualifying
 * result; unknown ids are left out.
 */
export async function loadHonestDiscounts(productIds: ReadonlyArray<number>): Promise<Map<number, HonestDiscount>> {
    const result = new Map<number, HonestDiscount>();
    const ids = [...new Set(productIds.filter((id) => Number.isInteger(id) && id > 0))];
    if (ids.length === 0) return result;
    const trx = currentTrx();
    const tenantId = String(currentTenantId());

    const products = await trx.rawQuery<{ rows: ProductPriceRow[] }>(
        `SELECT p.id, p.regular_price, p.current_price,
                CASE WHEN p.sale_price IS NOT NULL AND p.current_price = p.sale_price THEN p.sale_starts_at END AS sale_starts_at,
                (SELECT min(d.starts_at) FROM deals d
                  WHERE d.tenant_id = p.tenant_id AND d.product_id = p.id AND d.is_active
                    AND d.starts_at <= now() AND d.ends_at > now() AND d.deal_price = p.current_price) AS deal_starts_at
           FROM products p
          WHERE p.tenant_id = ? AND p.id = ANY(?::bigint[]) AND p.deleted_at IS NULL`,
        [tenantId, ids],
    );
    const history = await trx.rawQuery<{ rows: HistoryRow[] }>(
        `SELECT product_id, changed_at, regular_price, effective_price, cause
           FROM product_price_changes
          WHERE tenant_id = ? AND product_id = ANY(?::bigint[])
          ORDER BY product_id, changed_at`,
        [tenantId, ids],
    );
    const byProduct = new Map<number, PriceChange[]>();
    for (const row of history.rows) {
        const id = Number(row.product_id);
        const list = byProduct.get(id) ?? [];
        list.push({
            changedAt: new Date(row.changed_at),
            regular: Number(row.regular_price),
            effective: Number(row.effective_price),
            cause: Number(row.cause),
        });
        byProduct.set(id, list);
    }
    for (const row of products.rows) {
        const id = Number(row.id);
        const regular = row.regular_price === null ? null : Number(row.regular_price);
        const price = row.current_price === null ? regular : Number(row.current_price);
        if (regular === null || price === null) {
            result.set(id, NOT_A_DEAL);
            continue;
        }
        result.set(
            id,
            honestDiscount({
                history: byProduct.get(id) ?? [],
                price,
                regular,
                knownStart: row.deal_starts_at ?? row.sale_starts_at ?? null,
            }),
        );
    }
    return result;
}
