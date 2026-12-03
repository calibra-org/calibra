/** The `?sheets=` codec lives with the route core (`@raayti/shared/routes`), so a link can open a sheet. */
export {
    closeSheetLayer,
    NEW_ENTITY,
    openSheetLayer,
    parseSheetStack,
    type SheetStackEntry,
    serializeSheetStack,
    sheetStackEquals,
} from "@raayti/shared/routes";
