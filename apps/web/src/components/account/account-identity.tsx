import { cn } from "@calibra/shared";
import { Pencil, UserRound } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";

import { localDigits } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";

/**
 * The shopper's name + phone at the top of the account menu, with the pencil that opens personal
 * info (Digikala's profile header). Falls back to the phone when no name is on file yet.
 */
export async function AccountIdentity({
    firstName,
    lastName,
    phone,
    className,
}: {
    firstName: string;
    lastName: string;
    phone: string | null;
    className?: string;
}) {
    const [t, locale] = await Promise.all([getTranslations("accountNav"), getLocale()]);
    const name = [firstName, lastName].filter((part) => part.trim().length > 0).join(" ");
    return (
        <div className={cn("flex items-center gap-3", className)}>
            <span className="grid size-12 shrink-0 place-items-center rounded-full bg-accent-soft text-accent-ink">
                <UserRound aria-hidden="true" className="size-6" />
            </span>
            <div className="min-w-0 flex-1">
                <p className="truncate font-bold text-foreground">{name || t("guestName")}</p>
                {phone ? (
                    <p dir="ltr" className="text-start text-sm text-muted-foreground tabular-nums">
                        {localDigits(phone, locale)}
                    </p>
                ) : null}
            </div>
            <Link
                href="/account/profile"
                aria-label={t("editProfile")}
                title={t("editProfile")}
                className="grid size-9 shrink-0 place-items-center rounded-lg text-accent-ink transition hover:bg-accent-soft"
            >
                <Pencil aria-hidden="true" className="size-4.5" />
            </Link>
        </div>
    );
}
