import { type ClassValue, clsx } from "clsx";
import { extendTailwindMerge, twMerge } from "tailwind-merge";

/**
 * Compose Tailwind class lists. `clsx` flattens conditional inputs and `tailwind-merge` resolves
 * variant conflicts (e.g. `p-2 p-4` → `p-4`). Use this in every component instead of string
 * concatenation.
 *
 * Shared across `apps/web` and `apps/admin` — keep the signature stable.
 */
export function cn(...inputs: ClassValue[]): string {
    return twMerge(clsx(inputs));
}

/** Custom theme scales a design system adds on top of Tailwind's defaults. */
export interface CnThemeExtension {
    /** Font-size token names (`--text-<name>`), e.g. `["caption", "body"]`. */
    text?: string[];
    /** Box-shadow token names (`--shadow-<name>`). */
    shadow?: string[];
    /** Border-radius token names (`--radius-<name>`). */
    radius?: string[];
}

/**
 * A `cn()` that knows a design system's custom theme scales. Plain `tailwind-merge` reads an unknown
 * `text-<name>` as a text COLOUR, so `text-accent-foreground text-body` would silently drop the
 * colour; registering the font-size names keeps both. Create one per design system, at module scope.
 */
export function createCn(extension: CnThemeExtension): (...inputs: ClassValue[]) => string {
    const merge = extendTailwindMerge({
        extend: {
            theme: {
                ...(extension.text ? { text: extension.text } : {}),
                ...(extension.shadow ? { shadow: extension.shadow } : {}),
                ...(extension.radius ? { radius: extension.radius } : {}),
            },
        },
    });
    return (...inputs: ClassValue[]) => merge(clsx(inputs));
}
