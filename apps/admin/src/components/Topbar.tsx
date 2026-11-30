import { CommandMenuTrigger } from "./command/command-menu-provider";
import { CustomizeShopButton } from "./composer/customize-shop";
import { LocaleSwitch } from "./LocaleSwitch";
import { MobileNav } from "./MobileNav";
import { NotificationBell } from "./NotificationBell";
import { ThemeToggle } from "./ThemeToggle";
import { UserMenu } from "./UserMenu";

interface TopbarProps {
    user: { email: string; displayName: string };
}

export function Topbar({ user }: TopbarProps) {
    return (
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-2 border-border border-b bg-card/95 px-4 backdrop-blur dark:bg-background/90 sm:gap-4 md:px-6">
            <MobileNav />
            <CommandMenuTrigger className="max-w-md flex-1 max-sm:flex-none max-sm:px-2.5" />

            <div className="flex shrink-0 items-center gap-2">
                <CustomizeShopButton />
                <LocaleSwitch />
                <ThemeToggle />
                <NotificationBell />
                <UserMenu displayName={user.displayName} email={user.email} />
            </div>
        </header>
    );
}
