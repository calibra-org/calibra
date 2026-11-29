# `#/icons`

Single re-export surface for every icon used in the admin. **This is the only place that imports from `lucide-react`** — the `calibra/icons-via-proxy` lint rule blocks direct `lucide-react` imports anywhere else under `apps/admin/src/`.

## Why this exists

1. **Centralised swap.** If we ever migrate off lucide-react (Phosphor, Tabler, custom set), every consumer changes via this module — not 135 files.
2. **RTL-aware directional icons.** Logical aliases (`ChevronStart`, `ChevronEnd`, `ArrowStart`, `ArrowEnd`, `ChevronsStart`, `ChevronsEnd`) tag the underlying icon with `data-rtl-flip` so the CSS rule in `globals.css` flips it under `dir="rtl"` automatically. Business code never picks the wrong direction by accident.
3. **No loader icons.** Loading is the `<Spinner>` component (`#/components/ui/spinner`), not an icon — it owns the size scale (`xs`…`xl`), the spin, and reduced-motion. `Loader2` is exported only for that component; `calibra/no-raw-spinner-icon` blocks `Loader` / `Loader2` / `LoaderCircle` imports everywhere else.

## How to use

```tsx
import { Search, Trash2, ChevronStart, ChevronEnd } from "#/icons";
import { Spinner } from "#/components/ui/spinner";

<Search className="size-4" aria-hidden />
<Spinner size="sm" />                     {/* never a raw loader icon */}
<ChevronStart className="size-4" aria-hidden />   {/* flips under RTL */}
```

## How to add a new icon

1. Pick a name from [lucide.dev/icons](https://lucide.dev/icons).
2. Add it (alphabetised) to `icons.generated.ts`.
3. If it's directional (chevron / arrow / caret) and used for "previous"/"next"/"back"/"forward" semantics, ALSO add a logical alias in `directional.tsx`. Otherwise skip — non-directional icons render the same in both directions.

## What's enforced

- The `calibra/icons-via-proxy` rule (see [`toolings/lint`](../../../../toolings/lint)) blocks `from "lucide-react"` anywhere under `apps/admin/src/` and `apps/platform/src/` except this folder. It runs at `warn` while the existing call sites are swept; flip it to `error` in `.oxlintrc.json` once they are gone.
- The directional-icons aliases set `data-rtl-flip`; the CSS rule lives in `apps/admin/src/styles/globals.css` (`:where([dir="rtl"]) [data-rtl-flip] { scale: -1 1; }`).
