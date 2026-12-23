"use client";

import { ArrowRight, ShoppingCart, UserRound } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { useCart } from "#/lib/client/use-cart";
import { useHydrated } from "#/lib/client/use-hydrated";
import { useSession } from "#/lib/client/use-session";
import { usePathname, useRouter } from "#/lib/i18n/navigation";
import { routes } from "#/lib/routes";
import { cn } from "#/templates/bazaar/lib/cn";
import { ShopLink } from "#/templates/bazaar/ui/link";

import { IconLink } from "../ui/button";
import { LabelSkeleton } from "../ui/feedback";
import { buttonClasses, iconButtonClasses, localizedCountLabel } from "../ui/styles";

import { ACCOUNT_TRIGGER_CLASS, AccountTriggerIcons, LazyAccountMenu } from "./desktop-lazy";
import { rememberHint, SIGNED_IN_KEY } from "./shopper-hint";

/** Scroll travel (px, in one direction) before the desktop nav row hides or returns. */
const NAV_TRAVEL = 48;
/** Above this scroll depth the desktop nav row always shows. */
const NAV_PIN_DEPTH = 160;

/**
 * The sticky header frame. Below `lg` the header simply sticks. From `lg` the nav row slides away
 * while scrolling down and returns on scroll up (the main row with search stays), and a soft shadow
 * appears once the page has scrolled. `--nav-h` follows, so sticky sidebars and tabs below the
 * header (`top-(--sticky-top)`) move with it.
 *
 * On phones the header takes no space of its own: `--shell-head` (its height on this page, in
 * `styles.css`) comes off its margin and `<main>` pads by the same amount. The header is taller on
 * the home page and absent on a product page; this way `<main>` starts at the top on all of them,
 * so moving between them never shifts it.
 *
 * The header's layout height never changes: the nav row is an overlay hanging under the main row
 * that slides with a transform, and a static spacer holds its place in the page flow. Animating its
 * height instead moves the page, scroll anchoring corrects `scrollY`, and that correction reads as
 * a new scroll that toggles the row back, endlessly. The row also only flips after `NAV_TRAVEL`
 * pixels of travel in one direction, measured from where it last flipped (or the scroll reversed).
 *
 * The bottom hairline is a pseudo-element so it never changes the header's height: always on below
 * `lg`, and on desktop only while the nav row (which carries its own border) is slid away.
 */
export function HeaderFrame({ children }: { children: ReactNode }) {
    const [scrolled, setScrolled] = useState(false);
    const [navHidden, setNavHidden] = useState(false);
    const anchor = useRef(0);
    const hidden = useRef(false);

    useEffect(() => {
        anchor.current = window.scrollY;
        const flip = (next: boolean, y: number) => {
            hidden.current = next;
            anchor.current = y;
            setNavHidden(next);
        };
        const onScroll = () => {
            const y = window.scrollY;
            setScrolled(y > 4);
            if (y <= NAV_PIN_DEPTH) {
                if (hidden.current) flip(false, y);
                anchor.current = y;
                return;
            }
            const travel = y - anchor.current;
            if (hidden.current ? travel > 0 : travel < 0) {
                anchor.current = y;
            } else if (Math.abs(travel) >= NAV_TRAVEL) {
                flip(!hidden.current, y);
            }
        };
        onScroll();
        window.addEventListener("scroll", onScroll, { passive: true });
        return () => window.removeEventListener("scroll", onScroll);
    }, []);

    useEffect(() => {
        const root = document.documentElement.style;
        if (navHidden) root.setProperty("--nav-h", "0rem");
        else root.removeProperty("--nav-h");
    }, [navHidden]);

    return (
        <>
            <header
                data-nav-hidden={navHidden || undefined}
                data-scrolled={scrolled || undefined}
                className={cn(
                    "group/header sticky top-0 z-header -mb-(--shell-head) bg-surface pt-[env(safe-area-inset-top,0px)] transition-shadow duration-150",
                    "after:pointer-events-none after:absolute after:inset-x-0 after:bottom-0 after:h-px after:bg-divider after:transition-opacity after:duration-150 after:content-['']",
                    "lg:after:opacity-0 lg:data-nav-hidden:after:opacity-100",
                    scrolled && "shadow-header lg:shadow-none lg:data-nav-hidden:shadow-header",
                )}
            >
                {children}
            </header>
            <div aria-hidden="true" className="hidden lg:block lg:h-11" />
        </>
    );
}

/**
 * The desktop nav row: an overlay hanging under the main row (the frame's spacer holds its place in
 * the flow), slid up behind the main row while the header frame reports `data-nav-hidden`.
 */
export function HeaderNavRow({ children }: { children: ReactNode }) {
    return (
        <div className="absolute inset-x-0 top-full -z-10 hidden h-11 border-y border-divider bg-surface transition-[translate,opacity,box-shadow] duration-250 ease-(--ease-out-expo) group-data-scrolled/header:shadow-header group-data-nav-hidden/header:pointer-events-none group-data-nav-hidden/header:-translate-y-full group-data-nav-hidden/header:opacity-0 lg:block">
            {children}
        </div>
    );
}

