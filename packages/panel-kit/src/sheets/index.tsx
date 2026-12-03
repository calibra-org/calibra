/**
 * `@raayti/panel-kit/sheets`: the URL-synced, stackable sheet system both operator panels build their
 * record and sub-task sheets on. Each app instantiates it once over its own `?sheets=` adapter
 * (`createSheetSystem`) and re-exports the result from `#/lib/sheets`; nothing outside that module
 * imports this entry directly. See `README.md` next to this file.
 */
export { readSheetMemory, resetSheetMemory, writeSheetMemory } from "./memory";
export { type SheetParamsSchema, sheetParams } from "./params";
export { computeSheetPeek, SHEET_PEEK_OFFSET } from "./peek";
export {
    createSheetSystem,
    type DefinedSheet,
    type DefineSheetParams,
    type SheetCloseOptions,
    type SheetController,
    type SheetGuardApi,
    type SheetLayer,
    SheetBackButton,
    SheetFrame,
    SheetLoading,
    SheetNotFound,
    type SheetOpenMode,
    type SheetOpenOptions,
    type SheetScope,
    type SheetShellOptions,
    type SheetShellProps,
    type SheetStackStore,
    type SheetSystemConfig,
    type SheetWriteOptions,
    type StackedSheetProps,
    useSheetEntity,
    useSheetGuard,
    useSheetLayer,
    useSheetScrollMemory,
    useSheetViewState,
} from "./system";
