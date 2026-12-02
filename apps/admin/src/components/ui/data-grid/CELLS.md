# `DataGrid` cell family

Preset cell renderers that wrap `#/lib/format` so view-level `columns.tsx` files stop reinventing the formatter boilerplate. Every cell normalises `null` / `undefined` to a thin em-dash (`—`) so empty cells read as "not provided" instead of vanishing into row whitespace.

## Cells

| Component | Wraps |
|---|---|
| `DataGridCellText` | text + optional truncation |
| `DataGridCellMoney` | `formatMoney` (Toman default, Rial via `display="IRR"`) |
| `DataGridCellDate` | `formatDate` (Jalali under `fa`, Gregorian under `en`) |
| `DataGridCellDateTime` | `formatDateTime` |
| `DataGridCellNumber` | `formatNumber` |
| `DataGridCellPercent` | `formatPercent` |
| `DataGridCellStatus` | `<Badge variant="secondary" tone={…} dot>` |
| `DataGridCellImage` | lazy-loaded thumbnail with size-locked fallback |

## Line count and row height

Every preset cell above is **one line**. A cell that stacks a primary line over a muted second line is **two lines**, and its column says so, which sets the height of every row in the table (spec §4.6, `tableRowLines` in `types.ts`):

| Cell kind | Lines | Column flag |
|---|---|---|
| Text, money, number, percent, date, status pill, switch, thumbnail, row actions | 1 | none |
| Name + SKU / contact / address, price + struck-through old price, start + end date, count + progress bar, method + payment pill | 2 | `meta: { lines: 2 }` (data grid) or `lines: 2` (simple `DataTable`) |

- One-line tables are 44px at cozy; a table with any visible two-line column is 56px for **every** row (36 / 48 at compact, 52 / 64 at comfortable).
- Inside a cell, `text-ui` runs on an 18px line and `text-meta` on 16px, so a stack is 34px and centres in the row. Don't add `leading-*` or top alignment to a cell; write the stack as `flex flex-col` with the second line `text-meta text-muted-foreground`.
- Numbers, money and dates are `tabular-nums`. A struck-through old price is `text-muted-foreground line-through`, never `text-faint`.
- Three lines never fit: fold the third fact into one of the two lines (as the coupon usage cell does with its 7-day count) or give it its own column.

## Usage

```tsx
import {
    DataGridCellDate,
    DataGridCellMoney,
    DataGridCellStatus,
    DataGridCellText,
} from "#/components/ui/data-grid/cells";

const columns: ColumnDef<Order>[] = [
    { accessorKey: "number",     cell: ({ row }) => <DataGridCellText value={row.original.number} /> },
    { accessorKey: "totalMinor", cell: ({ row }) => <DataGridCellMoney value={row.original.totalMinor} locale={locale} /> },
    { accessorKey: "createdAt",  cell: ({ row }) => <DataGridCellDate value={row.original.createdAt} locale={locale} /> },
    {
        accessorKey: "status",
        cell: ({ row }) => (
            <DataGridCellStatus tone={statusToTone(row.original.status)}>
                {t(`status.${row.original.status}`)}
            </DataGridCellStatus>
        ),
    },
];
```

## The `DataGrid.Cell.*` namespace

The original prompt 04 spec calls for `<DataGrid.Cell.Money …>` — that namespace lands once the data-grid root component re-exports the cell module under a namespace. For now consumers import the flat `DataGridCell*` names; the namespace shape is purely cosmetic and the canonical import path stays at `#/components/ui/data-grid/cells`.

## Migrating existing `columns.tsx`

Each list view's `columns.tsx` swaps inline formatter calls for the matching cell:

| Before | After |
|---|---|
| `cell: ({ row }) => <span>{formatMoney(row.original.totalMinor, locale)}</span>` | `cell: ({ row }) => <DataGridCellMoney value={row.original.totalMinor} locale={locale} />` |
| `cell: ({ row }) => <span>{formatDate(row.original.createdAt, locale)}</span>` | `cell: ({ row }) => <DataGridCellDate value={row.original.createdAt} locale={locale} />` |
| `cell: ({ row }) => <StatusBadge tone="success">…</StatusBadge>` | `cell: ({ row }) => <DataGridCellStatus tone="success">…</DataGridCellStatus>` |

The bulk migration is mechanical and lands in a follow-up sweep.
