# `ProductPicker`

The admin's one product picker. Every screen that picks products uses it: the product page's grouped members, upsells and cross-sells, coupons (include / exclude), the coupon test cart, bulk deals, a collection's hand-picked items, a new order's lines and an order's added items. No other combobox backs a product list.

```tsx
/** A set of products (ticked in the panel, listed under the field). */
<ProductPicker value={ids} onChange={setIds} placeholder={t("addProduct")} />

/** Order matters: the list under the field is drag-and-drop. */
<ProductPicker value={ids} onChange={setIds} display="sortable" unavailable={(p) => (p.id === self ? t("self") : null)} />

/** The host shows the selection itself (with quantities): keep the full row on pick. */
<ProductPicker value={ids} onChange={setIds} display="none" onPickProduct={(product) => addLine(product)} />

/** Order lines: each pick is handed over, a variable product opens its versions first. */
<ProductPicker mode="add" variations onAdd={({ product, variation }) => addLine(product, variation)} added={counts} />
```

## Search

`GET /api/v1/admin/products/picker` (`apps/api` `#services/catalog/product_picker`): Persian-aware (Arabic yeh / kaf, Persian / Arabic digits, ZWNJ, diacritics fold the same way as `@raayti/links`), every word must match the names (fa + en), SKU / GTIN, versions' codes, brands or categories, and the query without spaces also matches a name. Ranked: exact code, code prefix, name prefix, name-word prefix, name contains, code contains, the rest; ties go to published, in stock, best-selling, shorter names. With no match, words of four letters or more retry one typo away (`meta.fuzzy`). An empty query lists this browser's recent picks, then best-sellers.

The panel debounces typing (150 ms), aborts superseded requests, caches each query + filter set, keeps the previous rows dimmed while the next answer loads, loads the next page on scroll (or when the highlight nears the end), and highlights the matched words with the same folding (`highlightRanges`).

## Layout never shifts

- The trigger is one 36px row; the panel lazy-loads behind a placeholder of its own frame.
- The popover box is fixed (36rem wide, a height that does not depend on content); the phone sheet is a fixed 88dvh.
- Every list row is 64px: two-line names, skeletons, versions and the selected list alike. Selected ids that are still loading render as same-height skeletons; a deleted product keeps its row.

## Keyboard

↑ ↓ move, Enter picks (toggles in multi-select), the forward arrow opens a product's versions in add mode, Esc goes back from versions or closes, `Mod+Enter` is Done. Hints are drawn with `Kbd`.

## Parts

| File | What |
| --- | --- |
| `product-picker.tsx` | the field: trigger, popover / sheet host, selected list |
| `picker-panel.tsx` | the panel (lazy): Base UI `Combobox` inline, filters, recents, results, versions step |
| `panel-frame.tsx` | the fixed frame, footer and lazy placeholder |
| `product-row.tsx` | row visuals (thumbnail, highlighted name, facts, price, stock, skeleton) |
| `selected-products.tsx` | the selected list (static or drag-and-drop) |
| `#/lib/products/product-picker` | pure model: row adapters, query, highlight ranges, recents |
| `#/lib/queries/product-picker` | search (infinite, debounced, abortable), batched id rows, versions |
