import {
    boostOf,
    createPaletteMemory,
    type PaletteMemory as SharedPaletteMemory,
    type Remembered as SharedRemembered,
} from "@calibra/shared/palette-memory";

/** What the admin palette keeps among its recents. */
export type RememberedKind = "page" | "action" | "product" | "order" | "customer";
export type Remembered = SharedRemembered<RememberedKind>;
export type PaletteMemory = SharedPaletteMemory<RememberedKind>;

/** The admin palette's per-device memory, under `calibra.admin.palette:<userId>`. */
const store = createPaletteMemory<RememberedKind>("calibra.admin.palette");

export const readMemory = store.read;
export const rememberRun = store.remember;
export { boostOf };
