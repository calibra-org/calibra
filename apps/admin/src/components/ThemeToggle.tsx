"use client";

import { useTranslations } from "next-intl";

import { IconButton } from "#/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "#/components/ui/dropdown-menu";
import { Check, Monitor, Moon, Sun } from "#/icons";
import { useThemePreference } from "#/lib/use-theme-preference";
import { cn } from "#/lib/utils";

/**
 * The Light / Dark / System menu behind a moon / sun icon button: an outline button in the
 * signed-out pages' corner, a quiet ghost button (`variant="ghost"`) in the admin top bar.
 */
export function ThemeToggle({ variant = "outline" }: { variant?: "outline" | "ghost" }) {
    const t = useTranslations("Theme");
    const { theme, setTheme: select } = useThemePreference();

    const ResolvedIcon = theme === "system" ? Monitor : theme === "dark" ? Moon : Sun;

    return (
        <DropdownMenu>
            <DropdownMenuTrigger
                render={(props) => (
                    <IconButton
                        {...props}
                        variant={variant}
                        size={variant === "ghost" ? "sm" : undefined}
                        className={cn(
                            variant === "ghost" && "text-faint hover:text-foreground data-[popup-open]:text-foreground",
                        )}
                        aria-label={t("toggle")}
                    >
                        <ResolvedIcon className="size-4" aria-hidden="true" />
                    </IconButton>
                )}
            />
            <DropdownMenuContent className="min-w-40">
                {(["light", "dark", "system"] as const).map((option) => {
                    const Icon = option === "light" ? Sun : option === "dark" ? Moon : Monitor;
                    const selected = theme === option;
                    return (
                        <DropdownMenuItem key={option} onClick={() => select(option)} className={cn(selected && "font-medium")}>
                            <Icon className="size-4" aria-hidden="true" />
                            <span className="flex-1">{t(option)}</span>
                            {selected ? <Check className="size-3.5 text-muted-foreground" aria-hidden="true" /> : null}
                        </DropdownMenuItem>
                    );
                })}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
