# `EmptyState`

Tier-3 empty-state. The canonical "settled with zero rows" body. Used by DataGrid empty kinds, picker popups when search returns nothing, dashboard widgets with no data.

```tsx
<EmptyState icon={Inbox} title={t("orders.empty.title")} description={t("orders.empty.body")} action={<Button size="sm">{t("orders.create")}</Button>} />
```

Icon argument is `ComponentType<SVGProps<SVGSVGElement>>` so any icon from `#/icons` plugs straight in.

Quiet by design (spec `apps/admin/docs/design-system.md` §6.6): a 20px muted icon (no tinted disc), an optional `text-body` title, one line of `text-ui` copy, and at most one action — `secondary` `sm`, never primary (`raayti/no-primary-in-chrome` scopes this folder). Leave the action out when the page header already offers it. No border; `dropZone` adds the dashed `border-input` frame (at most 160px tall) for media and import drop targets.
