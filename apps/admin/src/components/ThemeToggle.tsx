"use client";

import { useTranslations } from "next-intl";

import { IconButton } from "#/components/ui/button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuRadioGroup,
    DropdownMenuRadioItem,
    DropdownMenuTrigger,
} from "#/components/ui/dropdown-menu";
import { Monitor, Moon, Sun } from "#/icons";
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
            <DropdownMenuContent>
                <DropdownMenuRadioGroup value={theme} onValueChange={(next: string) => select(next as typeof theme)}>
                    {(["light", "dark", "system"] as const).map((option) => {
                        const Icon = option === "light" ? Sun : option === "dark" ? Moon : Monitor;
                        return (
                            <DropdownMenuRadioItem key={option} value={option}>
                                <Icon className="size-4" aria-hidden="true" />
                                {t(option)}
                            </DropdownMenuRadioItem>
                        );
                    })}
                </DropdownMenuRadioGroup>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