/**
 * The header cart button with the live item count (from the shared cart cache, shown once hydrated).
 * `hideOnCart` drops it on the cart page itself (the phone header, where it would only point at the
 * current page).
 */
export function CartLink({ className, hideOnCart = false }: { className?: string; hideOnCart?: boolean }) {
    const t = useTranslations("bazaar.shell");
    const locale = useLocale();
    const pathname = usePathname();
    const hydrated = useHydrated();
    const cart = useCart();
    const count = hydrated ? cart.count : 0;
    const badge = localizedCountLabel(count, locale);
    if (hideOnCart && routes.cart.matches(pathname)) return null;
    return (
        <ShopLink
            href={routes.cart.generate()}
            aria-label={count > 0 ? t("cartWithCount", { count }) : t("nav.cart")}
            className={cn(iconButtonClasses({ size: "lg" }), className)}
        >
            <ShoppingCart aria-hidden="true" className="size-6" />
            {badge ? (
                <span
                    aria-hidden="true"
                    className="absolute -end-0.5 top-0 grid h-5 min-w-5 place-items-center rounded-pill bg-accent px-1 text-caption leading-none font-bold text-accent-foreground ring-2 ring-surface tabular-nums"
                >
                    {badge}
                </span>
            ) : null}
        </ShopLink>
    );
}

/**
 * The desktop account control: "sign in | sign up" for guests; for shoppers a menu (hover or click)
 * with their name and phone, orders, lists, addresses and sign out (`SignedInAccountMenu`, loaded on
 * desktop only).
 */
export function AccountMenu() {
    const t = useTranslations("bazaar.shell");
    const pathname = usePathname();
    const { session, signedIn, known } = useSession();
    useEffect(() => {
        if (known) rememberHint(SIGNED_IN_KEY, signedIn);
    }, [known, signedIn]);

    /**
     * The cached page cannot know who is looking until the session streams in. Until then the button
     * is the guest's with a skeleton for its label or, in a browser that was signed in last time
     * (`<html data-shopper>`), the account menu's button: whichever is about to take its place, at
     * its size. Both lead to the account: the proxy sends a guest on to the sign-in, so an early
     * click is right for everyone.
     */
    if (!known) {
        const account = routes.account.overview.generate();
        return (
            <>
                <ShopLink
                    href={account}
                    aria-label={t("nav.account")}
                    className={buttonClasses({ variant: "outline", size: "md", className: "gap-2 in-data-shopper:hidden" })}
                >
                    <UserRound aria-hidden="true" className="size-5" />
                    <LabelSkeleton>{t("signInOrUp")}</LabelSkeleton>
                </ShopLink>
                <ShopLink
                    href={account}
                    aria-label={t("accountMenu")}
                    className={cn(ACCOUNT_TRIGGER_CLASS, "hidden in-data-shopper:inline-flex")}
                >
                    <AccountTriggerIcons />
                </ShopLink>
            </>
        );
    }

    if (!session) {
        return (
            <ShopLink
                href={routes.login.generate(undefined, { next: pathname })}
                className={buttonClasses({ variant: "outline", size: "md", className: "gap-2" })}
            >
                <UserRound aria-hidden="true" className="size-5" />
                {t("signInOrUp")}
            </ShopLink>
        );
    }

    return <LazyAccountMenu session={session} />;
}

/**
 * The phone home header's account button: the account area for a signed-in shopper, sign-in for a
 * guest. Reads the session from the query cache (seeded after the cached shell streams), so the
 * header itself stays the same for every shopper.
 */
export function MobileAccountLink() {
    const t = useTranslations("bazaar.shell");
    const { signedIn, known } = useSession();
    /** Unknown yet: the account link is right for everyone (the proxy sends a guest to the sign-in). */
    const toAccount = signedIn || !known;
    return (
        <IconLink
            href={toAccount ? routes.account.overview.generate() : routes.login.generate()}
            label={toAccount ? t("nav.account") : t("signIn")}
            size="lg"
        >
            <UserRound aria-hidden="true" className="size-6" />
        </IconLink>
    );
}

/** The mobile inner-page back button: history back when there is history, else home. */
export function BackButton({ className }: { className?: string }) {
    const t = useTranslations("bazaar.common");
    const router = useRouter();
    return (
        <button
            type="button"
            aria-label={t("back")}
            onClick={() => {
                if (window.history.length > 1) router.back();
                else router.push(routes.home.generate());
            }}
            className={cn(iconButtonClasses({ size: "lg" }), className)}
        >
            <ArrowRight aria-hidden="true" className="size-5.5 ltr:-scale-x-100" />
        </button>
    );
}

/** Renders `home` on the home page and `inner` everywhere else (the mobile header's two layouts). */
export function HomeSwitch({ home, inner }: { home: ReactNode; inner: ReactNode }) {
    const pathname = usePathname();
    return <>{routes.home.matches(pathname) ? home : inner}</>;
}
