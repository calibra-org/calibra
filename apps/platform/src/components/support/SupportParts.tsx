"use client";

import { blockDirection, type LightInline, type LightList, parseLightMarkdown } from "@raayti/shared/light-markdown";
import { useLocale, useTranslations } from "next-intl";
import { Fragment, type ReactNode, useEffect, useState } from "react";

import { StatusPill } from "#/components/StatusPill";
import { Avatar, AvatarFallback, AvatarImage } from "#/components/ui/avatar";
import { TabCount } from "#/components/ui/tab-count";
import { ArrowDown, ArrowUp, Check, Clock, Copy, Minus, TriangleAlert } from "#/icons";
import { copyText } from "#/lib/clipboard";
import { formatChipCount, formatNumber, localizeDigits } from "#/lib/format";
import { Link, usePathname } from "#/lib/i18n/navigation";
import { useSupportCounts } from "#/lib/queries/support";
import { routes } from "#/lib/routes";
import { slaCountdown, splitMinutes, supportPriorityTone, supportStatusTone } from "#/lib/support";
import type { SupportPresence, SupportSla } from "#/lib/types";
import { cn } from "#/lib/utils";

type SupportT = ReturnType<typeof useTranslations<"Support">>;

/** The ticket's status as an operator reads it (the internal status, not the shop's label). */
export function SupportStatusPill({ status }: { status: string }) {
    const t = useTranslations("Support");
    return <StatusPill tone={supportStatusTone(status)}>{t(`status.${status}` as never)}</StatusPill>;
}

/**
 * Priority as a glyph plus its word (never colour alone): a filled warning triangle for urgent, an
 * up arrow for high, a dash for normal, a down arrow for low.
 */
export function PriorityGlyph({ priority, showLabel = false }: { priority: string; showLabel?: boolean }) {
    const t = useTranslations("Support");
    const tone = supportPriorityTone(priority);
    const label = t(`priority.${priority}` as never);
    let Icon = Minus;
    if (priority === "urgent") Icon = TriangleAlert;
    else if (priority === "high") Icon = ArrowUp;
    else if (priority === "low") Icon = ArrowDown;
    return (
        <span
            className={cn(
                "inline-flex items-center gap-1 text-xs",
                tone === "danger" && "font-medium text-danger",
                tone === "warning" && "text-warning",
                tone === "neutral" && "text-muted-foreground",
            )}
            title={showLabel ? undefined : label}
        >
            <Icon className="size-3.5 shrink-0" aria-hidden="true" />
            {showLabel ? <span>{label}</span> : <span className="sr-only">{label}</span>}
        </span>
    );
}

/** «۲ ساعت ۵ دقیقه»-style compact duration from minutes. */
export function formatDuration(minutes: number, t: SupportT, locale: string): string {
    const parts = splitMinutes(minutes);
    if (parts.days > 0) {
        return t("duration.daysHours", { d: formatNumber(parts.days, locale), h: formatNumber(parts.hours, locale) });
    }
    if (parts.hours > 0) {
        return t("duration.hoursMinutes", { h: formatNumber(parts.hours, locale), m: formatNumber(parts.minutes, locale) });
    }
    return t("duration.minutes", { m: formatNumber(parts.minutes, locale) });
}

/** Re-renders once a minute so countdowns stay honest between polls. */
export function useMinuteClock(): Date {
    const [now, setNow] = useState(() => new Date());
    useEffect(() => {
        const id = window.setInterval(() => setNow(new Date()), 30_000);
        return () => window.clearInterval(id);
    }, []);
    return now;
}

/**
 * The SLA chip: time left on the active target («۴۵ دقیقه مانده») or overdue («۲ ساعت گذشته»), its
 * tone paired with that text, and «متوقف» while the clock waits on the shop. The target name is the
 * title (first response / next response / resolution).
 */
export function SlaChip({ sla, now, compact = false }: { sla: SupportSla; now: Date; compact?: boolean }) {
    const t = useTranslations("Support");
    const locale = useLocale();
    const reading = slaCountdown(sla, now);
    const target = sla.target ? t(`slaTarget.${sla.target}` as never) : undefined;
    if (reading.state === "none") return <span className="text-faint text-xs">—</span>;
    if (reading.state === "paused") {
        return (
            <span className="inline-flex items-center gap-1 text-muted-foreground text-xs" title={target}>
                <Clock className="size-3.5" aria-hidden="true" />
                {t("sla.paused")}
            </span>
        );
    }
    const minutes = reading.minutes ?? 0;
    const text = reading.overdue
        ? t(compact ? "sla.overdueShort" : "sla.overdue", { d: formatDuration(Math.abs(minutes), t, locale) })
        : t(compact ? "sla.leftShort" : "sla.left", { d: formatDuration(minutes, t, locale) });
    return (
        <span
            className={cn(
                "inline-flex items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-0.5 font-medium text-xs tabular-nums ring-1 ring-inset",
                reading.tone === "danger" && "bg-danger-subtle text-danger ring-danger-border",
                reading.tone === "warning" && "bg-warning-subtle text-warning ring-warning-border",
                reading.tone === "neutral" && "bg-inset text-muted-foreground ring-border",
            )}
            title={target}
        >
            <Clock className="size-3 shrink-0" aria-hidden="true" />
            {text}
        </span>
    );
}

