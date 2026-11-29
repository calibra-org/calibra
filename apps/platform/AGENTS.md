<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Overlays driven by a target

A dialog, sheet, alert or confirm that opens for *something* (a row being edited or deleted, a request, `"new"`) MUST mount through `OverlayTarget` from `@calibra/panel-kit`. Never write `{target ? <XDialog open … /> : null}`, never drive `open={target !== null}` while the content reads `target?.name`, and never put a `key` on an overlay root (or a wrapper around it) computed from live state.

```tsx
<OverlayTarget target={editing} identity={(row) => row.id}>
    {(row, { open }) => <TaxClassDialog open={open} taxClass={row} onClose={() => setEditing(null)} />}
</OverlayTarget>
```

It renders nothing before the first open, keeps the overlay mounted with the last target while it animates out, remounts once per opening so forms re-seed, and (with `identity`) remounts when another target is swapped in while open. It owns the React key and derives it only from the frozen target, so a param or state that clears on close can never remount the root mid-exit. Plain boolean overlays (`open={helpOpen}`) stay as they are. The URL-synced `?sheets=` stack has its own frozen layer and does not need it.

## Ordering is drag and drop

Any setting that controls display order is set by dragging rows via `<SortableList>` (`#/components/ui/sortable-list`, a console-local mirror of the admin primitive — never import admin components), persisted with `useSortableOrder` (`#/lib/queries/use-sortable-order`: optimistic, settle-then-persist, rollback) feeding a `POST …/reorder` mutation. **Never** a numeric "order" / «ترتیب» field. Keep the DB column; drop the field from forms.

## Lists and count tabs never shift

- **List queries use `useListQuery`** (`#/lib/queries/list-query`) instead of `useQuery` — every list, table or chart whose key changes with tab / filter / sort / page / search / range. It bakes in keep-previous-data, so a switch keeps the old rows (and `meta.tab_counts`) on screen while the next page loads; dim them with `isPlaceholderData`. Skeleton rows only on the very first load (`isPending`). Lists that belong to one shop pass `scope: id` so another shop's rows are never borrowed. Never use it for single-record / detail queries or settings.
- **Count tabs go through `TabStrip`**, whose badges are panel-kit's `TabCount` + `useStableCounts`: the slot is always rendered (muted placeholder until known), counts are remembered across refetches, and every tab keeps one weight and padding. **Never conditionally render a count badge** (`count !== undefined && …`) — use `TabCount` for any other count chip. `TabStrip.test.tsx` guards this.
