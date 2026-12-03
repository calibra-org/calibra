# `Select`

Tier-2 single-select dropdown. Wraps Base UI's `Select` parts (Root / Trigger / Value / Content / Item / Icon / ItemIndicator).

```tsx
<Select value={status} onValueChange={setStatus}>
    <SelectTrigger loading={isFetching}>
        <SelectValue placeholder={t("placeholder")} />
    </SelectTrigger>
    <SelectContent>
        <SelectItem value="draft">{t("status.draft")}</SelectItem>
        <SelectItem value="published">{t("status.published")}</SelectItem>
    </SelectContent>
</Select>
```

The chosen option shows a check at the inline END and a `font-medium` label (the panel-wide rule, see [`menu-item`](../menu-item/README.md)); no option shows a dot. The trigger ends in `MenuTriggerChevron`, which turns over while open, and takes the focus edge and halo while open. The popup is never narrower than the trigger (or 9rem) and grows with its longest option up to 24rem.

`SelectTrigger` accepts `loading={true}` to swap the chevron for a `<Spinner />` — use it while the parent's options are being fetched.

When the options come from an async search (typing → server filter), reach for `Combobox` instead — `Select` is for fixed enum-shaped lists.

## Groups

`SelectGroup` + `SelectGroupLabel` group related options under an accessible heading; `SelectSeparator` draws a hairline between groups.
