"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";

import { Disclosure } from "#/components/record/disclosure";
import { IconButton } from "#/components/ui/button";
import { X } from "#/icons";
import { formatNumber } from "#/lib/format";
import { type ContextKey, contextChipKeys, failedRequestLabel, type SupportContext } from "#/lib/support/context";

/**
 * «اطلاعات پیوست‌شده» (`docs/support.md` §2 step 8): everything the ticket carries about where the
 * member was, each as a chip they can remove before sending. Collapsed by default with a count, so it
 * never crowds the form, and always visible, so nothing is sent behind the member's back.
 */
export function ContextChips({ context, onRemove }: { context: SupportContext; onRemove: (key: ContextKey) => void }) {
    const t = useTranslations("Support.new.context");
    const locale = useLocale() as Locale;
    const roleT = useTranslations("Roles");
    const keys = contextChipKeys(context);
    if (keys.length === 0) return null;
    const value = (key: ContextKey): string => {
        if (key === "failed_requests")
            return t("failedCount", { count: formatNumber(context.failed_requests?.length ?? 0, locale) });
        if (key === "role" && context.role)
            return context.role === "owner" || context.role === "admin" || context.role === "staff"
                ? roleT(context.role)
                : context.role;
        return String(context[key] ?? "");
    };
    return (
        <Disclosure label={t("title")} summary={t("summary", { count: formatNumber(keys.length, locale) })}>
            <p className="text-meta text-muted-foreground">{t("explain")}</p>
            <ul className="flex flex-wrap gap-1.5">
                {keys.map((key) => (
                    <li
                        key={key}
                        className="inline-flex h-7 max-w-full items-center gap-1 rounded-md bg-muted ps-2 pe-1 text-meta"
                        title={
                            key === "failed_requests"
                                ? (context.failed_requests ?? []).map(failedRequestLabel).join("\n")
                                : undefined
                        }
                    >
                        <span className="text-muted-foreground">{t(`keys.${key}`)}</span>
                        <bdi
                            className="max-w-56 truncate text-foreground"
                            dir={key === "page" || key === "screen" ? "ltr" : undefined}
                        >
                            {value(key)}
                        </bdi>
                        <IconButton
                            variant="ghost"
                            size="xs"
                            aria-label={t("remove", { name: t(`keys.${key}`) })}
                            onClick={() => onRemove(key)}
                        >
                            <X className="size-3" aria-hidden="true" />
                        </IconButton>
                    </li>
                ))}
            </ul>
            {context.failed_requests && context.failed_requests.length > 0 ? (
                <ul className="flex flex-col gap-0.5 rounded-md bg-inset px-3 py-2 text-meta text-muted-foreground">
                    {context.failed_requests.map((entry) => (
                        <li key={`${entry.at}-${entry.path}`} dir="ltr" className="truncate text-start font-mono">
                            {failedRequestLabel(entry)}
                            {entry.request_id ? ` · ${entry.request_id}` : ""}
                        </li>
                    ))}
                </ul>
            ) : null}
        </Disclosure>
    );
}
