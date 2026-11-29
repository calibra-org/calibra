# `CommandPalette`

Tier-3 keyboard-first command palette shell: a dialog with a search field over grouped rows. Built on Base UI's `Autocomplete` (rendered inline, always open) inside a Base UI `Dialog`, so the combobox / listbox roles, `aria-activedescendant` highlighting, focus trap and focus return come for free. No `cmdk` dependency.

The shell is deliberately dumb: **the caller ranks the rows, owns the page stack and runs what is chosen.** The palette never filters (`filter={null}`).

```tsx
<CommandPalette
    open={open}
    onOpenChange={setOpen}
    labels={{ title, trail, close, results: (n) => t("results", { count: n }), loading }}
    crumbs={[{ id: "root", label: t("title") }, ...pages]}
    onCrumb={(index) => popTo(index)}
    query={query}
    onQueryChange={setQuery}
    placeholder={t("placeholder")}
    groups={[{ id: "pages", label: t("groups.pages"), items }, { id: "orders", label: t("groups.orders"), items: [], pending: 3 }]}
    empty={{ title: t("empty") }}
    footer={<CommandPaletteHint keys={["↑", "↓"]} label={t("keys.move")} />}
    viewKey={`${depth}:${pageId}`}
    onRun={(item) => run(item.id)}
    onBack={() => popPage()}
/>
```

## Behaviour

- **Pages.** `crumbs` with more than one entry draws a trail; clicking a crumb calls `onCrumb(index)`. Backspace in an empty field and Escape below the root call `onBack()` — return `true` when you stepped back, `false` at the root (Escape then closes).
- **Rows.** `marks` emphasises matched characters (use {@link CommandPaletteHighlight} elsewhere for the same look); `leadsToPage` draws a chevron; `busy` draws a spinner and blocks re-runs; `disabledReason` keeps the row reachable but inert and explains why; `own` isolates user text (`<bdi>`) so a Latin name inside Persian UI keeps its direction.
- **Loading.** A group's `pending` draws that many row-shaped placeholders, so results land without layout shift; a group with no rows yet still shows its heading + placeholders.
- **States.** `empty` when nothing matches and nothing is loading; `error` with a retry (inline under the rows when some rows still show).
- **Layout.** Fixed height on `sm+` so typing never makes it jump; full screen below `sm` with a close button. The exit animation keeps the last frame (frozen props) even if the caller resets its state on close.
- **A11y.** A polite live region announces the result count once typing settles.

## Tokens

`bg-dialog`, `border-border`, `bg-accent` (highlighted row), `text-muted-foreground`, `text-danger`, `bg-overlay` (shared modal backdrop), `shadow-modal`, `z-(--z-modal)`, `--duration-overlay` / `ease-overlay`. No literals — each panel's `globals.css` decides the look.

## Also exported

- `Kbd` — a keycap.
- `CommandPaletteHint` — keycaps + label for the footer strip.
- `CommandPaletteHighlight` — text with matched characters emphasised.
