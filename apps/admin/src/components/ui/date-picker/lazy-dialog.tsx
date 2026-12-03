"use client";

import { lazyComponent, preloadModule } from "@raayti/panel-kit/lazy-module";

/**
 * The picker dialog (calendar grids, the smart parser) as a lazily loaded component. The chips and
 * fields that open it sit on many pages — every list toolbar, the product quick-edit sheet, coupon
 * and sale schedules — and few visits open one, so it loads when a trigger is first pointed at or
 * focused ({@link warmDatePicker}) and mounts on the first open.
 */
const loadDatePickerDialog = () => import("./date-picker-dialog").then((module) => module.DatePickerDialog);

export const LazyDatePickerDialog = lazyComponent(loadDatePickerDialog, NoDialogYet);

function NoDialogYet() {
    return null;
}

/** Start downloading the dialog; wire to a trigger's pointer-enter and focus. */
export function warmDatePicker() {
    void preloadModule(loadDatePickerDialog)?.catch(() => undefined);
}
