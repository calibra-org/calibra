"use client";

/** The popover's id; the trigger names it in `popoverTarget`. */
const SHEET_ID = "mk-menu";

interface MobileMenuProps {
    /** The trigger's accessible name («منو»). */
    label: string;
    /** The sheet nav's accessible name, the same as the desktop nav's. */
    navLabel: string;
    links: { href: string; label: string }[];
}

/**
 * The header's menu under 768px: a 44×44 trigger and a native `popover` sheet with the header's own
 * glass (PLAN §3.3b). The platform does the hard parts with no script: Esc and an outside tap close
 * it, focus returns to the trigger, and the trigger exposes its expanded state (`popovertarget`
 * maps to `aria-expanded`). The one thing it does not do is close when a link inside is followed, and
 * an in-page anchor never unloads the page; each link's click handler hides it.
 *
 * The two bars turn into a cross while the sheet is open (180ms; instant under reduced motion),
 * driven by `:popover-open` through `header:has(…)`, so the icon needs no state either. Strings come
 * in as props: there is no `NextIntlClientProvider` (README decision C23).
 */
export function MobileMenu({ label, navLabel, links }: MobileMenuProps) {
    const closeOnFollow = () => document.getElementById(SHEET_ID)?.hidePopover();

    const bar =
        "absolute start-1/2 h-[1.5px] w-[18px] -translate-x-1/2 rtl:translate-x-1/2 rounded-full bg-foreground transition-[top,rotate] duration-[180ms] ease-mk-hover motion-reduce:transition-none";

    return (
        <>
            <button
                type="button"
                popoverTarget={SHEET_ID}
                aria-label={label}
                className="relative grid size-11 place-items-center rounded-full mk-focus-ring transition-colors duration-(--mk-hover-out) mk-hover:bg-accent md:hidden"
            >
                <span
                    aria-hidden
                    className={`${bar} top-[18px] in-[header:has(:popover-open)]:top-[21.25px] in-[header:has(:popover-open)]:rotate-45`}
                />
                <span
                    aria-hidden
                    className={`${bar} top-[24.5px] in-[header:has(:popover-open)]:top-[21.25px] in-[header:has(:popover-open)]:-rotate-45`}
                />
            </button>
            <div
                id={SHEET_ID}
                popover="auto"
                className="inset-x-0 top-(--mk-header-h) bottom-auto m-0 w-full border-0 max-w-none bg-transparent p-0 text-foreground md:hidden"
            >
                <nav aria-label={navLabel} className="mk-glass mk-hairline-b px-(--mk-gutter) pt-2 pb-4">
                    <ul>
                        {links.map((link) => (
                            <li key={link.href}>
                                <a
                                    href={link.href}
                                    onClick={closeOnFollow}
                                    className="flex h-12 items-center rounded-lg px-3 text-mk-title-sm text-foreground mk-focus-ring mk-hover:bg-accent"
                                >
                                    {link.label}
                                </a>
                            </li>
                        ))}
                    </ul>
                </nav>
            </div>
        </>
    );
}