/**
 * Who else is on the ticket: a yellow dot while viewing, red while typing, each with the operator's
 * name in the title and for screen readers. `selfId` is left out.
 */
export function PresenceDots({ presence, selfId }: { presence: readonly SupportPresence[]; selfId?: number }) {
    const t = useTranslations("Support");
    const others = presence.filter((p) => p.platform_user_id !== selfId);
    if (others.length === 0) return null;
    return (
        <span className="inline-flex items-center gap-0.5">
            {others.map((p) => {
                const label = t(p.state === "typing" ? "presence.typing" : "presence.viewing", { name: p.name ?? "—" });
                return (
                    <span
                        key={p.platform_user_id}
                        title={label}
                        className={cn("size-2 rounded-full ring-2 ring-card", p.state === "typing" ? "bg-danger" : "bg-warning")}
                    >
                        <span className="sr-only">{label}</span>
                    </span>
                );
            })}
        </span>
    );
}

/** An operator's or member's face: their photo when they have one, else their initials. */
export function NameAvatar({
    name,
    src,
    className,
}: {
    name: string | null | undefined;
    src?: string | null;
    className?: string;
}) {
    const initials = (name ?? "?")
        .trim()
        .split(/\s+/u)
        .slice(0, 2)
        .map((word) => word.charAt(0))
        .join("");
    return (
        <Avatar aria-hidden="true" className={cn("size-6 shrink-0", className)}>
            {src ? <AvatarImage src={src} alt="" decoding="async" className="object-cover" /> : null}
            <AvatarFallback className="bg-avatar font-medium text-[10px] text-avatar-foreground">
                {initials || "?"}
            </AvatarFallback>
        </Avatar>
    );
}

const SECTIONS = [
    { key: "inbox", href: routes.support.inbox.generate() },
    { key: "incidents", href: routes.support.incidents.generate() },
    { key: "features", href: routes.support.features.generate() },
    { key: "reports", href: routes.support.reports.generate() },
    { key: "settings", href: routes.support.settings.generate() },
] as const;

/**
 * The Support area's own links (inbox, incidents, feature requests, reports, settings) as quiet
 * pills under the page header, so the inbox's view strip stays the page's one underline strip. The
 * inbox pill carries the operator's unread badge (mentions + new tickets).
 */
export function SupportSubnav() {
    const t = useTranslations("Support");
    const locale = useLocale();
    const pathname = usePathname();
    const counts = useSupportCounts();
    const badge = counts.data ? counts.data.badge.mentions + counts.data.badge.new_tickets : undefined;
    return (
        <nav aria-label={t("nav.label")} className="-mt-2 flex flex-wrap items-center gap-1">
            {SECTIONS.map((section) => {
                const active =
                    section.key === "inbox"
                        ? pathname === section.href || /^\/support\/\d+$/u.test(pathname)
                        : pathname.startsWith(section.href);
                return (
                    <Link
                        key={section.key}
                        href={section.href}
                        aria-current={active ? "page" : undefined}
                        className={cn(
                            "inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-xs outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                            active
                                ? "bg-selected font-medium text-selected-foreground"
                                : "text-muted-foreground hover:bg-accent hover:text-foreground",
                        )}
                    >
                        {t(`nav.${section.key}`)}
                        {section.key === "inbox" ? (
                            <TabCount
                                count={badge}
                                format={(n) => formatChipCount(n, locale)}
                                title={t("nav.badge")}
                                className={cn(
                                    "rounded-full px-1.5 text-[11px] leading-4",
                                    badge ? "bg-primary text-primary-foreground" : "bg-inset text-muted-foreground",
                                )}
                            />
                        ) : null}
                    </Link>
                );
            })}
        </nav>
    );
}

