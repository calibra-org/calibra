import type { AnyToolDefinition } from "../types";

import { salesInvoiceCreateDraft } from "./sales_invoice_create_draft";
import { salesInvoiceGet } from "./sales_invoice_get";
import { salesInvoiceUpdateDraft } from "./sales_invoice_update_draft";
import { salesInvoicesList } from "./sales_invoices_list";

/** The `sales_invoices` tool set (`docs/mcp.md` §5.12), in the order of its table. */
export const tools: AnyToolDefinition[] = [salesInvoicesList, salesInvoiceGet, salesInvoiceCreateDraft, salesInvoiceUpdateDraft];
