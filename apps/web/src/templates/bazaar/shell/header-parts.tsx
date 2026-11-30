"use client";

import { ArrowRight, LogOut, Package, ShoppingCart, UserRound, Heart, MapPin, ChevronDown } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { logout } from "#/actions/auth";
import { useCart } from "#/lib/client/use-cart";
import { useSession } from "#/lib/client/use-session";
import { localDigits } from "#/lib/format";
import { Link, usePathname, useRouter } from "#/lib/i18n/navigation";
import { cn } from "#/templates/bazaar/lib/cn";

import { Menu } from "../ui/menu";
import { buttonClasses, FOCUS_RING, iconButtonClasses, localizedCountLabel } from "../ui/styles";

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
 * The header's layout height never changes: the nav row is an overlay hanging under the main row
 * that slides with a transform, and a static spacer holds its place in the page flow. Animating its
 * height instead moves the page, scroll anchoring corrects `scrollY`, and that correction reads as
 * a new scroll that toggles the row back, endlessly. The row also only flips after `NAV_TRAVEL`
 * pixels of travel in one direction, measured from where it last flipped (or the scroll reversed).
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
                    "group/header sticky top-0 z-header bg-surface transition-shadow duration-150",
                    scrolled ? "shadow-header lg:shadow-none" : "border-b border-divider lg:border-b-0",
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
 * The header cart button with the live item count (from the shared cart cache). `hideOnCart` drops
 * it on the cart page itself (the phone header, where it would only point at the current page).
 */
export function CartLink({ className, hideOnCart = false }: { className?: string; hideOnCart?: boolean }) {
    const t = useTranslations("bazaar.shell");
    const locale = useLocale();
    const pathname = usePathname();
    const { count } = useCart();
    const badge = localizedCountLabel(count, locale);
    if (hideOnCart && pathname === "/cart") return null;
    return (
        <Link
            href="/cart"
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
        </Link>
    );
}

/**
 * The desktop account control: "sign in | sign up" for guests; for shoppers a menu (hover or click)
 * with their name and phone, orders, lists, addresses and sign out.
 */
export function AccountMenu() {
    const t = useTranslations("bazaar.shell");
    const tn = useTranslations("accountNav");
    const locale = useLocale();
    const pathname = usePathname();
    const { session } = useSession();

    if (!session) {
        return (
            <Link
                href={`/login?next=${encodeURIComponent(pathname)}`}
                className={buttonClasses({ variant: "outline", size: "md", className: "gap-2" })}
            >
                <UserRound aria-hidden="true" className="size-5" />
                {t("signInOrUp")}
            </Link>
        );
    }

    return (
        <Menu
            openOnHover
            trigger={
                <button
                    type="button"
                    aria-label={t("accountMenu")}
                    className={cn("inline-flex h-11 items-center gap-1 rounded-control px-2 hover:bg-muted", FOCUS_RING)}
                >
                    <UserRound aria-hidden="true" className="size-6" />
                    <ChevronDown aria-hidden="true" className="size-4 text-muted-foreground" />
                </button>
            }
            header={
                <Link
                    href="/account"
                    className="mb-1 flex flex-col rounded-control border-b border-divider px-3 py-2.5 hover:bg-muted"
                >
                    <span className="truncate text-body font-bold">{session.name ?? tn("guestName")}</span>
                    {session.phone ? (
                        <span dir="ltr" className="text-start text-body-sm text-muted-foreground tabular-nums">
                            {localDigits(session.phone, locale)}
                        </span>
                    ) : null}
                </Link>
            }
            entries={[
                {
                    label: tn("orders"),
                    icon: <Package aria-hidden="true" className="size-5 text-muted-foreground" />,
                    href: "/account/orders",
                },
                {
                    label: tn("lists"),
                    icon: <Heart aria-hidden="true" className="size-5 text-muted-foreground" />,
                    href: "/account/lists",
                },
                {
                    label: tn("addresses"),
                    icon: <MapPin aria-hidden="true" className="size-5 text-muted-foreground" />,
                    href: "/account/addresses",
                },
                { kind: "separator" },
                {
                    label: tn("logout"),
                    icon: <LogOut aria-hidden="true" className="size-5" />,
                    tone: "danger",
                    onSelect: () => void logout(),
                },
            ]}
        />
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
                else router.push("/");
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
    return <>{pathname === "/" ? home : inner}</>;
}
