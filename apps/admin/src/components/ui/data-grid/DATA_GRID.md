# Data-grid list pages

Every list page in `apps/admin` shares the same skeleton — header + status tabs + toolbar + table + bulk-action bar — so an operator that learns one list reads the next without re-orienting. This file is the source of truth for the toolbar piece. For the per-row table itself see `data-table.tsx`; for detail / editor screens see `../sections/DETAIL_PAGE.md`.

## Skeleton

```
┌─────────────────────────────────────────────────────────────────────┐
│ Title                                              [actions...]     │  ← PageHeader
│ Subtitle                                                            │
├─────────────────────────────────────────────────────────────────────┤
│ [Tab1] [Tab2] [Tab3]                                                │  ← Status tabs
├─────────────────────────────────────────────────────────────────────┤
│ [Search...]  [Facet1▾] [Facet2▾] [Toggle1] [Toggle2]      [نمایش ↻] │  ← DataGridToolbar
│ [chip×] [chip×] [chip×]  پاک‌سازی همه                                │
├─────────────────────────────────────────────────────────────────────┤
│ ┌─────────────────────────────────────────────────────────────────┐ │
│ │ ☐  Col1   Col2   Col3   …                            Actions    │ │  ← DataTable
│ │ ☐  …                                                           │ │
│ └─────────────────────────────────────────────────────────────────┘ │
├─────────────────────────────────────────────────────────────────────┤
│ {N} selected · Activate · Disable · …  · Clear selection            │  ← Bulk bar (appears on selection)
└─────────────────────────────────────────────────────────────────────┘
```

## Primitives (low-level)

These already exist under `apps/admin/src/components/ui/data-grid/` and rarely need wiring directly:

- `DataTable` — the table itself (sticky columns, drag-and-drop reorder, density, pagination).
- `DataTableToolbar` — search input + facet chips + toggle chips + clear-all + refresh + a `rightSlot` for the view-options button.
- `DataTableViewOptions` — popover with column visibility checkboxes and density radio.
- `ActiveFilterChips` — the chip row that shows currently-applied filters with a × on each.
- `DataTableBulkBar` — slide-in footer that appears when `selectedIds.size > 0`.
- `useDataTable` — hook that owns the URL-synced filter / pagination / selection state.

## Abstraction (high-level)

`DataGridToolbar` bundles the three toolbar pieces into one component so each list page passes its state once instead of re-wiring the same labels + computed flags. Use this for every new list — don't compose the primitives by hand unless you have a reason a wrapper can't satisfy.

```tsx
import {
    DataGridToolbar,
    buildDataGridToolbarLabels,
} from "#/components/ui/data-grid";

<DataGridToolbar
    q={tableState.q}
    onQChange={tableState.setQ}
    facets={facets}
    facetValues={tableState.facetValues}
    onFacetValuesChange={tableState.setFacetValues}
    toggles={toggles}
    toggleValues={tableState.toggleValues}
    onToggleChange={tableState.setToggleValue}
    columns={columnVisibilityItems}
    columnVisibility={tableState.columnVisibility}
    onColumnVisibilityChange={tableState.setColumnVisibility}
    density={tableState.density}
    onDensityChange={tableState.setDensity}
    onRefresh={() => refetch()}
    labels={buildDataGridToolbarLabels(t, t("search"))}
/>
```

`buildDataGridToolbarLabels(t, searchPlaceholder)` pulls the standard label set from a flat namespace by convention — every list page must register these keys:

| Key                             | Persian       | English      |
|---------------------------------|---------------|--------------|
| `refresh`                       | بازخوانی      | Refresh      |
| `toolbar.clearAll`              | پاک‌سازی همه  | Clear all    |
| `toolbar.clearFilter`           | حذف           | Remove       |
| `toolbar.viewOptions`           | **نمایش**     | **View**     |
| `toolbar.columns`               | ستون‌ها       | Columns      |
| `toolbar.density`               | تراکم         | Density      |
| `toolbar.densityComfortable`    | گسترده        | Comfortable  |
| `toolbar.densityCozy`           | متوسط         | Cozy         |
| `toolbar.densityCompact`        | فشرده         | Compact      |
| `bulk.selectedCount`            | {count} مورد… | {count} selected |

