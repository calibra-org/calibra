"use client";

import { useSheetGuard } from "@raayti/panel-kit/sheets";
import { type ReactNode, useMemo } from "react";

import { LeaveGuardBoundary, type LeaveGuardController, useLeaveGuardController } from "#/components/record/leave-guard";

/**
 * Unsaved-changes protection for a sheet's form: `<SheetGuard when={isDirty}>…</SheetGuard>`.
 *
 * It is the record pages' leave guard, scoped to the layer: while `when` is true, closing the layer
 * (Esc, ×, the scrim, «انصراف» through `useCloseSheet`) asks «تغییرات ذخیره نشده‌اند» first, and so do
 * Back, in-app links and reload. Children reach it with `useLeaveGuard()`. Close with
 * `useCloseSheet()({ discard: true })` after a successful save.
 */
export function SheetGuard({ when, children }: { when: boolean; children?: ReactNode }) {
    const guard = useLeaveGuardController(when);
    useSheetRecordGuard(guard);
    return <LeaveGuardBoundary guard={guard}>{children}</LeaveGuardBoundary>;
}

/** Register a guard made elsewhere (`useRecordForm`'s) with the enclosing layer. */
export function useSheetRecordGuard(guard: LeaveGuardController): void {
    const { confirm, leave } = guard;
    useSheetGuard(useMemo(() => ({ confirm, leave }), [confirm, leave]));
}
