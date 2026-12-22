# `DropdownMenu`

Tier-2 menu primitive (Base UI `Menu`). Used for row-actions, app-bar menus, contextual options.

```tsx
<DropdownMenu>
    <DropdownMenuTrigger render={<IconButton aria-label={t("rowActions")}><MoreHorizontal /></IconButton>} />
    <DropdownMenuContent>
        <DropdownMenuItem onClick={edit}>{t("common.edit")}</DropdownMenuItem>
        <DropdownMenuItem onClick={duplicate}>{t("common.duplicate")}</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={remove} className="text-danger">{t("common.delete")}</DropdownMenuItem>
    </DropdownMenuContent>
</DropdownMenu>
```

`DropdownMenuLabel` is a plain `<div>` heading — Base UI's `Menu.GroupLabel` throws unless wrapped in `Menu.Group`. Wrap with `<DropdownMenuGroup>` + use `<Menu.GroupLabel>` directly when you need an a11y-grouped label.

Icons in menu items go through `#/icons` — never `lucide-react` directly.

## Full part list

| Part | Notes |
|---|---|
| `DropdownMenuContent` | `align` / `side` / `sideOffset`; `anchor` places it against another element when no `DropdownMenuTrigger` should open it on press (a drag handle that opens a menu on click, a menu opened from the keyboard) |
| `DropdownMenuItem` | `variant="danger"` for destructive rows; `disabledReason` disables the row and writes why under its label |
| `DropdownMenuShortcut` | trailing `<kbd>` hint, pushed to the inline end |
| `DropdownMenuCheckboxItem` | many choices: a checkbox box at the inline start; stays open on click |
| `DropdownMenuRadioGroup` / `DropdownMenuRadioItem` | one choice: a check at the inline END and a `font-medium` label, no dot; closes on pick |
| `DropdownMenuSub` / `DropdownMenuSubTrigger` / `DropdownMenuSubContent` | nested submenu; the chevron flips under RTL |
| `DropdownMenuGroup` / `DropdownMenuGroupLabel` | accessible grouping |
| `DropdownMenuLabel` | plain section heading (no group required) |
| `DropdownMenuSeparator` | Base UI `Separator` (`role="separator"`) |

## Selected options

One choice is a check at the END of the row; many choices are a checkbox at the START; never a dot. The rule, the row geometry and the helpers for hand-rolled lists live in [`menu-item`](../menu-item/README.md).

```tsx
<DropdownMenuContent align="end">
    <DropdownMenuRadioGroup value={String(days)} onValueChange={(next) => setDays(Number(next))}>
        {[7, 14, 30, 90].map((n) => (
            <DropdownMenuRadioItem key={n} value={String(n)}>{t("lastDays", { n })}</DropdownMenuRadioItem>
        ))}
    </DropdownMenuRadioGroup>
</DropdownMenuContent>
```

The popup is never narrower than its trigger (`--anchor-width`) nor than `--menu-min-width` (11rem). To change the floor pass `className="[--menu-min-width:14rem]"`, not a `min-w-*` class. End a text trigger with `<MenuTriggerChevron />`, which turns over while the menu is open.

Popups sit on the `--z-popover` layer, so a menu opened inside a sheet or dialog stacks above it. Motion is `MENU_MOTION_CLASS` (`lib/floating.ts`): the shared floating fade + scale plus a 4px glide out of the trigger; reduced motion keeps only the fade.
