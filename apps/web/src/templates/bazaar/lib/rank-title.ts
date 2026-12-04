/**
 * The message key of a category's popularity-ranked rail (W15, D11): "best sellers in …" only once the
 * shop's rank rests on sales, else "most viewed in …" (a list ranked by engagement is no best-seller
 * list). Its own module so the client mega menu does not pull in the home's composition rules.
 */
export function bestSellersInKey(rankedBy: "sales" | "engagement" | null | undefined): "bestSellersIn" | "mostViewedIn" {
    return rankedBy === "sales" ? "bestSellersIn" : "mostViewedIn";
}
