# Date filter primitive

Linear-style date picker for the admin. One component, three faces:

- **Filter mode** — `DateFilterChip` mounted on every list page's toolbar.
- **Form mode** — `DateField` / `DateRangeField` for individual date inputs.
- **Headless** — `useDateFilter` hook owns all state; build a custom shell if neither face fits.

## Why this exists

Before this primitive landed, the admin had ad-hoc `<input type="date">` pairs (`created_after` /
`created_before`) sprinkled across list filters and forms. They didn't support Jalali, weren't
keyboard-friendly, and shipped raw browser UI that didn't match the rest of the admin. The chip
ships behind a single, accessible component that:

- supports Day / Month / Quarter / Half-year / Year granularities
- supports `in` / `before` / `after` / `within` operators
- has a hand-rolled grammar so operators can type things like `Q4 2026`, `today`, `این هفته`
- renders Jalali end-to-end (period grids, day grid, parser, formatter) via a swappable `DateLib`
- commits instantly on direct grid click (Linear's signature lever — no Apply button to fight)
- round-trips through the URL so deep links restore exactly

## Public exports

```ts
import {
    DateFilterChip,     // toolbar pill ([label | op | value | ×])
    DatePickerDialog,   // modal wrapper around the body
    DatePickerPopover,  // anchor-mounted wrapper — for chips/toolbars only
    DateField,          // single-date form input (opens as Dialog)
    DateRangeField,     // [start, end] form input (opens as Dialog)
    OperatorMenu,       // small dropdown for switching operator from a chip
    useDateFilter,      // headless hook — own the dialog yourself
    parseSmartDate,     // the smart parser every field runs (see "Typing a date")
    describeSmartValue, formatSmartValue, // «۲۰ بهمن ۱۴۰۵ — سه‌شنبه» / canonical field text
    parseDateFilterInput, // legacy selection-shaped wrapper around parseSmartDate
    formatDateFilterValue,
    serializeDateFilter, parseDateFilter, toLegacyDateRange, // URL + back-compat
} from "#/components/ui/date-picker";
```

## Dialog vs Popover — which to use

**Default in form pages: Dialog.** `DateField` and `DateRangeField` open as a modal dialog by
design. The picker needs ~28rem of horizontal room plus the quick-pick row beneath it; an
anchor-mounted popover gets clipped by sticky page headers, sidebar cards, dialog panels, and
RTL viewport edges. The modal removes every alignment + z-index concern at once.

**Use the popover variant only for the data-table filter chip** (`DateFilterChip`), where the
chip is the anchor and operators expect the picker to attach to it. Anything that lives inside a
form card should open as a dialog. If you're tempted to reach for `DatePickerPopover` from a
form, you're almost certainly wrong — extend the dialog wrapper instead.

## Usage — filter chip in a data table

```tsx
import { type DateFacetDef, DataTableToolbar } from "#/components/ui/data-grid";

const dateFacets: DateFacetDef[] = [
    { paramKey: "created", label: t("filters.created") },
];

const tableState = useDataTable({ id: "orders.list", dateFacets });

useOrdersList({
    query: useMemo(
        () => ({
            filter: dateFilterValueToTableViewFilter("created_at", tableState.dateFacetValues.created),
            sort: [{ field: "created_at", dir: "desc" }],
        }),
        [tableState.dateFacetValues.created],
    ),
});

<DataTableToolbar
    dateFacets={dateFacets}
    dateFacetValues={tableState.dateFacetValues}
    onDateFacetChange={tableState.setDateFilterValue}
    locale={locale}
    {/* …other props */}
/>;
```

## Usage — form-mode single date

```tsx
import { DateField } from "#/components/ui/date-picker";

<DateField
    locale={locale}
    label={t("expiresAt")}
    value={form.values.expires_at}          // calendar-native YYYY-MM-DD string
    onChange={(next) => form.setFieldValue("expires_at", next)}
/>;
```

## Architecture

```
date-picker/
├── types.ts                  DateFilterValue, Granularity, Operator
├── date-lib.ts               getDateLib(calendar) + period math (Q / H / Y)
├── format.ts                 value → display string (locale-aware digits)
├── smart/                    the smart parser: normalize → grammar → resolve years → shape
│   ├── normalize.ts          digits, Arabic letters, ZWNJ, number words, weekdays
│   ├── months.ts             Jalali + Gregorian month names, typo / prefix matching
│   ├── calendar-ops.ts       no-rollover day building, leap years, month arithmetic
│   ├── parse-smart.ts        parseSmartDate (grammar, defaults, ranges, bounds)
│   └── describe.ts           preview line and canonical text
├── smart-selection.ts        parsed value → operator / granularity / selection
├── smart-status.ts           parsed value → the live line under the field
├── parse.ts                  legacy parseDateFilterInput over parseSmartDate
├── url.ts                    serialize / parse the URL form
├── use-date-filter.ts        headless state machine
├── date-picker-body.tsx      shared body rendered by both wrappers
├── date-picker-dialog.tsx    modal wrapper (filter mode)
├── date-picker-popover.tsx   non-modal wrapper (form mode)
├── filter-chip.tsx           3-segment chip + clear button
├── operator-menu.tsx         in-place operator switcher
├── date-field.tsx            form-mode single date
├── date-range-field.tsx      form-mode range
└── parts/                    operator chips, value input, granularity tabs,
                              dialog actions, day grid, period grids
```

## Calendar swap

`getDateLib("gregorian")` returns react-day-picker's `defaultDateLib`.
`getDateLib("jalali")` returns a `DateLib` constructed with `date-fns-jalali` as the overrides
namespace and `weekStartsOn: 6` so Jalali grids render Saturday-first.

All period math (`startOfQuarter`, `endOfHalfYear`, …) is calendar-agnostic: both calendars use
12 months, so `q = floor(month / 3) + 1` and `h = floor(month / 6) + 1` work as-is.

Storage values are **always ASCII** regardless of calendar — Jalali is encoded as `1405-02-30`,
not `۱۴۰۵-۰۲-۳۰`. Persian digits only appear at the display layer (via `toPersianDigits` from
`@raayti/shared/digits`) when `locale === "fa"`.

## Typing a date

Every picker (report window, list filter chips, `DateField`, `DateRangeField`, `IsoDateField`,
`JalaliDateRangeInput`) runs one parser, `parseSmartDate(text, ctx)`, on every keystroke. The
calendar jumps to and paints what it understood, a live line under the field reads it back
(«۲۰ بهمن ۱۴۰۵ — سه‌شنبه», «۱۳ آبان – ۲۰ بهمن ۱۴۰۵ · ۹۸ روز»), Enter applies, Esc cancels. The
field keeps the operator's own text while focused and switches to the canonical words on blur.

| Kind | Examples |
| --- | --- |
| Day + month name, any order, optional year | `20 بهمن`, `بهمن ۲۰`, `۲۰ام بهمن`, `بیستم بهمن`, `اول اسفند`, `آخر بهمن`, `20 بهمن 1405`, `Feb 9`, `۹ فوریه` |
| Month name typos / short forms | `فرور`, `اسفن`, `بهمم`, `اردی‌بهشت`, `اردبهشت`, `امرداد`, `sept`, `bahman` |
| Numbers, any separator | `1405/11/20`, `۱۴۰۵-۱۱-۲۰`, `1405.11.20`, `14051120`, `20/11/1405`, `11/20`, `20/11`, `2027-02-09` |
| Whole month / year | `بهمن`, `بهمن ۱۴۰۴`, `1405/11`, `۱۴۰۴`, `سال ۱۴۰۴` |
| Relative days | `امروز`, `دیروز`, `فردا`, `پریروز`, `پس‌فردا`, `۳ روز پیش`, `۲ هفته قبل`, `۱۰ روز دیگر`, today, 3 days ago, in 10 days |
| Relative windows | `۷ روز گذشته`, `۳۰ روز اخیر`, `۲ هفته آینده`, `این هفته`, `هفتهٔ آینده`, `ماه پیش`, `این فصل`, `فصل قبل`, `امسال`, `پارسال`, last 7 days, next week |
| Start / end of | `اول ماه`, `آخر ماه`, `اول سال`, `آخر هفته`, `اول ماه بعد`, `آخر ماه قبل`, end of month |
| Weekdays | `شنبه`, `سه‌شنبه گذشته`, `جمعهٔ آینده`, `این دوشنبه`, last friday, next monday |
| Seasons / quarters / halves | `پاییز`, `زمستان ۱۴۰۴`, `فصل ۲`, `Q4 1404`, `نیمسال دوم`, `H1` |
| Ranges | `۱۳ آبان – 20 بهمن`, `۱۰ تا ۲۰ بهمن`, `بهمن ۱۰ تا ۲۰`, `بهمن تا اسفند`, `از ۱ آبان تا ۲۰ بهمن`, `بین ۱۰ و ۲۰ بهمن`, `۱ آبان الی ۲۰ بهمن`, `1405/08/01 - 1405/11/20`, Feb 9 – Mar 1, between Feb 9 and Mar 1 |
| Open ends | `از ۱۰ بهمن`, `بعد از ۱۰ بهمن`, `تا آخر ماه`, `قبل از ۱۰ بهمن`, since Feb 9, until end of month |

Text is normalized first: Persian / Arabic-Indic digits, Arabic ي / ك, ZWNJ and spacing, «ۀ» /
izafe «ی», ordinal suffixes (`۲۰ام`, `20th`) and number words up to «سی و یکم».

**Defaults.** A date with no year resolves to the nearest occurrence in the consumer's direction
(`prefer`): `"past"` (filters, report windows — the latest one that has started) or `"future"`
(schedules — the earliest one that has not ended; `IsoDateField` defaults to it). A range's
year-less side takes the other side's year («۱۳ آبان – ۲۰ بهمن ۱۴۰۴»), crosses the new year only
when that keeps it under half a year («۲۰ اسفند تا ۱۰ فروردین»), and is otherwise read as typed
backwards and swapped («۲۰ بهمن تا ۱۰ بهمن»). A year ≥ 1800 is Gregorian and 1200–1600 Jalali in
either calendar, so `2027-02-09` and `Feb 9` convert to Jalali, and `20 بهمن 1405` to Gregorian.

**Ambiguity.** The other reasonable reading (the neighbouring year, the day/month swap of `5/6`,
the next weekday) comes back as `alternatives`, shown under the field; ↑ / ↓ and Enter pick one.
Readings more than ~11 months from today are dropped as noise. A half-typed word («20 به»)
offers its completions.

**Errors** explain themselves: «روز ۳۰ در اسفند ۱۴۰۴ نیست» (with the clamped day as a
suggestion), «اسفند روز ۳۱ ندارد», out-of-range months and days, `min` / `max` bounds, and a range
typed into a single-day field (with its two ends as suggestions). Text that is merely not
understood yet gets a quiet nudge, not a red error.

**Consumers** shape the result through `accept`: `ACCEPT_ANY` (filter chips: days, periods, ranges
and open ends — a day becomes a one-day `within`, «از …» becomes `after`), `ACCEPT_RANGE` (report
windows, `DateRangeField`: a month becomes its days, «از ۱۰ بهمن» runs to today) and `ACCEPT_SINGLE`
(`DateField`). `useDateFilter` derives it from the allowed operators unless passed.

## URL serialization

`<facet>=<op>:<value>` for single-point operators, `<facet>=within:<start>..<end>` for ranges.
Examples:

```
?created=before:2025
?created=in:2025-Q4
?created=within:2025-05-01..2025-05-07
```

Backend endpoints consume the resolved Gregorian ISO range as a TableView `filter[]=` entry
on the corresponding date column, built via `dateFilterValueToTableViewFilter(field, value)`.
The picker's calendar is irrelevant on the wire — the API stays calendar-agnostic and works
in UTC.

## Keyboard

| Key                | Behaviour                                                |
| ------------------ | -------------------------------------------------------- |
| ←/→/↑/↓            | Move focus in the active grid (RDP handles for Day)      |
| PgUp / PgDn        | Prev / next month in Day grid                            |
| Shift + PgUp / PgDn| Prev / next year                                         |
| Home / End         | Start / end of week in Day grid; first/last tab elsewhere |
| Enter              | Commit focused cell, or apply what was typed (or the highlighted reading) |
| ↑ / ↓ (in the field) | Walk the list of other readings                        |
| Esc                | Cancel dialog                                            |

## What's intentionally out of scope

- **Time picker** — `fieldType: "datetime"` on `DateFacetDef` is reserved for a future PR.
- **Fiscal-year configuration** — quarters / halves are calendar-year, not fiscal.
- **Date-range relative presets** — no "Last 7 days" preset row; users get the same outcome via
  `this week` typed into the input or by picking `within` on the Day grid.
