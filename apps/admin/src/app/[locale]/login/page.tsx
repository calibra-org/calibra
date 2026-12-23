import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { AuthBrand } from "#/components/AuthBrand";
import { LocaleSwitch } from "#/components/LocaleSwitch";
import { LoginForm } from "#/components/LoginForm";
import { SignedOutCleanup } from "#/components/signed-out-cleanup";
import { ThemeToggle } from "#/components/ThemeToggle";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "#/components/ui/card";
import { redirectToNext, signedInForLogin } from "#/lib/auth";
import { ClientMessages } from "#/lib/i18n/client-messages";
import { AccountLink as Link } from "#/lib/i18n/navigation";
import { lookupInvitation } from "#/lib/invitations/server";
import { offersSignup, signupUrl } from "#/lib/marketing-url";
import { sanitizeNext } from "#/lib/next-param";
import { phoneLoginEnabled } from "#/lib/phone-login";
import { accountRoutes } from "#/lib/routes";
import { tabMetadataFor } from "#/lib/tab/metadata";

interface PageProps {
    params: Promise<{ locale: string }>;
}

interface LoginPageProps extends PageProps {
    /**
     * `?from=signup`: the signup handoff could not sign the new owner in (expired or spent code).
     * `?next=`: where to land once signed in (sanitized). `?signedOut=1`: just signed out, so this
     * browser's cached shop data is dropped. `?expired=1`: the API refused this browser's sign-in
     * and nothing was left to clear, so the form shows even with a session cookie.
     */
    searchParams: Promise<{
        from?: string | string[];
        next?: string | string[];
        signedOut?: string | string[];
        expired?: string | string[];
    }>;
}

export async function generateMetadata({ params, searchParams }: LoginPageProps): Promise<Metadata> {
    const [{ locale }, { expired }] = await Promise.all([params, searchParams]);
    return tabMetadataFor(locale, expired === "1" ? "loginAgain" : "login");
}

export default async function LoginPage({ params, searchParams }: LoginPageProps) {
    const { locale } = await params;
    setRequestLocale(locale);
    const search = await searchParams;
    const fromSignup = search.from === "signup";
    const next = sanitizeNext(typeof search.next === "string" ? search.next : null);
    /** Already signed in with a token that still works: go where the link was going (or the resolver). */
    if (await signedInForLogin(locale, search.expired === "1")) redirectToNext(next, locale);
    /** Arriving from an invitation: prefill the invited email. */
    const invited = next === "/invite" || next === "/en/invite" ? await lookupInvitation(locale).catch(() => null) : null;
    const email = invited?.kind === "live" ? invited.invitation.email : undefined;
    const phoneLogin = phoneLoginEnabled();
    /** An owner who signed up has a phone and no password, so the mobile tab leads; an invitation names an email. */
    const defaultMethod = email === undefined ? "mobile" : "email";
    const signup = offersSignup(next) ? signupUrl(process.env.MARKETING_URL) : null;
    const t = await getTranslations("Login");
    const tForgot = await getTranslations("ForgotPassword");

    return (
        <ClientMessages namespaces={["Login", "Theme"]}>
            {search.signedOut === "1" && <SignedOutCleanup />}
            <main className="relative grid min-h-dvh place-items-center bg-background px-4 py-12">
                <div className="absolute end-4 top-4 z-10 flex items-center gap-2">
                    <ThemeToggle />
                    <LocaleSwitch />
                </div>

                <div className="relative z-10 flex w-full max-w-sm flex-col items-stretch gap-6">
                    <AuthBrand />

                    <Card>
                        <CardHeader className="items-center pb-4 text-center">
                            <CardTitle className="text-heading">
                                {/** The page's one heading (preflight resets h1 to the card title's size). */}
                                <h1>{t("title")}</h1>
                            </CardTitle>
                            <CardDescription>{t("subtitle")}</CardDescription>
                        </CardHeader>
                        <CardContent>
                            {fromSignup && phoneLogin && (
                                <p className="mb-5 rounded-md bg-info-subtle px-3 py-2 text-info text-ui">{t("fromSignup")}</p>
                            )}
                            <LoginForm
                                locale={locale}
                                next={next}
                                email={email}
                                phoneLogin={phoneLogin}
                                defaultMethod={defaultMethod}
                                forgotPassword={
                                    <Link
                                        href={accountRoutes.forgotPassword.generate()}
                                        className="self-center text-muted-foreground text-ui underline-offset-4 hover:text-foreground hover:underline"
                                    >
                                        {tForgot("link")}
                                    </Link>
                                }
                            />
                        </CardContent>
                    </Card>

                    {signup !== null && (
                        <p className="text-center text-muted-foreground text-ui">
                            {t("noShop")}{" "}
                            <a
                                href={signup}
                                className="font-medium text-link underline-offset-4 hover:underline"
                                data-testid="login-signup"
                            >
                                {t("createShop")}
                            </a>
                        </p>
                    )}

                    <p className="text-center text-muted-foreground text-meta">{t("footerCopyright")}</p>
                </div>
            </main>
        </ClientMessages>
    );
}
