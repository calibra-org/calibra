import { BellOff, MailCheck, ShieldCheck, type LucideIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { LiveHole } from "#/lib/live-hole";
import { routes } from "#/lib/routes";
import { cn } from "#/templates/bazaar/lib/cn";
import { ShopLink } from "#/templates/bazaar/ui/link";

import { UnsubscribeAction, VerifyEmailAction } from "../auth/confirm-actions";
import { OtpLogin } from "../auth/otp-login";
import { BrandMark, type ShopBrand } from "../shell/brand";
import { ButtonLink } from "../ui/button";
import { Skeleton } from "../ui/feedback";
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
export function LoginView({ brand, devInboxUrl }: { brand: ShopBrand; devInboxUrl: string | null }) {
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
            <OtpLogin devInboxUrl={devInboxUrl} />
            <p className={cn("flex items-start gap-2 border-t border-divider pt-4 text-body-sm leading-6 text-muted-foreground")}>
                <ShieldCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-success" />
                <span>{tb("terms", { shop: brand.name })}</span>
            </p>
        </AuthCard>
    );
}

/** The token-dependent part of the two link-landing pages: one large button's height until it streams. */
function LinkActionSkeleton() {
    return <Skeleton className="h-12 w-full rounded-control" />;
}

/**
 * `/verify-email`: confirm the address behind an emailed link (an explicit tap consumes the token).
 * The card is part of the cached shell; the action reads the link's token in a live hole.
 */
export function VerifyEmailView({ token }: { token: Promise<string> }) {
    const t = useTranslations("verifyEmail");
    return (
        <AuthCard mark={<IconMark icon={MailCheck} />} title={t("title")} body={t("body")}>
            <LiveHole fallback={<LinkActionSkeleton />}>
                <VerifyEmailTokenHole token={token} />
            </LiveHole>
        </AuthCard>
    );
}

async function VerifyEmailTokenHole({ token }: { token: Promise<string> }) {
    return <VerifyEmailBody token={await token} />;
}

function VerifyEmailBody({ token }: { token: string }) {
    const t = useTranslations("verifyEmail");
    const tb = useTranslations("bazaar.auth");
    if (token) return <VerifyEmailAction token={token} />;
    return (
        <>
            <Notice tone="danger">{tb("badLink")}</Notice>
            <ButtonLink href={routes.account.profile.generate()} variant="outline" block>
                {t("toAccount")}
            </ButtonLink>
        </>
    );
}

/**
 * `/alerts/unsubscribe`: stop one back-in-stock / price-drop alert from its message link. The card
 * is part of the cached shell; the action reads the link's token in a live hole.
 */
export function UnsubscribeView({ token }: { token: Promise<string | null> }) {
    const t = useTranslations("alerts");
    const tb = useTranslations("bazaar.auth");
    return (
        <AuthCard mark={<IconMark icon={BellOff} />} title={t("unsubscribeTitle")} body={t("unsubscribeBody")}>
            <LiveHole fallback={<LinkActionSkeleton />}>
                <UnsubscribeTokenHole token={token} />
            </LiveHole>
            <ShopLink href={routes.home.generate()} className="self-center text-body font-bold text-accent-ink hover:underline">
                {tb("backToShop")}
            </ShopLink>
        </AuthCard>
    );
}

async function UnsubscribeTokenHole({ token }: { token: Promise<string | null> }) {
    return <UnsubscribeBody token={await token} />;
}

function UnsubscribeBody({ token }: { token: string | null }) {
    const t = useTranslations("alerts");
    return token ? <UnsubscribeAction token={token} /> : <Notice tone="danger">{t("badLink")}</Notice>;
}
