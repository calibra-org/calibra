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
| `DropdownMenuItem` | `variant="danger"` for destructive rows |
| `DropdownMenuShortcut` | trailing `<kbd>` hint, pushed to the inline end |
| `DropdownMenuCheckboxItem` | toggle row with a fixed leading check slot |
| `DropdownMenuRadioGroup` / `DropdownMenuRadioItem` | single choice, dot indicator |
| `DropdownMenuSub` / `DropdownMenuSubTrigger` / `DropdownMenuSubContent` | nested submenu; the chevron flips under RTL |
| `DropdownMenuGroup` / `DropdownMenuGroupLabel` | accessible grouping |
| `DropdownMenuLabel` | plain section heading (no group required) |
| `DropdownMenuSeparator` | Base UI `Separator` (`role="separator"`) |

Popups sit on the `--z-popover` layer, so a menu opened inside a sheet or dialog stacks above it. Motion is shared with every floating surface (`lib/floating.ts`).
