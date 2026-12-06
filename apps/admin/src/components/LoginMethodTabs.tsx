"use client";

import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "#/components/ui/tabs";

import type { LoginMethod } from "./LoginForm";
import { PhoneLoginForm } from "./PhoneLoginForm";

interface LoginMethodTabsProps {
    locale: string;
    /** Where to go once signed in (already sanitized server-side). */
    next: string;
    defaultMethod: LoginMethod;
    /** The email + password form, rendered by `LoginForm` so it stays in the page's own chunk. */
    emailForm: ReactNode;
}

/**
 * The mobile / email tabs of the sign-in card. Its own module so `LoginForm` can load it on demand:
 * while `ADMIN_PHONE_LOGIN` is off (the default) the tabs and the phone form never reach the login
 * page's first-load JS.
 */
export function LoginMethodTabs({ locale, next, defaultMethod, emailForm }: LoginMethodTabsProps) {
    const t = useTranslations("Login");
    return (
        <Tabs defaultValue={defaultMethod}>
            <TabsList className="w-full" aria-label={t("methodLabel")}>
                <TabsTrigger value="mobile" className="flex-1">
                    {t("tabMobile")}
                </TabsTrigger>
                <TabsTrigger value="email" className="flex-1">
                    {t("tabEmail")}
                </TabsTrigger>
            </TabsList>
            <TabsContent value="mobile">
                <PhoneLoginForm locale={locale} next={next} />
            </TabsContent>
            <TabsContent value="email">{emailForm}</TabsContent>
        </Tabs>
    );
}