**The view-options trigger is always "نمایش" / "View"** — not "تنظیمات نما" or "View options" or any other variant. Other list pages have used the short form for months; new lists must match.

## What the abstraction takes off your plate

| Concern                                                | Handled inside `DataGridToolbar` |
|--------------------------------------------------------|:--------------------------------:|
| Computing `hasActiveFilters` from facets + toggles     |                ✓                |
| Deriving active-filter chips from facet defs + values  |                ✓                |
| `Clear all` wiring (clears q + every facet + toggle)   |                ✓                |
| Rendering the chip strip below the toolbar             |                ✓                |
| Wiring the view-options popover with consistent labels |                ✓                |

Per-list responsibility: build the facet defs (with localized labels), build the column visibility map, hand the state in.

## Adopting in a new list

1. Add the standard toolbar keys to your `[Entity]` namespace in both `messages/fa.json` and `messages/en.json` — match the table above. Use **"نمایش" / "View"** for `toolbar.viewOptions`.
2. Build your `facets: FacetedFilterDef[]` and `toggles: ToggleFilterDef[]`.
3. Build your `columnVisibilityItems: ColumnVisibilityItem[]`.
4. Render `<DataGridToolbar>` inside the table's `toolbar` prop:

```tsx
<DataTable
    ...
    toolbar={
        <DataGridToolbar
            q={tableState.q}
            onQChange={tableState.setQ}
            ...
        />
    }
/>
```

That's it. Don't reach for the lower-level primitives unless you genuinely need to (e.g. an "Export" button outside the right slot — pass it as `leadingRightSlot`).

## When to drop down to the primitives

The wrapper is intentionally narrow. Drop to `DataTableToolbar` / `DataTableViewOptions` / `ActiveFilterChips` directly when you need:

- A toolbar without a view-options button (rare).
- A toolbar that renders bulk-actions inline instead of in the floating bar (e.g. a fixed-selection workflow).
- A facet that takes a custom popover content instead of the standard option list.

In every other case use `DataGridToolbar`.

## Async multi-selects: use `MultiCombobox`

Anywhere a form needs "pick one or more entities from a remote search" — product / category / brand pickers, customer search on the test-runner, email allow-list with autocomplete, future tag pickers — reach for `MultiCombobox` from `components/ui/combobox.tsx`. It's built on Base UI's `Combobox` parts, so the popup:

- Floats above any Sheet / Dialog the trigger sits in (via `Combobox.Portal`).
- Runs collision detection with 16px viewport padding (the popup flips / shifts to stay on-screen even when the trigger sits at the inline edge of a sheet).
- Truncates long item text via `min-w-0 truncate` so a 200-char product name doesn't blow the popup out horizontally.
- Caps the scroll list at `min(15rem, 60vh)` so it doesn't run off the bottom on short viewports.

The thin `EntityPicker` under `components/shared/` is a back-compat shim for the legacy coupons pickers. New consumers should target `MultiCombobox` directly.


## Moving columns

Dragging a header's grip moves the **whole column** — header and every body cell — not just the heading. Every `<th>` / `<td>` carries `data-col="<id>"`, and `column-motion.ts` writes one rule per column into the grid's own `<style>` element, so a drag costs a style recalc per pointer move and **zero React renders** (body rows are never reconciled mid-drag). On drop the new order renders once and the columns glide from where they were to where they landed (FLIP).

- Only visible, unpinned columns move; pinned clusters (`stickyColumns`) stay put and the dragged column slides under them.
- Keyboard: focus a header control and press `Alt+Shift+←/→` (physical, so RTL-correct) or `Alt+Shift+Home/End` (reading order). Each move is announced in a polite live region.
- All positions are physical `getBoundingClientRect()` pixels relative to a wrapper that scrolls with the table, so the same arithmetic holds under `dir="rtl"` and while auto-scroll moves the table under the pointer.
- Custom header renderers keep pointer dragging by rendering `DataTableColumnHeader` (it hosts the grip). Keyboard moves work on any focusable control inside the header.

## Persisted layout

