"use client";

import { DirectionProvider } from "@raayti/panel-kit/direction-provider";
import { mergeMessages, type MessageTree } from "@raayti/shared";
import { NextIntlClientProvider, useLocale, useMessages, useTimeZone } from "next-intl";
import NextLink from "next/link";
import { type ComponentProps, createContext, type ReactNode, useContext, useMemo } from "react";

import { getPathname, Link } from "./navigation";

/** The locale of the route (the URL), set by {@link EnglishScope} for the island below it. */
const RouteLocaleContext = createContext<string | null>(null);

/**
 * An English, left-to-right island inside the Persian-first console (`EnglishOnly` renders it).
 * Everything below reads `en`: `useTranslations` gets the English catalog the server picked,
 * `useLocale()` is `en` (so every formatter prints Latin digits, English units and Gregorian
 * dates), Base UI lays out left to right, and the wrapper carries `dir="ltr" lang="en"` (which
 * also swaps the font stack to Inter first, `globals.css`). The page's URL keeps its locale:
 * {@link useRouteLocale} and {@link RouteLink} still point links at it.
 */
export function EnglishScope({ messages, children }: { messages: MessageTree; children: ReactNode }) {
    const outer = useContext(RouteLocaleContext);
    const current = useLocale();
    const parent = useMessages() as MessageTree;
    const timeZone = useTimeZone();
    const merged = useMemo(() => mergeMessages(parent, messages), [parent, messages]);
    return (
        <RouteLocaleContext.Provider value={outer ?? current}>
            <NextIntlClientProvider locale="en" timeZone={timeZone} messages={merged}>
                <DirectionProvider direction="ltr">
                    <div lang="en" dir="ltr">
                        {children}
                    </div>
                </DirectionProvider>
            </NextIntlClientProvider>
        </RouteLocaleContext.Provider>
    );
}

/** The URL's locale, also inside an {@link EnglishScope} (where `useLocale()` answers `en`). */
export function useRouteLocale(): string {
    const scoped = useContext(RouteLocaleContext);
    const current = useLocale();
    return scoped ?? current;
}

type RouteLinkProps = Omit<ComponentProps<typeof Link>, "href" | "locale"> & { href: string };

/**
 * The locale-aware `Link`, kept on the route's locale inside an {@link EnglishScope}: a plain
 * `Link` there would prefix `/en` and drop the operator into the English console. Outside a scope
 * it is exactly `Link`.
 */
export function RouteLink({ href, ...rest }: RouteLinkProps) {
    const scoped = useContext(RouteLocaleContext);
    if (scoped === null) return <Link href={href} {...rest} />;
    return <NextLink href={getPathname({ href, locale: scoped })} {...rest} />;
}
