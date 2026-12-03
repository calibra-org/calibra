"use client";

import type { SheetStackStore } from "@raayti/panel-kit/sheets";
import {
    parseSheetStack,
    type SheetStackEntry,
    serializeSheetStack,
    sheetStackEquals,
    withSheetStack,
} from "@raayti/shared/routes";
import { useSearchParams } from "next/navigation";
import { createParser, useQueryState } from "nuqs";
import { useCallback, useMemo } from "react";

/** Stable empty stack: `clearOnDefault` compares against it to drop the param entirely. */
const EMPTY_STACK: SheetStackEntry[] = [];

/** Push-history and shallow: Back unwinds the stack one layer at a time, a reload restores it. */
const sheetStackParser = createParser({
    parse: parseSheetStack,
    serialize: serializeSheetStack,
    eq: sheetStackEquals,
})
    .withOptions({ history: "push", clearOnDefault: true, shallow: true })
    .withDefault(EMPTY_STACK);

/** The console's `?sheets=` adapter for `createSheetSystem` (the admin's twin, over the same nuqs). */
export function useUrlSheetStackStore(): SheetStackStore {
    const [stack, setStack] = useQueryState("sheets", sheetStackParser);
    const search = useSearchParams();
    const write = useCallback<SheetStackStore["write"]>(
        (update, options) =>
            void setStack((current) => update(current), options?.replace === true ? { history: "replace" } : undefined),
        [setStack],
    );
    const query = search?.toString() ?? "";
    const href = useCallback((next: readonly SheetStackEntry[]) => withSheetStack(query, next) || "?", [query]);
    return useMemo(() => ({ stack, write, href }), [stack, write, href]);
}
