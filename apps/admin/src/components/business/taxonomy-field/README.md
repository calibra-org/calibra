# `TaxonomyField`

Tier-4 business primitive. The one way the admin assigns categories, brands and tags (and customer tags) to a record.

```tsx
<CategoryField label={t("categories")} value={ids} onChange={setIds} />
<BrandField label={t("brand")} mode="single" value={brandId} onChange={setBrandId} />
<TagField label={t("tags")} value={tagIds} onChange={setTagIds} />
<CategoryField label={t("categories")} value={ids} onChange={setIds} emptyMeansAll creatable={false} />
```

Each field is a labelled chip row: a count and «پاک کردن همه» in the header (from two values), chips that show their path («کامپیوتر › شبکه ›» muted, «مودم» emphasised) or logo, link to the term's detail sheet (`?sheets=taxonomy.detail~category:12`, opened in place) and reveal a × on hover or focus. The add button opens a `TaxonomyPicker`. Empty fields show a helper line; names that are still loading show skeleton chips; a polite live region says what was added or removed.

| Prop | |
|---|---|
| `label` | Visible label. `labelHidden` keeps it for screen readers when the card already names the field. |
| `value` / `onChange` | Ids (numbers for `CategoryField` / `BrandField` / `TagField`). `mode="single"` takes `number \| null`. Bind to react-hook-form with a `Controller`. |
| `emptyHint` / `emptyMeansAll` | The empty line: the kind's helper by default, «خالی یعنی همهٔ …» for rule-like values, `null` for none. |
| `linkToSheet` | Default `true`. Turn it off inside a modal dialog or sheet. |
| `creatable` | Default `true` when the source can create (inline `POST categories|brands|tags`). |
| `addLabel`, `showPath`, `disabled`, `id` | |

Keyboard: the arrows walk the chips (RTL-aware), Home / End jump, Backspace / Delete remove the focused chip and move focus to its neighbour (or the add button). In the picker, ↑ / ↓ / Enter / Escape (Base UI Combobox). Tags take free entry: Enter or a comma adds what was typed, a pasted list adds every name (existing tags are matched by their folded name, the rest are created).

## Pieces

- `taxonomy-model.ts`: the pure core (tree index, paths, subtree, browse orders, Persian-aware search through parents via `@raayti/links`, free-entry tokens, the chip keyboard). Tested in `taxonomy-model.test.ts`.
- `TaxonomyPicker`: the popup alone, for a host with its own trigger: `CategoryFilter` (single, «همهٔ دسته‌ها» row) and the category inspector's parent picker (single, «بدون والد», its own subtree excluded). Many choices get a start checkbox, one choice an end check.
- `TaxonomySource`: `{ kind, nodes, isPending, create?, sheetKind? }`. `useCategorySource` / `useBrandSource` / `useTagSource` read the shop's terms in the main language; a host can build one from rows it holds (customer tags, the workbench's own categories).

The API stores no order and no primary category for a product's categories, so the field keeps the value's order and offers neither.