`useColumnState({ id, defaultColumnVisibility, defaultDensity, defaultPinning })` keeps one `TableLayout` (`order`, `widths`, `visible`, `pinStart`, `pinEnd`, `density`) under a single key, `admin.dataTable.<id>.layout`. The first load on a browser that still holds the legacy per-concern keys (`.cols`, `.order`, `.sizing`, `.density`) folds them in and deletes them.

- **Never trust stored ids.** `table-layout.ts` reconciles on every read: unknown ids drop, a new column slots in right after the column it follows in the definition, and a column pinned to both edges keeps its start pin.
- **Pinning defaults to the page.** `defaultPinning` is what `stickyColumns` used to hard-code; it applies until the operator pins or unpins a column, and again after a reset. Wire `stickyColumns={ui.columnPinning}`, `onColumnPinningChange={ui.setColumnPinning}` and the view menu's `pinnedIds={ui.pinnedIds}`.
- `setColumnOrder` accepts a subset (the view menu only lists hideable columns) and writes it back into the slots those ids already hold, so partial reorders never scramble the rest.

## Long pages render windowed

Pages over 60 rows (the 100-row page size) keep only the rows near the viewport in the DOM, with spacer rows standing in for the rest; rows are measured as they mount, so mixed heights scroll without jumps. The table gets `aria-rowcount` and each row `aria-rowindex`. The focused row stays mounted when scrolled away, and `j` / `k` scroll an unmounted row into the window before focusing it. Windowing keeps an open sub-row or row override mounted — those rows change height as the operator works. `expandedRowId` without a `renderSubComponent` marks the row as open in a sheet instead (`bg-selected`, `aria-current`, `data-row-id` for focus return) and `e` still toggles it: the products quick edit and the review sheet work this way. Scroll ticks reuse the rendered row elements; any table render (selection, data, columns) invalidates them.

## Empty, reloading and truncated

- **Empty under filters** names every active filter as a removable chip (`activeFilterChips={buildFilterChips({ q, facets, facetValues, toggles, … })}` — the same state the toolbar takes) and leads with "Clear filters". With no filters, `emptyAction` (e.g. "Add product") leads.
- **Reloading a view** (`isRefetching`, typically the query's `isPlaceholderData`) keeps the previous rows on screen, dims them after a beat and runs a slim bar under the headings — no skeleton swap, no reflow. `isLoading` stays the cold-load skeleton.
- **A cold load has the settled table's exact size.** The loading rows are real rows in the real columns (order, widths, pins, density), as many as the list held last time (`expected-rows.ts`, remembered in this browser per shop, address with its query, and table), else a full page. A list that was empty last time keeps its empty state's room, unseen, instead of flashing rows. `#/components/DataTable` does the same: pass `isLoading`, never swap the table for your own bars. The pager keeps its place with last time's numbers under a shimmer. Nothing to configure: don't pass widths or hand-write a table skeleton.
- **`viewKey`** (filters + sort + page) scrolls the body back to the top when it changes.
- **Truncated cell parts** (`truncate` / `data-truncate`) get their full text as a native tooltip on hover, only while they actually overflow — one delegated listener for the whole grid.

## Default sort

Every grid shows its order in the header from the first paint, including when the URL names no sort. A list reads it through `useListSort(tv.query.sort, tv.setSort, "<api list>")` (`#/lib/table-view`): `sort` is the URL's first entry, else the list's default from `lib/table-view/default-sorts.json` (marked `isDefault`, so the header offers no "clear sort"); `setSort` writes nothing to the URL when the choice is the default. The JSON is the admin's copy of the API view's `defaultSort`, and an API spec fails when they drift (the decision table is in `apps/api/app/lib/table_view/README.md`).

- **Sortable means the server can sort it.** A sortable header's `columnId` is an orderable field of the list's TableView (`created_at`, `regular_price`, …); a column the server can't order (a computed or joined value, a mixed-unit value) gets a plain string header or `canSort={false}`, never a client-side sort of one page.
- **The default column is visible by default.** Hiding it hides the arrow too; operators can bring it back from «نمایش».
- **Simple tables** (`#/components/DataTable`) have no sort controls: pass `sort={{ column, direction: defaultSortFor(key).dir }}` and the header shows the arrow and `aria-sort` as plain text.
