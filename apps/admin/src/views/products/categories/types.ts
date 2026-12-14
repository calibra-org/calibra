import type { FlatTreeRow } from "#/components/ui/sortable-tree";
import type { AdminCategory } from "#/lib/types";

/** One visible row of the product category tree (`SortableTree`'s row over {@link AdminCategory}). */
export type CategoryTreeRow = FlatTreeRow<AdminCategory>;

/** The deepest 0-based depth a product category may sit at: past it the tree gets unreadable. */
export const MAX_TREE_DEPTH = 5;
