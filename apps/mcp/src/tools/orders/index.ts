import type { AnyToolDefinition } from "../types";

import { orderAddNote } from "./order_add_note";
import { orderGet } from "./order_get";
import { orderUpdateAddress } from "./order_update_address";
import { orderUpdateStatus } from "./order_update_status";
import { ordersSearch } from "./orders_search";
import { returnUpdate } from "./return_update";
import { returnsSearch } from "./returns_search";

/** The `orders` tool set (`docs/mcp.md` §5.4), in the order of its table. */
export const tools: AnyToolDefinition[] = [
    ordersSearch,
    orderGet,
    orderUpdateStatus,
    orderUpdateAddress,
    orderAddNote,
    returnsSearch,
    returnUpdate,
];
