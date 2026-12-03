# `menu-item`

The one option-list language for every menu, select and combobox in the operator panels. `DropdownMenu*` and `Select*` already use it; import these pieces only for a hand-rolled list (a Base UI `Combobox`, a filter pane, a popover of options) so it matches.

## The rule

| List | Selected state |
|---|---|
| One choice (menu radio items, `Select`, single combobox, single filter options, density) | A 16px check in `text-foreground` at the inline **END**, label `font-medium text-foreground`. No leading indicator. |
| Many choices (menu checkbox items, multi combobox, multi filter options, column visibility) | A checkbox box at the inline **START** (violet when checked). |

Never a dot or a circle, and never both forms in one list. The end slot is always rendered, so labels do not shift when the choice moves, and it mirrors under RTL (`ms-auto`). A selected row is not filled: `bg-accent` is only the highlight (pointer or keyboard).

## Parts

| Export | Use |
|---|---|
| `MENU_ITEM_CLASS` | row: `h-8 px-2 gap-2 rounded-md text-ui`, `h-10` on touch, `data-[highlighted]:bg-accent`, disabled at 50% |
| `MENU_ITEM_SELECTED_CLASS` | add to the chosen row of a hand-rolled one-choice list |
| `<MenuItemCheck selected>` | the end check slot (decorative; the row carries `aria-selected` / `aria-checked`) |
| `<MenuCheckbox checked>` | the start box for a hand-rolled many-choice row |
| `<MenuTriggerChevron />` | the trigger's `ChevronDown`; turns over while `data-popup-open` is on an ancestor, still under reduced motion |
| `MENU_POPUP_CLASS` | popup surface; never narrower than `--anchor-width` or `--menu-min-width` (11rem) |
| `MENU_MOTION_CLASS` | fade + scale from 0.95 + a 4px glide out of the trigger; reduced motion keeps the fade |
| `MENU_LABEL_CLASS`, `MENU_SEPARATOR_CLASS` | section heading and hairline |

```tsx
<button
    type="button"
    role="option"
    aria-selected={selected}
    className={cn(MENU_ITEM_CLASS, "hover:bg-accent focus-visible:bg-accent", selected && MENU_ITEM_SELECTED_CLASS)}
>
    <span className="min-w-0 flex-1 truncate">{label}</span>
    <MenuItemCheck selected={selected} />
</button>
```

`apps/admin/src/components/ui/menu-item.test.tsx` checks that a selected `DropdownMenuRadioItem` and `SelectItem` render the end check and no dot.
