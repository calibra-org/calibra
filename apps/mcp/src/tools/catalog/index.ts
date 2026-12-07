import type { AnyToolDefinition } from "../types";

import { inventoryAdjust } from "./inventory_adjust";
import { productCreate } from "./product_create";
import { productGet } from "./product_get";
import { productTrash } from "./product_trash";
import { productUpdate } from "./product_update";
import { productsBulkPreview } from "./products_bulk_preview";
import { productsExportStart } from "./products_export_start";
import { productsSearch } from "./products_search";
import { reviewModerate } from "./review_moderate";
import { reviewsList } from "./reviews_list";
import { taxonomyList } from "./taxonomy_list";
import { taxonomyUpsert } from "./taxonomy_upsert";
import { variationsUpsert } from "./variations_upsert";

/** The `catalog` tool set (`docs/mcp.md` §5.3), in the catalog table's order. */
export const tools: AnyToolDefinition[] = [
    productsSearch,
    productGet,
    productCreate,
    productUpdate,
    productsBulkPreview,
    productTrash,
    variationsUpsert,
    inventoryAdjust,
    taxonomyList,
    taxonomyUpsert,
    productsExportStart,
    reviewsList,
    reviewModerate,
];
