# `DatePicker` · `DateTimePicker` · `TimePicker`

Tier-3 date / time fields for both operator panels. Each is a form-height trigger that opens a **Dialog** (never a popover — calendar-in-dialog rule) and speaks the operator's calendar: Jalali with Persian digits under `fa`, Gregorian under `en`. All logic (month grids, Jalali conversion, keyboard moves, time parsing, shop-zone wall time) is the headless [`@calibra/shared/date-time`](../../../shared/src/date-time.ts); this folder is only the token-driven UI.

Native `<input type="date|datetime-local|time|month">` is a lint error in the apps (`calibra/no-native-date-input`) — use these.

| Field | Value in / out | Dialog |
|---|---|---|
| `DatePicker` | Gregorian ISO day `YYYY-MM-DD` or `null` | presets (today, tomorrow, in a week, end of month) + month grid; a pick commits and closes |
| `DateTimePicker` | UTC ISO instant or `null` | presets (now + the day presets) + month grid beside a 24h `TimeSelect`; Apply commits |
| `TimePicker` | `HH:MM` or `null` (`24:00` with `allowEndOfDay`) | `TimeSelect`; Apply commits |

```tsx
import { DatePicker, DateTimePicker, TimePicker } from "@calibra/panel-kit/date-picker";

<DatePicker label={t("dueAt")} value={dueAt || null} onChange={(d) => setDueAt(d ?? "")} min={today} />
<DateTimePicker label={t("until")} value={until} onChange={setUntil} defaultTime="23:59" />
<TimePicker label={t("start")} value={start || null} onChange={(v) => setStart(v ?? "")} />
```

## Time zone

`DateTimePicker` picks and shows **wall time in the shop's zone** (`timeZone`, default `SHOP_TIME_ZONE` = Asia/Tehran) and stores the UTC instant. An operator whose laptop runs on UTC who picks 14:30 stores 11:00Z, which every surface redisplays as 14:30 Tehran. The dialog says so ("Tehran time").

## Keyboard

Arrows move a day / week (left / right follow the reading direction), Home / End the week's first / last day, PageUp / PageDown a month (Shift: a year), Enter picks. Out-of-range days stay reachable but cannot be picked. The typed time field forgives `۱۴:۳۰`, `14.30`, `1430`, `9`.

## Copy

`PanelKit.datePicker.*` in each panel's `messages/{en,fa}.json`.

## Not here

The admin's filter chip / range picker (`apps/admin/src/components/ui/date-picker`, react-day-picker + date-fns-jalali, granularities and a typed grammar) stays admin-only; its single-day form field (`IsoDateField` / `DateField`) is unchanged.
