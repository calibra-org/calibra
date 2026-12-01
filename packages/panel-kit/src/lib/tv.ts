import { createTV } from "tailwind-variants";

import { cn } from "./cn";

/**
 * `tv()` for panel-kit recipes, merging through the panel `cn()` so the type scale (`text-ui`,
 * `text-meta`, …) is read as a font size, not a colour: the stock merger would drop `text-meta`
 * the moment a recipe adds `text-foreground`.
 */
export const tv = createTV({ twMerge: (classList: string) => cn(classList) });
