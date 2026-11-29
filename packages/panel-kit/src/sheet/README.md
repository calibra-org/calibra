# `Sheet`

Tier-2 edge-anchored modal primitive. Built on Base UI's `Dialog` — there's no swipe / drag dismissal; the sheet closes via Esc, backdrop click, or explicit Close. Visual language is heavier than `Dialog` (full-bleed edges, larger close button, `bg-dialog`) so the sheet reads as a workspace column rather than a floating card.

## API

**Convenience (the 90% case):**

```tsx
<Sheet
    open={open}
    onOpenChange={setOpen}
    side="end"
    title={t("orders.editOrder")}
    description={t("orders.editOrderSubtitle")}
    footer={<Button onClick={save} isLoading={save.isPending}>{t("common.save")}</Button>}
    isLoading={query.isPending}
>
    <OrderEditForm orderId={id} />
</Sheet>
```

**Compound (escape hatch):**

```tsx
<SheetRoot open={open} onOpenChange={setOpen}>
    <SheetContent side="start">
        <SheetHeader>
            <SheetTitle>…</SheetTitle>
        </SheetHeader>
        <SheetBody>…</SheetBody>
        <SheetFooter>…</SheetFooter>
    </SheetContent>
</SheetRoot>
```

## Sides

| `side` | Anchor | RTL behaviour |
|---|---|---|
| `start` | inline-start edge | flips to physical right under RTL |
| `end` (default, both convenience and compound) | inline-end edge | flips to physical left under RTL |
| `top` / `bottom` | viewport top / bottom | unchanged under RTL |

Aliases `left` / `right` accepted for shadcn-compat call sites — they normalise to `start` / `end`.

## Loading state

The convenience wrapper takes `isLoading`. While true, `SheetBody` swaps its contents for a `Skeleton` block (three text lines + one tall shimmer block sized to typical card content). Header + footer keep rendering so the slide-in animation doesn't flash to empty.

## Sizes

`size` sets the max inline size of `start` / `end` sheets: `sm` 20rem · `md` 24rem · `lg` 28rem (default) · `xl` 32rem · `full` (no cap). `width` takes any CSS length when no preset fits. `SHEET_SIZE_WIDTH` exports the scale for width math. A `className` such as `sm:max-w-xl` still wins via tailwind-merge.

## Don't nest `SheetContent` inside `<Sheet>`

The convenience `Sheet` renders its own `SheetContent`. Putting another `SheetContent` in its children mounts a second portal + backdrop + popup — the sheet appears to "open twice". A dev-only `console.error` flags it; use the compound parts when you need a custom content tree.

## Stacking, peek and exit

- Controlled roots freeze their children while closing, so clearing the selected record in the same render you close the sheet still slides out the old content.
- The popup's resting translate reads `--sheet-peek` (default `0px`): a sheet-stack host sets it on buried layers so they peek out from under the top layer. Enter / exit transforms override it; the sign flips under RTL.
- `stackIndex` adds to the overlay z-layer so sibling sheets in a stack paint in stack order regardless of mount order.
- A `Dialog` / `AlertDialog` opened inside a sheet still renders its own backdrop (Base UI skips nested backdrops by default).

## Notes

- Anchored using logical CSS properties (`inset-y-0 end-0`, `[border-inline-start-width:1px]`) so RTL flips correctly without per-direction code.
- Backdrop is the flat `bg-overlay` scrim (no blur) on the `--z-overlay` layer; `backdropClassName` customises it.
- Slide is 200ms (`--duration-regular`) on `ease-out`; `prefers-reduced-motion` disables it.
- Close button is shared with `Dialog` (muted icon, `ring-[3px]`, no ring-offset halo) and labelled from the `PanelKit.close` catalog key; `closeLabel` overrides.
- The header reserves an inline-end gutter while the close button is shown, so long titles wrap before the ×.

## Opening for a target

A sheet that opens for a target (a row, a request) mounts through `OverlayTarget` so it keeps its content through the exit animation and re-seeds per opening. See [`dialog/README.md`](../dialog/README.md#opening-for-a-target-overlaytarget).
