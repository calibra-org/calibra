"use client";

import type { SheetStackStore } from "@raayti/panel-kit/sheets";
import { useSearchParams } from "next/navigation";
import { createParser, useQueryState } from "nuqs";
import { useCallback, useMemo } from "react";

import { parseSheetStack, type SheetStackEntry, serializeSheetStack, sheetStackEquals, withSheetStack } from "./codec";

/** The query key that carries the stack. */
export const SHEETS_PARAM = "sheets";

/** Stable empty stack: `clearOnDefault` compares against it to drop the param entirely. */
const EMPTY_STACK: SheetStackEntry[] = [];

/**
 * Push-history, shallow: every layer opened or closed is a browser navigation, so Back unwinds the
 * stack one layer at a time, Forward replays it, and a pasted or reloaded URL restores it, all without
 * a server round-trip.
 */
const sheetStackParser = createParser({
    parse: parseSheetStack,
    serialize: serializeSheetStack,
    eq: sheetStackEquals,
})
    .withOptions({ history: "push", clearOnDefault: true, shallow: true })
    .withDefault(EMPTY_STACK);

/** The admin's `?sheets=` adapter for `createSheetSystem` (nuqs over the App Router). */
export function useUrlSheetStackStore(): SheetStackStore {
    const [stack, setStack] = useQueryState(SHEETS_PARAM, sheetStackParser);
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
