# Icon picker

THE way to pick a lucide icon in the admin. Never build another.

- `IconField` (`icon-field.tsx`): a trigger plus a popover holding the picker. Use this.
- `IconPicker` (`icon-picker.tsx`): the panel itself — search, category tabs, one virtualised grid under sticky headings, a footer naming the highlighted icon. Heavy (it binds the generated catalogue); render it through `LazyIconPicker` when a host owns its own popup.
- `IconGlyph` (`icon-glyph.tsx`): draw a picked name (rows, previews).

## Usage

```tsx
import { IconField } from "#/components/icon-picker/icon-field";

const [icon, setIcon] = useState<string | null>(null);

<IconField value={icon} onChange={setIcon} recentKey="badges" />;
```

Options (all optional, passed through to the picker):

| Prop | What it does |
|---|---|
| `suggestions` | Names shown first, under «پیشنهادی» (or `labels.suggested`). Unknown names are dropped. |
| `categories` | Category ids to browse, in this order (see `LUCIDE_ICON_CATEGORY_META`). Search still covers every icon. |
| `recentKey` | Namespace of the «اخیراً استفاده‌شده» list (localStorage, per browser). One per host. |
| `allowClear` | The footer's «بدون آیکون» button and the field's × button. Default `true`. |
| `labels` | `searchPlaceholder`, `suggested`, `clear`. |
| `placeholder`, `size`, `disabled`, `align` | The default trigger. |
| `renderTrigger(props, { value, open })` | Your own trigger: spread `props` on a button. The category inspector does this. |

The `IconPicker` message namespace ships with the authenticated shell (`ADMIN_SHELL_MESSAGES`): the taxonomy sheet holds the category icon field over any page.

## Layers

- Data and rules live in `@raayti/shared/icon-catalogue` with no React: search (`searchIcons`, folding injected, the admin passes `foldSearchText`), the grid layout, scroll-spy (`activeSection`, `sectionScrollTop`), keyboard (`gridKey`, `moveInGrid`, `moveTab`) and recents. Tests sit next to them.
- The generated catalogue (45 lucide categories in a shop's order with Persian titles, tags, curated Persian keywords) is `@raayti/shared/icon-catalogue/data`, written by `pnpm icons:sync` from lucide's metadata at the installed version's git tag. Only this module's lazy chunk imports it.
- The geometry is `@raayti/shared/lucide-icons` through `CatalogueIcon` (one lazy chunk for every icon).

## Keyboard

Search has focus first. ↓ enters the grid; arrows move (← is the next cell in RTL), Home / End go to the row's ends (with Ctrl / ⌘ to the first / last icon), Page Up / Down move a screen, Enter picks, ↑ from the first row returns to the search, typing goes back to the search. The tabs are a roving tablist (arrows, Home, End) that scrolls the grid. Esc closes the popover.
