import { defineTypeIndicators, type TypeIndicator } from "#/components/ui/data-grid/cells/type-indicators";

import { SOURCE_ICON } from "./audience-lib";

/** Traffic sources' type indicator (CELLS.md kind 4): neutral only, the glyph names the source kind. */
const SOURCE_INDICATOR = defineTypeIndicators(
    Object.fromEntries(Object.entries(SOURCE_ICON).map(([key, icon]) => [key, { icon, tone: "neutral" }])) as Record<
        string,
        TypeIndicator
    >,
);

/** The indicator for a source key, or `null` for one the registry does not know. */
export function sourceIndicator(source: string): TypeIndicator | null {
    return SOURCE_INDICATOR[source] ?? null;
}
