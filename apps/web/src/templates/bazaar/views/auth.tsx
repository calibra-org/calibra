import { BellOff, MailCheck, ShieldCheck, type LucideIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { cn } from "#/templates/bazaar/lib/cn";
import { ShopLink } from "#/templates/bazaar/ui/link";

import { UnsubscribeAction, VerifyEmailAction } from "../auth/confirm-actions";
import { OtpLogin } from "../auth/otp-login";
import { BrandMark, type ShopBrand } from "../shell/brand";
import { ButtonLink } from "../ui/button";
import { Notice } from "../ui/notice";

/**
 * The centred auth column (max 400px): on phones a flat white page under the focus header, from
 * `sm` a bordered card on the muted canvas. `mark` is the shop's logo/monogram or an icon tile.
 */
function AuthCard({ mark, title, body, children }: { mark: ReactNode; title: string; body?: ReactNode; children: ReactNode }) {
    return (
        <div className="min-h-[calc(100dvh-3.5rem)] bg-surface sm:bg-muted sm:py-12">
            <div className="mx-auto flex w-full max-w-[25rem] flex-col gap-6 px-4 py-8 sm:rounded-banner sm:border sm:border-divider sm:bg-surface sm:p-8 sm:shadow-xs">
                <div className="flex flex-col gap-3">
                    {mark}
                    <h1 className="text-headline font-bold text-foreground">{title}</h1>
                    {body ? <p className="text-body leading-7 text-muted-foreground">{body}</p> : null}
                </div>
                {children}
            </div>
        </div>
    );
}

function IconMark({ icon: Icon }: { icon: LucideIcon }) {
    return (
        <span className="grid size-14 place-items-center rounded-full bg-accent-soft text-accent-ink">
            <Icon aria-hidden="true" className="size-7" />
        </span>
    );
}

/**
 * `/login`: the shop's mark (from `sm`; phones already see it in the focus header), "sign in or sign up", the phone → code flow, and the terms line. One
 * form for both: a new number gets an account on its first code.
 */
export function LoginView({ brand, next, devInboxUrl }: { brand: ShopBrand; next: string; devInboxUrl: string | null }) {
    const t = useTranslations("auth");
    const tb = useTranslations("bazaar.auth");
    return (
        <AuthCard
            mark={
                <div className="max-sm:hidden">
                    <BrandMark brand={brand} />
                </div>
            }
            title={t("title")}
            body={tb("intro")}
        >
            <OtpLogin next={next} devInboxUrl={devInboxUrl} />
            <p className={cn("flex items-start gap-2 border-t border-divider pt-4 text-body-sm leading-6 text-muted-foreground")}>
                <ShieldCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-success" />
                <span>{tb("terms", { shop: brand.name })}</span>
            </p>
        </AuthCard>
    );
}

/** `/verify-email`: confirm the address behind an emailed link (an explicit tap consumes the token). */
export function VerifyEmailView({ token }: { token: string }) {
    const t = useTranslations("verifyEmail");
    const tb = useTranslations("bazaar.auth");
    return (
        <AuthCard mark={<IconMark icon={MailCheck} />} title={t("title")} body={t("body")}>
            {token ? (
                <VerifyEmailAction token={token} />
            ) : (
                <>
                    <Notice tone="danger">{tb("badLink")}</Notice>
                    <ButtonLink href="/account/profile" variant="outline" block>
                        {t("toAccount")}
                    </ButtonLink>
                </>
            )}
        </AuthCard>
    );
}

/** `/alerts/unsubscribe`: stop one back-in-stock / price-drop alert from its message link. */
export function UnsubscribeView({ token }: { token: string | null }) {
    const t = useTranslations("alerts");
    const tb = useTranslations("bazaar.auth");
    return (
        <AuthCard mark={<IconMark icon={BellOff} />} title={t("unsubscribeTitle")} body={t("unsubscribeBody")}>
            {token ? <UnsubscribeAction token={token} /> : <Notice tone="danger">{t("badLink")}</Notice>}
            <ShopLink href="/" className="self-center text-body font-bold text-accent-ink hover:underline">
                {tb("backToShop")}
            </ShopLink>
        </AuthCard>
    );
}
