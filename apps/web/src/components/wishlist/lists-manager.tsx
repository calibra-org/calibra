"use client";

import { ChevronLeft, ChevronRight, Heart, ListPlus, Pencil, Trash2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { type FormEvent, useState, useTransition } from "react";

import { createList, deleteList, renameList } from "#/actions/lists";
import { Button } from "#/components/ui/button";
import { Field, Input } from "#/components/ui/field";
import { useToast } from "#/components/ui/toast";
import type { Wishlist } from "#/lib/data";
import { formatNumber } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { routes } from "#/lib/routes";
import { useActionRunner } from "#/lib/use-action";

/**
 * "لیست‌های من": the default list ("علاقه‌مندی‌ها", what the heart fills) plus the shopper's named
 * lists, each with its count. Named lists can be created, renamed in place and deleted; the default
 * list can't be renamed or deleted.
 */
export function ListsManager({ lists }: { lists: Wishlist[] }) {
    const t = useTranslations("wishlist");
    const run = useActionRunner();
    const toast = useToast();
    const [name, setName] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [pending, startTransition] = useTransition();

    const create = (event: FormEvent) => {
        event.preventDefault();
        if (name.trim() === "") {
            setError(t("nameRequired"));
            return;
        }
        startTransition(async () => {
            const result = await run(() => createList(name));
            if (result.ok) {
                setName("");
                setError(null);
                toast({ tone: "success", title: t("listCreated", { name: result.data.name }) });
            } else setError(result.error);
        });
    };

    return (
        <div className="space-y-6">
            <ul className="divide-y divide-border rounded-xl border border-border bg-surface shadow-card">
                {lists.map((list) => (
                    <ListRow key={list.id} list={list} />
                ))}
            </ul>
            <form
                onSubmit={create}
                className="flex flex-wrap items-end gap-3 rounded-xl border border-border bg-surface p-4 shadow-card"
            >
                <Field label={t("newList")} htmlFor="new-list" error={error} className="min-w-56 flex-1">
                    <Input
                        id="new-list"
                        value={name}
                        maxLength={80}
                        onChange={(event) => setName(event.target.value)}
                        placeholder={t("newListPlaceholder")}
                    />
                </Field>
                <Button type="submit" loading={pending}>
                    <ListPlus aria-hidden="true" className="size-4.5" />
                    {t("create")}
                </Button>
            </form>
        </div>
    );
}

function ListRow({ list }: { list: Wishlist }) {
    const t = useTranslations("wishlist");
    const locale = useLocale();
    const run = useActionRunner();
    const toast = useToast();
    const [editing, setEditing] = useState(false);
    const [name, setName] = useState(list.name);
    const [pending, startTransition] = useTransition();
    const Chevron = locale === "fa" ? ChevronLeft : ChevronRight;

    const save = (event: FormEvent) => {
        event.preventDefault();
        startTransition(async () => {
            const result = await run(() => renameList(list.id, name));
            if (result.ok) setEditing(false);
            else toast({ tone: "error", title: result.error });
        });
    };
    const remove = () =>
        startTransition(async () => {
            const result = await run(() => deleteList(list.id));
            if (result.ok) toast({ tone: "info", title: t("listDeleted", { name: list.name }) });
            else toast({ tone: "error", title: result.error });
        });

    if (editing) {
        return (
            <li className="p-4">
                <form onSubmit={save} className="flex flex-wrap items-center gap-2">
                    <Input
                        aria-label={t("rename")}
                        value={name}
                        maxLength={80}
                        onChange={(event) => setName(event.target.value)}
                        className="min-w-48 flex-1"
                    />
                    <Button type="submit" size="sm" loading={pending}>
                        {t("save")}
                    </Button>
                    <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(false)}>
                        {t("cancel")}
                    </Button>
                </form>
            </li>
        );
    }
    return (
        <li className="flex items-center gap-3 p-4" data-testid="list-row">
            <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent-ink">
                <Heart aria-hidden="true" className={list.is_default ? "size-5 fill-current" : "size-5"} />
            </span>
            <Link href={routes.account.list.generate({ id: list.id })} className="group min-w-0 flex-1">
                <span className="block truncate font-semibold text-foreground group-hover:text-accent-ink">{list.name}</span>
                <span className="text-xs text-muted-foreground">
                    {t("itemCount", { count: list.item_count, formatted: formatNumber(list.item_count, locale) })}
                </span>
            </Link>
            {list.is_default ? null : (
                <>
                    <button
                        type="button"
                        onClick={() => setEditing(true)}
                        aria-label={t("renameList", { name: list.name })}
                        className="grid size-9 place-items-center rounded-md text-muted-foreground hover:bg-muted"
                    >
                        <Pencil aria-hidden="true" className="size-4" />
                    </button>
                    <button
                        type="button"
                        onClick={remove}
                        disabled={pending}
                        aria-label={t("deleteList", { name: list.name })}
                        className="grid size-9 place-items-center rounded-md text-muted-foreground hover:bg-danger-soft hover:text-danger-ink"
                    >
                        <Trash2 aria-hidden="true" className="size-4" />
                    </button>
                </>
            )}
            <Chevron aria-hidden="true" className="size-4 text-muted-foreground" />
        </li>
    );
}
