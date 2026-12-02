"use client";

import { mergeMessages, type MessageTree } from "@raayti/shared";
import { NextIntlClientProvider, useLocale, useMessages, useTimeZone } from "next-intl";
import { type ReactNode, useMemo } from "react";

/**
 * Adds a page's own namespaces to the messages its parent provider shipped, so a page sends only
 * what it adds (the shell's copy is not sent again with every page). Carries the parent's locale
 * and time zone, which a client provider does not inherit on its own.
 */
export function MergeMessages({ messages, children }: { messages: MessageTree; children: ReactNode }) {
    const parent = useMessages() as MessageTree;
    const locale = useLocale();
    const timeZone = useTimeZone();
    const merged = useMemo(() => mergeMessages(parent, messages), [parent, messages]);
    return (
        <NextIntlClientProvider locale={locale} timeZone={timeZone} messages={merged}>
            {children}
        </NextIntlClientProvider>
    );
}
