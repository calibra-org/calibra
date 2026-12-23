import type { ShopKind } from "#/lib/signup/flow";

/** A picture of a kind's sample shop (`apps/api/scripts/build-signup-shops.mjs` writes them), `deal-1`, `tile-3`, `offer-2-4`… */
export const shopArt = (kind: ShopKind, name: string) => `/art/shops/${kind}/${name}.webp`;
