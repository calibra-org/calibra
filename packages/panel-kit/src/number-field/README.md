# `NumberField`

Tier-2 numeric input. Wraps Base UI's `NumberField`. Always LTR. The formatter defaults to the active next-intl locale, so the value renders in Persian numerals under `fa` (Base UI parses ASCII and Persian input alike); pass `locale="en-US"` to pin ASCII. Stepper labels are localized via the `PanelKit` catalog (`incrementLabel` / `decrementLabel` override them).

```tsx
<NumberField value={quantity} onValueChange={setQuantity} min={0} step={1} suffix="pcs" />
<NumberField value={priceMinor} onValueChange={setPriceMinor} nullable suffix="﷼" />
```

`nullable=true` — empty input becomes `null`. `nullable=false` (default) — empty input coerces to `0`. The empty-→-zero coercion mirrors `CurrencyInput` semantics so swapping isn't a behavioural regression.

Steppers use chevrons from `#/icons`. Suffix chip is `aria-hidden` (the input's own `aria-label` carries the unit). Pass `hideSteppers` to drop them where a ±step nudge is meaningless (money).
