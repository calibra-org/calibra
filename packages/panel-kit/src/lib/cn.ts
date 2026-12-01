import { createCn } from "@raayti/shared";

/**
 * The operator panels' type scale (`apps/admin/docs/design-system.md` §3). Both panels define these
 * `--text-*` tokens in their `globals.css`; panel-kit primitives size their text with them.
 */
export const PANEL_TEXT_SCALE = ["micro", "meta", "ui", "body", "heading", "page", "kpi"] as const;

/**
 * `cn()` for the operator panels: `@raayti/shared`'s composer taught the panel type scale and
 * shadow tokens. Plain `tailwind-merge` reads an unknown `text-ui` as a text COLOUR, so
 * `text-ui text-muted-foreground` would silently drop one of the two; this keeps both. Panel-kit
 * primitives and both panels' `#/lib/utils` use this one.
 */
export const cn = createCn({ text: [...PANEL_TEXT_SCALE], shadow: ["popover", "modal"] });
