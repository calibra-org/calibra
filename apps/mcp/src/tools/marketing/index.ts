import type { AnyToolDefinition } from "../types";

import { couponUpsert } from "./coupon_upsert";
import { couponsSearch } from "./coupons_search";
import { merchandisingList } from "./merchandising_list";
import { merchandisingUpsert } from "./merchandising_upsert";
import { reorder } from "./reorder";

/** The `marketing` tool set (`docs/mcp.md` §5.6), in the order of its table. */
export const tools: AnyToolDefinition[] = [couponsSearch, couponUpsert, merchandisingList, merchandisingUpsert, reorder];
