import { defineTypeIndicators } from "#/components/ui/data-grid/cells/type-indicators";
import { ListOrdered, Wand2 } from "#/icons";
import type { AdminCollection } from "#/lib/queries/marketing";

/**
 * The collection types' indicator (CELLS.md kind 4): a rule-based collection fills itself, which
 * changes how its count reads (it moves with the catalogue), so it carries the info tint; a
 * hand-picked one stays neutral.
 */
export const COLLECTION_TYPE_INDICATOR = defineTypeIndicators<AdminCollection["type"]>({
    rule: { icon: Wand2, tone: "info" },
    manual: { icon: ListOrdered, tone: "neutral" },
});
