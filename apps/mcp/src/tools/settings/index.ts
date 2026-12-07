import type { AnyToolDefinition } from "../types";

import { destructivePreview } from "./destructive_preview";
import { settingsGet } from "./settings_get";
import { settingsUpdate } from "./settings_update";
import { shippingTaxUpdate } from "./shipping_tax_update";

/** The `settings` tool set (`docs/mcp.md` §5.8), in the order of its table. */
export const tools: AnyToolDefinition[] = [settingsGet, settingsUpdate, shippingTaxUpdate, destructivePreview];
