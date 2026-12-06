import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { AuthBrand } from "#/components/AuthBrand";
import { getSession } from "#/lib/auth";
import { ClientMessages } from "#/lib/i18n/client-messages";
import { arrivalFor } from "#/lib/invitations/arrival";
import { lookupInvitation } from "#/lib/invitations/server";
import { InviteView } from "#/views/invite/invite-view";

interface PageProps {
    params: Promise<{ locale: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: "Invite" });
    return { title: t("title"), referrer: "no-referrer" };
}

/**
 * The accept-invite page (`docs/multi-workspace.md` §5.2.6). Reads the token parked by
 * `/invite/<token>`, looks it up, and renders one of {@link arrivalFor}'s states: sign in or sign up
 * when signed out, one tap when signed in as the invited email, an explanation (and "use another
 * account") on a mismatch, and plain notes for an expired, used or unknown link.
 */
export default async function InvitePage({ params }: PageProps) {
    const { locale } = await params;
    setRequestLocale(locale);
    const [lookup, session] = await Promise.all([lookupInvitation(locale), getSession()]);
    const arrival = arrivalFor(lookup, session === null ? null : { email: session.email });
    return (
        <ClientMessages namespaces={["Invite", "Roles"]}>
            <main className="grid min-h-dvh place-items-center bg-background px-4 py-12">
                <div className="flex w-full max-w-md flex-col items-stretch gap-6">
                    <AuthBrand />
                    <InviteView arrival={arrival} locale={locale} />
                </div>
            </main>
        </ClientMessages>
    );
}
