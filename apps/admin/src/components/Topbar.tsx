import { useTranslations } from "next-intl";

import { Bell } from "#/icons";

import { CommandMenuTrigger } from "./command/command-menu-provider";
import { LocaleSwitch } from "./LocaleSwitch";
import { MobileNav } from "./MobileNav";
import { ThemeToggle } from "./ThemeToggle";
import { Button } from "./ui/button";
import { UserMenu } from "./UserMenu";

interface TopbarProps {
    user: { email: string; displayName: string };
}

export function Topbar({ user }: TopbarProps) {
    const t = useTranslations("Topbar");

    return (
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-2 border-border border-b bg-card/95 px-4 backdrop-blur sm:gap-4 md:px-6">
            <MobileNav />
            <CommandMenuTrigger className="max-w-md flex-1 max-sm:flex-none max-sm:px-2.5" />

            <div className="flex shrink-0 items-center gap-2">
                <LocaleSwitch />
                <ThemeToggle />
                <Button variant="outline" size="icon" aria-label={t("notifications")} className="relative">
                    <Bell className="size-4" aria-hidden="true" />
                    <span className="absolute end-1.5 top-1.5 size-1.5 rounded-full bg-primary" aria-hidden="true" />
                </Button>
                <UserMenu displayName={user.displayName} email={user.email} />
            </div>
        </header>
    );
}
