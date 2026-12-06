/**
 * The console's sheet system: the same URL-synced, stackable sheets as the admin
 * (`@raayti/panel-kit/sheets`), bound to the console's `?sheets=` adapter and id union. App code
 * imports sheets only from here. Every console sheet is page-scoped (each page mounts its host).
 */
import { createSheetSystem } from "@raayti/panel-kit/sheets";

import { useUrlSheetStackStore } from "./url-store";

/** Every sheet the console can open through `?sheets=`. */
export const SHEET_IDS = [
    "plans.editor",
    "shops.edit",
    "billing.payment",
    "billing.invoice",
    "billing.subscription",
    "accounts.detail",
] as const;
export type SheetId = (typeof SHEET_IDS)[number];

export { useUrlSheetStackStore } from "./url-store";
export {
    type DefinedSheet,
    SheetFrame,
    SheetLoading,
    SheetNotFound,
    sheetParams,
    useSheetEntity,
    useSheetGuard,
} from "@raayti/panel-kit/sheets";

export const { defineSheet, useCloseSheet, useSheetNavigation } = createSheetSystem<SheetId>({
    useStackStore: useUrlSheetStackStore,
});
