import { cn } from "#/lib/cn";

import { composerString } from "./composer-strings";

/**
 * The bazaar template's six theme presets, in `theme.ts` order, each with its swatch utility. The
 * canvas starts on «بازار فیروزه‌ای»; the script picks «کهربایی گرم», the demo shop's own amber.
 */
export const THEME_PRESETS = [
    { key: "teal_market", swatch: "before:bg-mk-preset-teal-market" },
    { key: "amber_light", swatch: "before:bg-mk-preset-amber-light" },
    { key: "violet_fashion", swatch: "before:bg-mk-preset-violet-fashion" },
    { key: "terracotta_beauty", swatch: "before:bg-mk-preset-terracotta-beauty" },
    { key: "forest_organic", swatch: "before:bg-mk-preset-forest-organic" },
    { key: "mono_minimal", swatch: "before:bg-mk-preset-mono-minimal" },
] as const;

export type ThemePresetKey = (typeof THEME_PRESETS)[number]["key"];

/**
 * The Composer's theme panel, trimmed to the card that floats over chapter 1's shot (outside the
 * mask, so it stays crisp): «پوسته», then «پوسته‌های آماده» as six swatch chips. The selection ring
 * (`composer.css`) moves from «بازار فیروزه‌ای» to «کهربایی گرم» at the `theme` beat. Each chip is one
 * element: its swatch is the `::before`.
 */
export function ThemeCard() {
    return (
        <div data-admin-mock="" className="cmp-theme flex w-[300px] flex-col gap-3 p-4">
            <p className="font-semibold text-body text-foreground-heading">{composerString("theme:panel.title")}</p>
            <p className="text-faint text-meta">{composerString("theme:sections.presets")}</p>
            <div className="grid grid-cols-2 gap-2">
                {THEME_PRESETS.map((preset) => (
                    <span
                        key={preset.key}
                        data-preset={preset.key}
                        className={cn(
                            "cmp-preset flex h-9 items-center gap-2 rounded-md border border-border px-2.5 text-foreground text-ui",
                            "before:size-4 before:shrink-0 before:rounded-full before:content-['']",
                            preset.swatch,
                        )}
                    >
                        {composerString(`theme:presets.${preset.key}` as const)}
                    </span>
                ))}
            </div>
        </div>
    );
}
