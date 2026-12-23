/**
 * The look of `RadioGroup` (`controls.tsx`), apart from its code, so a loading state can draw radio
 * cards without shipping the controls (Base UI radio, checkbox, slider: about 20 KB) to the page.
 */
export const RADIO_GROUP_LAYOUT = { rows: "divide-y divide-divider", list: "flex flex-col", cards: "grid gap-2" } as const;

export const RADIO_ROW = {
    rows: "pressable-row min-h-13 py-2",
    list: "pressable-row -mx-2 min-h-10 rounded-control px-2 py-1.5 hover:bg-muted has-data-checked:font-medium",
    cards: "pressable rounded-tile border border-border p-3 [--press-scale:0.985] has-data-checked:border-accent-ink has-data-checked:bg-accent-soft/50",
} as const;

export const RADIO_DOT =
    "grid size-5 shrink-0 place-items-center rounded-full border-2 border-control-border bg-field transition-colors data-checked:border-accent";
