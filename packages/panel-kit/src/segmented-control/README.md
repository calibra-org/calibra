# `SegmentedControl` + `SegmentedControlItem`

Tier-2 pick-one control for a handful of mutually exclusive options shown side by side (a report's comparison mode, a list's grid / table view, a locale switch over field groups). Use `Tabs` instead when each option reveals its own panel and you want tab semantics.

```tsx
<SegmentedControl aria-label={t("interval.label")} value={interval} onValueChange={setInterval}>
    <SegmentedControlItem value="day">{t("interval.day")}</SegmentedControlItem>
    <SegmentedControlItem value="week">{t("interval.week")}</SegmentedControlItem>
    <SegmentedControlItem value="month">{t("interval.month")}</SegmentedControlItem>
</SegmentedControl>
```

- Radio-group semantics (Base UI `RadioGroup` + `Radio`): one tab stop, arrow keys move + select, mirrored under RTL via the app-level `DirectionProvider`.
- Focus shows a token ring (`ring-ring/50`) on keyboard focus only; no browser outline after a click.
- The selection is one sliding pill measured from the checked segment; before hydration the checked segment paints its own fill. Reduced motion drops the slide.
- Labels keep one weight in both states, so selecting never reflows the neighbours.
- `variant="primary"` puts a brand-coloured pill on a muted track (dashboard heatmap metric).
- `size="md"` (36px) sits beside `h-9` inputs; the default `sm` (32px) matches `h-8` toolbar controls.
- `disabledReason` on an item disables it and says why in a tooltip (hover, tap).
- Icon-only segments need an `aria-label` (and give them `px-0 aspect-square` via `className`).