/**
 * A support message body (`docs/support.md` §5 "Body format"): the shared light-markdown parser
 * gives a node tree (never HTML) and this draws it with the console's `light-body` styles (the
 * shop dashboard's look, its own tokens). Each paragraph, quote and list item carries its own
 * `dir` (the writer's choice, else its first letter), so a Persian line reads right to left inside
 * an English page and the reverse, with list markers on the item's own side; code is always left
 * to right, with its language and a copy button.
 */
export function LightBody({ source, className }: { source: string; className?: string }) {
    const blocks = parseLightMarkdown(source);
    return (
        <div className={cn("light-body", className)}>
            {blocks.map((block, index) => {
                const key = `${block.type}-${index}`;
                switch (block.type) {
                    case "code_block":
                        return <CodeBlock key={key} lang={block.lang} text={block.text} />;
                    case "quote":
                        return (
                            <blockquote key={key} dir={blockDirection(block) ?? undefined}>
                                {inline(block.children)}
                            </blockquote>
                        );
                    case "list":
                        return <ListBlock key={key} list={block} />;
                    case "paragraph":
                        return (
                            <p key={key} dir={blockDirection(block) ?? undefined}>
                                {inline(block.children)}
                            </p>
                        );
                }
            })}
        </div>
    );
}

function CodeBlock({ lang, text }: { lang: string | null; text: string }) {
    const label = lang && lang !== "plaintext" && lang !== "text" ? lang : null;
    return (
        <div className="lb-code" dir="ltr">
            {label === null ? (
                <CodeCopyButton text={text} />
            ) : (
                <div className="lb-code-head">
                    <span>{label}</span>
                    <CodeCopyButton text={text} />
                </div>
            )}
            <pre>
                <code>{text}</code>
            </pre>
        </div>
    );
}

/** Copies a code block: the console's copy toast, and a check on the button for two seconds. */
function CodeCopyButton({ text }: { text: string }) {
    const t = useTranslations("Support");
    const [copied, setCopied] = useState(false);
    useEffect(() => {
        if (!copied) return;
        const timer = window.setTimeout(() => setCopied(false), 2000);
        return () => window.clearTimeout(timer);
    }, [copied]);
    const label = copied ? t("code.copied") : t("code.copy");
    return (
        <button
            type="button"
            className="lb-code-copy inline-flex h-6 items-center gap-1 rounded-sm px-1.5 font-sans text-micro text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
            data-copied={copied ? "" : undefined}
            aria-label={label}
            title={label}
            onClick={() => {
                setCopied(true);
                void copyText(text, t("code.copied"), t("code.copyFailed"));
            }}
        >
            {copied ? <Check className="size-3.5" aria-hidden="true" /> : <Copy className="size-3.5" aria-hidden="true" />}
            <span aria-live="polite">{copied ? label : null}</span>
        </button>
    );
}

/** A list's direction follows its first item; each item takes its own. */
function ListBlock({ list }: { list: LightList }) {
    const List = list.ordered ? "ol" : "ul";
    const first = list.items[0];
    return (
        <List dir={first ? (blockDirection(first) ?? undefined) : undefined} start={list.ordered ? list.start : undefined}>
            {list.items.map((item, index) => (
                // oxlint-disable-next-line react/no-array-index-key -- list items have no identity beyond their position in an immutable message
                <li key={index} dir={blockDirection(item) ?? undefined}>
                    {inline(item.children)}
                    {item.list ? <ListBlock list={item.list} /> : null}
                </li>
            ))}
        </List>
    );
}

function inline(nodes: LightInline[]): ReactNode {
    return nodes.map((node, index) => {
        switch (node.type) {
            case "strong":
                return <strong key={index}>{inline(node.children)}</strong>;
            case "code":
                return (
                    <code key={index} dir="ltr">
                        {node.text}
                    </code>
                );
            case "link":
                return (
                    <a key={index} href={node.href} target="_blank" rel="noopener noreferrer nofollow" dir="ltr">
                        {node.text}
                    </a>
                );
            case "break":
                return <br key={index} />;
            default:
                return <Fragment key={index}>{node.text}</Fragment>;
        }
    });
}

/** A localized `{ fa, en }` name in the console's locale (fa falls back to en and the reverse). */
export function localizedName(name: { fa: string; en: string } | null | undefined, locale: string, fallback = ""): string {
    if (!name) return fallback;
    return (locale === "fa" ? name.fa || name.en : name.en || name.fa) || fallback;
}

/** A ticket number in the locale's digits without grouping: «۱۰۰۴», never «۱٬۰۰۴» (it is an id, not a quantity). */
export function ticketNumber(n: number, locale: string): string {
    return localizeDigits(String(n), locale);
}
