import vine from "@vinejs/vine";
import type { FieldContext } from "@vinejs/vine/types";

import { LUCIDE_ICON_NAMES } from "#services/lucide_icon_names";

const KNOWN_ICONS = new Set(LUCIDE_ICON_NAMES);

/**
 * A canonical lucide icon name (kebab-case) of the installed lucide version. The list is generated
 * by `pnpm icons:sync` and `tests/unit/catalog/lucide_icon_names.spec.ts` fails when it drifts from
 * the package. Reported under the `lucide_icon` rule so the message is localized.
 */
export const lucideIconRule = vine.createRule((value: unknown, _options: undefined, field: FieldContext) => {
    if (typeof value !== "string") return;
    if (!KNOWN_ICONS.has(value)) field.report("The selected icon is not a known lucide icon", "lucide_icon", field);
});

/** Whether `name` is an icon the validator accepts. */
export function isLucideIconName(name: string): boolean {
    return KNOWN_ICONS.has(name);
}
