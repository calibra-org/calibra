# `Dialog`

Tier-2 modal primitive. Centred, over a dimmed scrim (no backdrop blur — it re-rasterises the page on every repaint), focus-trapped. Built on Base UI's `Dialog`.

## API

**Convenience (the 90% case):**

```tsx
<Dialog
    open={open}
    onOpenChange={setOpen}
    title={t("products.deleteTitle")}
    description={t("products.deleteBody", { name })}
    footer={
        <>
            <Button variant="outline" onClick={() => setOpen(false)}>{t("common.cancel")}</Button>
            <Button tone="danger" isLoading={remove.isPending} onClick={confirm}>{t("common.delete")}</Button>
        </>
    }
>
    {t("products.deleteWarning")}
</Dialog>
```

**Compound (escape hatch):**

```tsx
<DialogRoot open={open} onOpenChange={setOpen}>
    <DialogContent size="lg">
        <DialogHeader>
            <DialogTitle>…</DialogTitle>
            <DialogDescription>…</DialogDescription>
        </DialogHeader>
        <DialogBody>…</DialogBody>
        <DialogFooter>…</DialogFooter>
    </DialogContent>
</DialogRoot>
```

## Sizes

| `size` | Max width |
|---|---|
| `sm` | 24rem (`max-w-sm`) |
| `md` (default) | 32rem (`max-w-lg`) |
| `lg` | 42rem (`max-w-2xl`) |
| `xl` | 56rem (`max-w-4xl`) |

## Loading state

The convenience wrapper takes `isLoading`. While true, `DialogBody` swaps for a `Skeleton` block — header + footer keep rendering so the open animation doesn't flash empty.

## Calendar-in-Dialog rule

Every date input flow in the admin opens the Calendar inside a `Dialog`, never inside a `Popover`. Owned by prompt 03 — see `DESIGN_SYSTEM.md` §3.8.

## Layout, motion and layering

- Centered with `inset-0 m-auto h-fit` and capped at `100dvh - 2.5rem`. The popup is a flex column; `DialogBody` is the part that scrolls when content is taller than the viewport, so header and footer stay visible.
- Enter rises from `-0.75rem` / 96% on the overlay curve (`--duration-overlay`, `ease-overlay`); exit is shorter (`-0.375rem` / 97%, `--duration-quick`). Motion uses the individual `translate` / `scale` properties, never `transform`.
- Backdrop is the mellow `bg-overlay` scrim with a 2px blur on the `--z-modal` layer (above sheets). Opened inside a sheet, the dialog still renders its own backdrop.
- The corner close button is shared with `Sheet`, localized via `PanelKit.close` (`closeLabel` overrides) and has no ring-offset halo in dark mode.
- `ConfirmDialog` locks while `isConfirming`: Cancel is disabled and Esc can't dismiss it.
