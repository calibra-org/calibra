# `@raayti/panel-kit/sheets`

URL-synced, stackable sheets for the two operator panels. Every record view and sub-task that slides in from the edge (a deal, an order preview, a review, a product's quick edit, a shipping method, a plan) is a **layer in one `?sheets=` query param**:

```
/products/reviews?status=pending&sheets=reviews.detail~312,products.quick-edit~1129
```

Opening pushes a history entry, so **Back closes the top sheet and Forward reopens it**; leaving the page and pressing Back restores the whole stack; a reload or a pasted link restores it too. Each app binds the system once in `#/lib/sheets` (its URL adapter + its sheet-id union) and imports it only from there (`raayti/sheets-through-registry`).

## Design note: what we took from stridge, and why

The reference is stridge-foundation's `client/modules/src/sheets` (`stack.tsx`, `codec.ts`, `defineSheet.tsx`, `bridge.ts`, `StackedSheet.tsx`, `StackedDetailSheet.tsx`, `reveal.tsx` and their tests). The admin had already ported its core for three sheets; this module finishes the job and makes it the only way.

**Adopted as is**

- **One ordered param for the whole stack** (`codec.ts`): `<sheetId>~<entity>` segments joined by `,`, root first. `~` and `,` stay readable in the address bar, one write is one history entry, and nesting is unbounded. Malformed segments are dropped; an id holds at most one layer. `new` is the reserved entity of a sheet that addresses no record, so `""` keeps meaning "closed". (Lives in `@raayti/shared/routes`, so a route link can carry a stack.)
- **Push history by default** (`stack.tsx`'s parser): every open and close is a navigation.
- **Layer context, layer-aware openers**: content reads its own entity, and an opener called inside a sheet stacks *above its own layer* (dropping anything already above it). Nesting depth falls out of where the opener is called; there is no child-sheet plumbing.
- **`defineSheet`**: one declaration per sheet with a lazy content chunk, a Shell for the chrome and a permanently mounted Host (Base UI only plays the enter transition when `open` flips on an already-rendered root; a closed host renders nothing and loads nothing).
- **Stacked visuals**: sibling Base UI dialogs, so the stack itself computes the width-compensated *peek* (each buried layer steps out by one 1.5rem stair, whatever the widths) and the z order (`stackIndex` = depth), and swallows Esc / outside-press dismissals aimed at a buried layer, so **Esc closes only the top**.

**Adapted**

- **Typed params instead of raw entities.** stridge passes `entity: string` and each content parses it. Here a sheet declares a params schema (`sheetParams.id()`, `.create()`, `.idOrNew()`, `.key()`, `.custom()`), and gets typed `entry(params)` / `href(params)` / `useOpen()` / `useParams()`. A handle the schema rejects renders **`SheetNotFound` inside the sheet** (a stale or hand-edited link), never a crash or an empty panel.
- **The URL store is injected.** stridge's `nuqs` and `valtio` calls are module-level. `createSheetSystem({ useStackStore })` takes the app's adapter (both panels use `nuqs` over the App Router, `url-store.ts`), so panel-kit adds no dependency and both panels share one implementation. The peek widths use a tiny `useSyncExternalStore` store instead of valtio.
- **The command-palette bridge** (`bridge.ts`, routing `ctx.overlays.open(id)` to the stack) is not needed: the admin's palette already calls typed controllers (`orderPreviewSheet.useSheet().open`).
- **Two scopes.** stridge mounts every host globally. Next ships client messages per page, so a global host pulls its namespaces into every page's payload. Here a sheet is `global` only when it must open over any page (the order preview from the bell and palette, taxonomy chips, the new-customer form); every other sheet is `page`-scoped and **its page mounts the host**, passing page-only state as Host props (the reviews list hands its rows and moderation handlers to the review sheet; the product page hosts the choices / version sheets inside its form). A page-scoped layer in the URL of another page renders nothing.
- **`reveal.tsx`** (retitling a create sheet with the record it minted) has no use case yet; a create sheet here navigates or toasts.

**Added**

- **Operations with explicit history semantics**: `open` (layer-aware), `push` (on top of everything), `replace` (prev / next: history *replace*, so Back leaves the sheet instead of replaying every record), `close` (this layer and above), `pop`, `clear`. All are pure functions in the codec, pinned by a session-history model in `sheets.test.ts`.
- **Unsaved-changes protection.** A layer has a guard slot (`useSheetGuard`). The admin plugs in the record pages' leave guard (`SheetGuard when={dirty}` or `useSheetRecordGuard(record.guard)`): Esc, ×, the scrim and `useCloseSheet()` ask first; Back, in-app links and reload are covered by the same history sentinel the record pages use; a confirmed close drops the sentinel before writing the stack, so Back never gains a dead step. `close({ discard: true })` after a save or an explicit «انصراف».
- **The stacked «Back»** (`SheetBackButton`): the top layer of a stack offers a way down to the layer below, in the header's start corner (RTL-aware arrow).
- **View memory per record** (`useSheetScrollMemory`, `useSheetViewState`): scroll offset and small UI state (a tab) are kept per `<sheet>~<entity>` for the tab's session, so a stack restored by Back, Forward or a reload comes back where it was.
- **Prev / next sequences**: a list publishes its order (`usePublishSequence`), the content reads `useNeighbours()` and steps with `useOpen()(…, { mode: "replace" })`.
- **A sheet is always closable by touch.** On a phone it covers the screen: no backdrop to tap, no Esc. The shell draws a corner × by default. Turn it off (`withCloseButton: false`) only when the content's own header has a ×, and put `<SheetCloseFallback />` in any state drawn before that header. `SheetFrame` and `SheetLoading` already include it.
- **`SheetFrame`**: the standard content chrome (header with Back and title, a scroll-remembering body, a pinned footer) for content that used the convenience `<Sheet title footer>`.

**The rule.** A record or a sub-task view is a URL sheet. A confirmation, a small menu, a picker's popup or the nav drawer is not: those stay local overlays (`OverlayTarget` / plain `open`).

## API

```ts
// apps/<panel>/src/lib/sheets/index.ts
export const { defineSheet, useSheetStack, useSheetNavigation, useCloseSheet, useIsTopSheet,
    useStackedSheetRoot, StackedSheet, StackedDetailSheet, SheetLink } = createSheetSystem<SheetId>({ useStackStore });
```

| Piece | What it does |
|---|---|
| `defineSheet({ id, params, load, exportName, scope?, shell? })` | Declares a sheet. `shell` is `StackedSheet` options (`size`, `width`, `withCloseButton`, `className`, `initialFocus`, …) or a Shell component. Returns `{ id, scope, params, entry, href, useSheet, useOpen, useParams, usePublishSequence, useNeighbours, Host, load }`. |
| `sheet.useSheet()` | Page-level controller: `isOpen`, `params`, `depth`, `open(params)` (fresh stack), `close()`, `prefetch()`. |
| `sheet.useOpen()` | Layer-aware opener: `(params, { mode: "open" \| "push" \| "replace" })`. |
| `sheet.entry(params)` / `sheet.href(params)` | The `?sheets=` segment (for `routes.x.generate(…, { sheets: [entry] })`) and a query-only href. |
| `useSheetNavigation()` | `open` / `push` / `replace` / `close` / `pop` / `clear` / `href` for any entry. |
| `useCloseSheet()` | The enclosing layer's guarded close (`{ discard: true }` skips the question). |
| `useSheetGuard(api)` | Register an unsaved-changes guard with the layer. |
| `SheetLink` | A real `<a>` that stacks a sheet on a plain click (middle-click opens a tab). |
| `SheetFrame`, `SheetBackButton`, `SheetLoading`, `SheetNotFound` | Content chrome and states. |
| `useSheetScrollMemory`, `useSheetViewState` | Per-record scroll and UI memory. |

Focus and a11y come from Base UI's dialog (focus trap, `aria-modal`, the title as the label, focus returned to the opener, or to the layer below when a stacked layer closes); content that mounts after a cold chunk load focuses its first field itself. Motion honours `prefers-reduced-motion` in the sheet primitive (opacity only, no slide); sides are logical (`end` docks to the left in RTL) and so is the peek.
