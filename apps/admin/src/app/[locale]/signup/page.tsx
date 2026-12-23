import { setRequestLocale } from "next-intl/server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { AuthBrand } from "#/components/AuthBrand";
import { CSRF_COOKIE, getSession } from "#/lib/auth";
import { ClientMessages } from "#/lib/i18n/client-messages";
import { isHandoffCode, LOGIN_FROM_SIGNUP_PATH, signupHandoffPath } from "#/lib/signup-handoff";
import { tabMetadata } from "#/lib/tab/metadata";
import { SwitchAccount } from "#/views/signup/switch-account";

interface PageProps {
    params: Promise<{ locale: string }>;
    searchParams: Promise<{ code?: string | string[] }>;
}

export const generateMetadata = tabMetadata("signupSwitch", { referrer: "no-referrer", robots: { index: false } });

/**
 * Where the signup handoff stops when this browser already holds a session: entering the new shop
 * replaces it, so the person says so first (the login CSRF guard of `#/lib/signup-handoff`). The code is
 * not spent here; the form posts it back to the handoff route with the CSRF echo.
 */
export default async function SignupSwitchPage({ params, searchParams }: PageProps) {
    const { locale } = await params;
    setRequestLocale(locale);
    const { code } = await searchParams;
    if (typeof code !== "string" || !isHandoffCode(code)) redirect(LOGIN_FROM_SIGNUP_PATH);
    const [session, jar] = await Promise.all([getSession(), cookies()]);
    if (session === null) redirect(signupHandoffPath(code));
    return (
        <ClientMessages namespaces={["SignupHandoff"]}>
            <main className="grid min-h-dvh place-items-center bg-background px-4 py-12">
                <div className="flex w-full max-w-md flex-col items-stretch gap-8">
                    <AuthBrand />
                    <SwitchAccount
                        code={code}
                        csrf={jar.get(CSRF_COOKIE)?.value ?? ""}
                        current={{ name: session.displayName, email: session.email }}
                    />
                </div>
            </main>
        </ClientMessages>
    );
}
