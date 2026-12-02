import { defineTypeIndicators } from "#/components/ui/data-grid/cells/type-indicators";
import { FileSpreadsheet } from "#/icons";

/** Import and export files' type indicator (CELLS.md kind 4): neutral only, the glyph names a spreadsheet. */
export const PRODUCT_FILE_INDICATOR = defineTypeIndicators<"csv">({
    csv: { icon: FileSpreadsheet, tone: "neutral" },
});
