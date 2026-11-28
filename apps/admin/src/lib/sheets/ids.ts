/**
 * Every stacked sheet the admin can open through `?sheets=`. Adding a sheet means adding its id here,
 * declaring it with `defineSheet`, and mounting its `Host` in `components/sheets-host.tsx`.
 */
export const SHEET_IDS = ["orders.preview", "taxonomy.detail", "customers.create"] as const;

export type SheetId = (typeof SHEET_IDS)[number];
