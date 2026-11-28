# `StickyActionBar`

Tier-3 floating bottom-center action surface. Slides up + fades in on `open=true` and back out on `false`; it stays mounted (and `inert`) while closed so the exit animates and hidden buttons can't take focus. Pins to viewport center and, while mounted, reserves bottom padding on `<main>` so the last row of content stays reachable without the page shifting on show / hide.

`FLOATING_BAR_MOTION_CLASS` (show / hide on `data-state="open|closed"`) and `useReservedScrollSpace` are exported for other floating bottom bars.

For the standard "N selected → cancel + delete" shape, use the tier-3 `BulkSelectionBar` (composes this primitive with the shared count badge + button cluster).

z-layer (`z-(--z-sticky)` default) is intentionally below sheets, dialogs, popovers and toasts so a modal opening over the bar wins the layering fight.
