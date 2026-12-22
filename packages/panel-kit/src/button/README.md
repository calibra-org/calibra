# `Button`

Tier-2 UI primitive. Canonical clickable affordance for the admin. **Every action that fires a callback or navigates uses this primitive** — no inline `<button>` tags in views.

## API

| Export | Purpose |
|---|---|
| `Button` (alias of `ButtonRoot`) | The 90% API: variant + tone + size + `isLoading` + `render`. |
| `ButtonRoot` | Identical to `Button` — exported for symmetry with other compound primitives. |
| `IconButton` | Square icon-only button with required `aria-label`. |
| `ToggleButton` | Binary on/off button with `pressed` / `onPressedChange`. |
| `buttonVariants` | Raw `tv()` slot — re-use to style something that needs to look like a button without being one. |

## Variants

The action hierarchy is the design-system spec's (`apps/admin/docs/design-system.md` §5): **one primary per view**, the top bar holds none, and a bare `<Button>` is `secondary`.

| `variant` | `tone="default"` | `tone="success" / "warning" / "danger"` |
|---|---|---|
| `primary` (opt-in) | the brand fill — the view's one main action, a dialog's confirm. Disabled, it renders as secondary | semantic tone fill (`danger` = a destructive confirm) |
| `secondary` (**default**) | subtle neutral fill | tone text on the neutral fill |
| `outline` | hairline outline, transparent | tone-coloured outline + tone text |
| `ghost` | transparent + hover fill | tone text + tone-tinted hover |
| `link` | `text-link` underline | tone-coloured underline |
| `destructive` | the danger fill (`primary` + `danger`) | — |
| `default` | **deprecated** alias of `primary` (one release) | — |

Sizes: `xs` (24px) / `sm` (28px — top bar, page header, toolbars) / `md` (32px, default — forms, dialog footers) / `lg` (36px — signed-out pages only) / `icon` (32) / `icon-sm` (28) / `icon-xs` (24). A coarse pointer moves each up one step. The rendered element carries `data-variant` (the rank) for the dev-only `PrimaryActionAudit`.

`IconButton` defaults to `ghost`. `ToggleButton` is the pressed / selected control (`bg-selected`), never a primary.

## Loading state

`isLoading` keeps the rendered width (children stay in the DOM but become `invisible`), overlays a centred `<Spinner />`, sets `aria-busy`, and disables pointer events. Use it for the button that triggers an async mutation — no parent loading shell needed.

```tsx
<Button variant="outline" tone="danger" isLoading={cancelOrder.isPending} onClick={() => cancelOrder.mutate(orderId)}>
    {t("orders.cancel")}
</Button>
```

## Unavailable: say why

`disabledReason` makes the button unavailable **and** explains it: a tooltip on hover, on keyboard focus and on tap. Pass the reason or nothing; there is no separate `disabled` to repeat.

```tsx
<Button variant="primary" type="submit" isLoading={create.isPending} disabledReason={nameMissing ? t("enterName") : undefined}>
    {t("create")}
</Button>
```

- The button carries `aria-disabled="true"` instead of the native attribute (a native disabled button gets no pointer events and no focus). Clicks, Enter / Space and form submission are blocked, including Enter in one of the form's fields. A `form.requestSubmit()` in your own code is not a click: guard it yourself.
- It looks exactly like a disabled button and answers no hover. It drops `render`: an unavailable link is a plain button.
- Assistive tech reads the reason through `aria-describedby`. `IconButton` shows it under its label, in the same tooltip.
- `isLoading` wins: a busy button shows no reason.
- Always pass the prop (`disabledReason={reason}` with an empty reason when available) rather than spreading it conditionally: the button then keeps its element, and its focus, as the reason comes and goes.
- Plain `disabled` is only for a request in flight and a self-evident end (previous / next, zoom limits). `raayti/disabled-says-why` enforces this in `apps/admin`.

## Accessibility

- Default `type="button"` — never accidentally submits a form. With `render` the rendered element controls its own `type`.
- `disabled` and `isLoading` both set the native `disabled` attribute, so keyboard activation + pointer events are blocked.
- `IconButton` requires `aria-label` at the type level — screen readers depend on it.
- `ToggleButton` sets `aria-pressed` and a `data-state="on" | "off"` attribute for downstream styling.

## Keyboard

| Key | Action |
|---|---|
| Space / Enter | Activate the button. |
| Tab | Move focus on / off (standard tab order). |
