# `Slider`

Tier-2 single / range slider. Wraps Base UI Slider. Values and callbacks are always arrays; `aria-label` names each thumb.

```tsx
{/* Single */}
<Slider value={[volume]} onValueChange={([v]) => setVolume(v)} min={0} max={100} />

{/* Range */}
<Slider value={[low, high]} onValueChange={([lo, hi]) => setRange(lo, hi)} min={0} max={100} />
```

Thumb count is inferred from the value-array length. The thumb uses `bg-background` (was `bg-white` in the flat file) so it adapts to dark mode without lifting a brand-coloured circle out of the track.
