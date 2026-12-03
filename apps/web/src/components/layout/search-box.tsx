"use client";

import { cn } from "@raayti/shared";
import { Search } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { type FormEvent, useEffect, useId, useRef, useState } from "react";

import { useMoney } from "#/components/money";
import { useRouter } from "#/lib/i18n/navigation";
import { routes } from "#/lib/routes";

interface Suggestion {
    id: number;
    name: string;
    slug: string;
    image: string | null;
    price: number | null;
}

/**
 * Header search with live suggestions (debounced `GET /api/suggest`, which proxies the catalog's
 * `search`). Full keyboard support: ↑/↓ move through suggestions, Enter opens one (or submits the
 * query to the search page), Escape closes. It is a real `<form>`, so it works before hydration too.
 */
export function SearchBox({ className, autoFocus = false }: { className?: string; autoFocus?: boolean }) {
    const t = useTranslations("search");
    const locale = useLocale();
    const router = useRouter();
    const { format } = useMoney();
    const listId = useId();
    const [query, setQuery] = useState("");
    const [items, setItems] = useState<Suggestion[]>([]);
    const [open, setOpen] = useState(false);
    const [active, setActive] = useState(-1);
    const boxRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const q = query.trim();
        if (q.length < 2) {
            setItems([]);
            return;
        }
        const controller = new AbortController();
        const timer = setTimeout(async () => {
            try {
                const res = await fetch(`/api/suggest?q=${encodeURIComponent(q)}&locale=${locale}`, {
                    signal: controller.signal,
                });
                if (!res.ok) return;
                const body = (await res.json()) as { data: Suggestion[] };
                setItems(body.data);
                setActive(-1);
                setOpen(true);
            } catch {
                /** Aborted by the next keystroke, or offline — suggestions are optional. */
            }
        }, 220);
        return () => {
            clearTimeout(timer);
            controller.abort();
        };
    }, [query, locale]);

    useEffect(() => {
        const onClick = (event: MouseEvent) => {
            if (boxRef.current && !boxRef.current.contains(event.target as Node)) setOpen(false);
        };
        document.addEventListener("mousedown", onClick);
        return () => document.removeEventListener("mousedown", onClick);
    }, []);

    const go = (href: string) => {
        setOpen(false);
        router.push(href);
    };

    const onSubmit = (event: FormEvent) => {
        event.preventDefault();
        if (active >= 0 && items[active]) return go(routes.product.generate({ slug: items[active].slug }));
        const q = query.trim();
        if (q) go(routes.search.generate(undefined, { q }));
    };

    return (
        <div ref={boxRef} className={cn("relative", className)}>
            <form
                role="search"
                action={locale === "fa" ? routes.search.generate() : `/${locale}${routes.search.generate()}`}
                onSubmit={onSubmit}
            >
                <label htmlFor={`${listId}-input`} className="sr-only">
                    {t("label")}
                </label>
                <Search
                    aria-hidden="true"
                    className="pointer-events-none absolute start-4 top-1/2 size-4.5 -translate-y-1/2 text-muted-foreground"
                />
                <input
                    id={`${listId}-input`}
                    name="q"
                    type="search"
                    value={query}
                    autoComplete="off"
                    // oxlint-disable-next-line jsx-a11y/no-autofocus -- only the dedicated mobile search page focuses the field, which is the reason the shopper opened it
                    autoFocus={autoFocus}
                    placeholder={t("placeholder")}
                    onChange={(event) => setQuery(event.target.value)}
                    onFocus={() => items.length > 0 && setOpen(true)}
                    onKeyDown={(event) => {
                        if (event.key === "ArrowDown") {
                            event.preventDefault();
                            setOpen(true);
                            setActive((i) => Math.min(items.length - 1, i + 1));
                        } else if (event.key === "ArrowUp") {
                            event.preventDefault();
                            setActive((i) => Math.max(-1, i - 1));
                        } else if (event.key === "Escape") {
                            setOpen(false);
                        }
                    }}
                    role="combobox"
                    aria-expanded={open && query.trim().length >= 2}
                    aria-controls={`${listId}-list`}
                    aria-autocomplete="list"
                    aria-activedescendant={active >= 0 ? `${listId}-opt-${active}` : undefined}
                    className="h-11 w-full rounded-lg border border-transparent bg-muted ps-11 pe-4 text-sm text-foreground outline-none transition placeholder:text-muted-foreground hover:border-border-strong focus:border-accent-ink focus:bg-field focus:ring-4 focus:ring-ring"
                />
            </form>
            {open && query.trim().length >= 2 ? (
                <div className="absolute inset-x-0 top-full z-40 mt-2 animate-fade-in overflow-hidden rounded-xl border border-border bg-raised shadow-pop">
                    <p className="px-4 pt-3 pb-1 text-xs font-semibold text-muted-foreground">{t("suggestions")}</p>
                    <div id={`${listId}-list`} role="listbox" aria-label={t("suggestions")}>
                        {items.length === 0 ? (
                            <p className="px-4 py-3 text-sm text-muted-foreground">{t("noSuggestions")}</p>
                        ) : null}
                        {items.map((item, index) => (
                            <button
                                key={item.id}
                                id={`${listId}-opt-${index}`}
                                type="button"
                                role="option"
                                aria-selected={index === active}
                                aria-label={`${item.name} ${format(item.price)}`}
                                onMouseEnter={() => setActive(index)}
                                onClick={() => go(routes.product.generate({ slug: item.slug }))}
                                className={cn(
                                    "flex w-full items-center gap-3 px-4 py-2.5 text-start text-sm",
                                    index === active ? "bg-muted" : "",
                                )}
                            >
                                <span className="relative size-11 shrink-0 overflow-hidden rounded-md bg-muted">
                                    {item.image ? (
                                        // oxlint-disable-next-line nextjs/no-img-element -- a 40px thumbnail inside a transient dropdown; the bucket already serves a resized variant
                                        <img
                                            src={item.image}
                                            alt=""
                                            className="size-full object-contain p-1 mix-blend-multiply"
                                        />
                                    ) : null}
                                </span>
                                <span className="line-clamp-1 flex-1 text-foreground">{item.name}</span>
                                <span className="shrink-0 text-xs font-semibold text-muted-foreground tabular-nums">
                                    {format(item.price)}
                                </span>
                            </button>
                        ))}
                    </div>
                    <button
                        type="button"
                        onClick={() => go(routes.search.generate(undefined, { q: query.trim() }))}
                        className="w-full border-t border-border px-4 py-3 text-start text-sm font-semibold text-accent-ink hover:bg-muted"
                    >
                        {t("seeAll", { query: query.trim() })}
                    </button>
                </div>
            ) : null}
        </div>
    );
}
