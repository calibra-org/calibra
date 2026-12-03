# Detail pages

This note is superseded. Every single-record page (`[id]` and `/new` routes) and the sheets and
dialogs that stand in for one follow [`apps/admin/docs/detail-pages.md`](../../../docs/detail-pages.md),
built from the shared kit in [`components/record/`](../record/index.ts):

- `RecordPage` (archetypes A "split" and B "single", centred, sticky header and aside) with
  `RecordHeader`, `RecordCard`, `Disclosure`, `Field` / `FieldGrid`, `SettingRow`, `KeyValueList`,
  `CopyField`, `RecordStats`, `NextStepCallout`, `RecordBanner`, `ActivityFeed`, `TaxonomyField` (business).
- `useRecordForm` + `RecordSaveButton`: one save from the header primary, ⌘S, «N تغییر ذخیره‌نشده»
  with a ghost «انصراف», and the leave guard on links, browser Back and tab close.
- `RecordPageSkeleton`, `RecordNotFound`, `RecordLoadError`, `ConflictDialog`.

`DetailPageShell`, `DraggableSectionGrid` and `SectionCard` (drag grips, collapse chevrons, per-user
card order) are retired on detail pages and are deleted once their last caller moves. The coupon
editor (`views/coupons/detail/coupon-editor.tsx`) is the reference implementation.
