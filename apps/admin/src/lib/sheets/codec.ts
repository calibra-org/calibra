/** The `?sheets=` codec lives with the route core (`@raayti/shared/routes`), so a link can open a sheet. */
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
} from "@raayti/shared/routes";
