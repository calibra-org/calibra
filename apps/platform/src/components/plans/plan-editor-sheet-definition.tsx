"use client";

import { defineSheet, sheetParams } from "#/lib/sheets";

/** What the plan editor opens on: a blank plan, an existing one, or a copy of one. */
export type PlanEditorTarget = { mode: "new" } | { mode: "edit"; id: number } | { mode: "dup"; id: number };

const ID = /^[1-9]\d{0,17}$/;

function parsePlanTarget(entity: string): PlanEditorTarget | null {
    if (entity === "new") return { mode: "new" };
    if (entity.startsWith("dup:")) {
        const raw = entity.slice(4);
        return ID.test(raw) ? { mode: "dup", id: Number(raw) } : null;
    }
    return ID.test(entity) ? { mode: "edit", id: Number(entity) } : null;
}

function serializePlanTarget(target: PlanEditorTarget): string {
    if (target.mode === "new") return "new";
    return target.mode === "dup" ? `dup:${target.id}` : String(target.id);
}

/**
 * `?sheets=plans.editor~new` · `~12` · `~dup:12`: the plan editor. Page-scoped: the plans page mounts
 * the host with its loaded plans. The old `?sheet=plan:…` links are translated on load.
 */
export const planEditorSheet = defineSheet({
    id: "plans.editor",
    params: sheetParams.custom<PlanEditorTarget>({
        parse: parsePlanTarget,
        serialize: serializePlanTarget,
        example: { mode: "dup", id: 1 },
    }),
    scope: "page",
    load: () => import("./PlanEditorSheet"),
    exportName: "PlanEditorSheet",
    shell: { size: "xl" },
});
