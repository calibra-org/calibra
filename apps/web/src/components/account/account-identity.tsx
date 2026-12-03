import { cn } from "@raayti/shared";
import { Pencil, UserRound } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";

import { Skeleton } from "#/components/ui/misc";
import { localDigits } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { routes } from "#/lib/routes";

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
            <EditProfileLink label={t("editProfile")} />
        </div>
    );
}

/** The pencil to personal info beside the shopper's name. */
function EditProfileLink({ label }: { label: string }) {
    return (
        <Link
            href={routes.account.profile.generate()}
            aria-label={label}
            title={label}
            className="grid size-9 shrink-0 place-items-center rounded-lg text-accent-ink transition hover:bg-accent-soft"
        >
            <Pencil aria-hidden="true" className="size-4.5" />
        </Link>
    );
}

/**
 * {@link AccountIdentity}'s place while the shopper's name streams in (the account rail's live hole):
 * the same avatar circle and row height, two lines for the name and phone, the real pencil.
 */
export async function AccountIdentitySkeleton({ className }: { className?: string }) {
    const t = await getTranslations("accountNav");
    return (
        <div className={cn("flex items-center gap-3", className)} aria-busy="true">
            <Skeleton className="size-12 shrink-0 rounded-full" />
            <div className="min-w-0 flex-1 space-y-2">
                <Skeleton className="h-4 w-28" />
                <Skeleton className="h-3.5 w-24" />
            </div>
            <EditProfileLink label={t("editProfile")} />
        </div>
    );
}
