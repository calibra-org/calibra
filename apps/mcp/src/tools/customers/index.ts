import type { AnyToolDefinition } from "../types";

import { customerCreate } from "./customer_create";
import { customerGet } from "./customer_get";
import { customerUpdate } from "./customer_update";
import { customersExportFetch } from "./customers_export_fetch";
import { customersExportPreview } from "./customers_export_preview";
import { customersSearch } from "./customers_search";

/** The `customers` tool set (`docs/mcp.md` §5.5), in the order of its table. */
export const tools: AnyToolDefinition[] = [
    customersSearch,
    customerGet,
    customerCreate,
    customerUpdate,
    customersExportPreview,
    customersExportFetch,
];
