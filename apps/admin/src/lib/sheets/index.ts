/**
 * The admin's sheet system: every record and sub-task sheet is a typed, URL-synced (`?sheets=`),
 * stackable layer declared with `defineSheet`. The generic machinery is `@raayti/panel-kit/sheets`
 * (shared with the platform console); this module binds it to the admin's URL adapter and id union
 * and is the ONLY import path app code uses. See `packages/panel-kit/src/sheets/README.md` and
 * `apps/admin/AGENTS.md` → Sheets.
 */
import { createSheetSystem } from "@raayti/panel-kit/sheets";

import type { SheetId } from "./ids";
import { useUrlSheetStackStore } from "./url-store";

export {
    closeSheetLayer,
    NEW_ENTITY,
    openSheetLayer,
    parseSheetStack,
    popSheetLayer,
    pushSheetLayer,
    replaceSheetLayer,
    type SheetStackEntry,
    serializeSheetStack,
    sheetStackEquals,
    withSheetStack,
} from "./codec";
export { SHEET_IDS, type SheetId } from "./ids";
export { SHEETS_PARAM, useUrlSheetStackStore } from "./url-store";
export {
    type DefinedSheet,
    type SheetCloseOptions,
    type SheetController,
    type SheetLayer,
    SheetBackButton,
    SheetFrame,
    SheetLoading,
    SheetNotFound,
    type SheetOpenMode,
    type SheetOpenOptions,
    type SheetParamsSchema,
    sheetParams,
    type SheetShellProps,
    type StackedSheetProps,
    useSheetEntity,
    useSheetLayer,
    useSheetScrollMemory,
    useSheetViewState,
} from "@raayti/panel-kit/sheets";

export const {
    defineSheet,
    useSheetStack,
    useSheetNavigation,
    useCloseSheet,
    useIsTopSheet,
    useStackedSheetRoot,
    StackedSheet,
    StackedDetailSheet,
    SheetLink,
} = createSheetSystem<SheetId>({ useStackStore: useUrlSheetStackStore });
