import { BellOff, MailCheck, type LucideIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { LiveHole } from "#/lib/live-hole";
import { routes } from "#/lib/routes";
import { ShopLink } from "#/templates/bazaar/ui/link";

import { UnsubscribeAction, VerifyEmailAction } from "../auth/confirm-actions";
import { LoginAside } from "../auth/login-aside";
import type { LoginLayout } from "../auth/login-design";
import { LoginPattern } from "../auth/login-pattern";
import { OtpLogin } from "../auth/otp-login";
import type { ShopBrand } from "../shell/brand";
import { ButtonLink } from "../ui/button";
import { Skeleton } from "../ui/feedback";
import { Container } from "../ui/layout";
import { Notice } from "../ui/notice";

/**
 * The centred auth column (max 400px): on phones a flat white page under the focus header, from
 * `sm` a bordered card on the muted canvas. `mark` is an icon tile.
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
 * `/login`: the phone → code flow, one form for signing in and signing up (a new number gets an
 * account on its first code). The merchant picks the wide-screen layout in the Composer, on the
 * sign-in page's own settings: `split` (the form beside a patterned panel in the shop's colour) or `centered` (one card on
 * a patterned ground). Phones get the same flat page either way: the form, then what waits behind it.
 */
export function LoginView({ brand, layout, devInboxUrl }: { brand: ShopBrand; layout: LoginLayout; devInboxUrl: string | null }) {
    const tb = useTranslations("bazaar.auth");
    const form = (
        <>
            <OtpLogin devInboxUrl={devInboxUrl} />
            <p className="text-body-sm text-pretty text-muted-foreground">{tb("terms", { shop: brand.name })}</p>
        </>
    );
    if (layout === "centered") {
        return (
            <div
                data-login-layout="centered"
                className="relative isolate bg-surface sm:grid sm:min-h-[calc(100dvh-3.5rem)] sm:place-items-center sm:bg-accent-soft sm:px-4 sm:py-12 md:min-h-[calc(100dvh-4rem)]"
            >
                <LoginPattern className="-z-10 hidden text-accent opacity-60 sm:block" />
                <div className="flex w-full flex-col gap-6 px-4 pt-8 pb-10 sm:max-w-[28rem] sm:rounded-banner sm:bg-surface sm:p-10 sm:shadow-popover">
                    {form}
                    <div className="border-t border-divider pt-6">
                        <LoginAside tone="plain" shop={brand.name} />
                    </div>
                </div>
            </div>
        );
    }
    return (
        <div data-login-layout="split" className="bg-surface">
            <Container className="grid lg:min-h-[calc(100dvh-4rem)] lg:grid-cols-2 lg:gap-8 lg:py-6">
                <div className="mx-auto flex w-full max-w-[25rem] flex-col gap-6 pt-8 pb-10 lg:justify-center lg:py-6">
                    {form}
                    <div className="border-t border-divider pt-6 lg:hidden">
                        <LoginAside tone="plain" shop={brand.name} />
                    </div>
                </div>
                <aside className="relative isolate hidden overflow-hidden rounded-banner bg-accent p-10 text-accent-foreground lg:flex lg:flex-col lg:justify-end">
                    {/* Fades out behind the text, which stays on the plain colour. */}
                    <LoginPattern className="-z-10 mask-b-from-45% mask-b-to-75%" />
                    <LoginAside tone="panel" shop={brand.name} />
                </aside>
            </Container>
        </div>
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
