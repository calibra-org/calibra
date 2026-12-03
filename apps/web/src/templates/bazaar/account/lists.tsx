"use client";

import { useQueryClient } from "@tanstack/react-query";
import { Heart, ListPlus, ListTree, Pencil, Trash2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { type FormEvent, useState, useTransition } from "react";

import { createList, deleteList, moveToList, removeFromList, renameList } from "#/actions/lists";
import { keys } from "#/lib/client/keys";
import type { Wishlist } from "#/lib/data";
import { formatNumber } from "#/lib/format";
import { useRouter } from "#/lib/i18n/navigation";
import { routes } from "#/lib/routes";
import { useActionRunner } from "#/lib/use-action";
import { cn } from "#/templates/bazaar/lib/cn";
import { ShopLink } from "#/templates/bazaar/ui/link";

import { Button } from "../ui/button";
import { Field, Input } from "../ui/field";
import { ChevronForward } from "../ui/layout";
import { Menu } from "../ui/menu";
import { useOverlay } from "../ui/overlay";
import { Sheet } from "../ui/sheet";
import { FOCUS_RING, iconButtonClasses } from "../ui/styles";
import { useToast } from "../ui/toast";

/** What the list sheet is open for. */
type ListSheet = { mode: "create" } | { mode: "rename" | "delete"; list: Wishlist };

/**
 * "My lists": favourites (what the heart fills; cannot be renamed or deleted) and the shopper's
 * named lists with counts. A new list is created from a sheet; named lists rename in a sheet and
 * delete after a confirm.
 */
export function ListsManager({ lists }: { lists: Wishlist[] }) {
    const t = useTranslations("wishlist");
    const tb = useTranslations("bazaar.account");
    const run = useActionRunner();
    const toast = useToast();
    const router = useRouter();
    const locale = useLocale();
    const sheet = useOverlay<ListSheet>();
    const target = sheet.payload;
    const [name, setName] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [pending, startTransition] = useTransition();

    const openSheet = (next: ListSheet) => {
        setError(null);
        setName(next.mode === "rename" ? next.list.name : "");
        sheet.open(next);
    };

    const submit = (event: FormEvent) => {
        event.preventDefault();
        if (!target) return;
        if (target.mode !== "delete" && name.trim() === "") return setError(t("nameRequired"));
        startTransition(async () => {
            if (target.mode === "create") {
                const result = await run(() => createList(name));
                if (!result.ok) return setError(result.error);
                toast({ tone: "success", title: t("listCreated", { name: result.data.name }) });
            } else if (target.mode === "rename") {
                const result = await run(() => renameList(target.list.id, name));
                if (!result.ok) return setError(result.error);
            } else {
                const result = await run(() => deleteList(target.list.id));
                if (!result.ok) return setError(result.error);
                toast({ tone: "info", title: t("listDeleted", { name: target.list.name }) });
            }
            sheet.close();
            router.refresh();
        });
    };

    const titles = {
        create: t("newList"),
        rename: t("rename"),
        delete: target && target.mode !== "create" ? t("deleteList", { name: target.list.name }) : "",
    };

    return (
        <div className="flex flex-col gap-4">
            <ul className="divide-y divide-divider rounded-tile border border-divider bg-surface">
                {lists.map((list) => (
                    <li key={list.id} className="flex items-center gap-1 pe-2" data-testid="list-row">
                        <ShopLink
                            href={routes.account.list.generate({ id: list.id })}
                            className={cn("flex min-h-18 min-w-0 flex-1 items-center gap-3 px-4", FOCUS_RING)}
                        >
                            <span
                                className={cn(
                                    "grid size-11 shrink-0 place-items-center rounded-full",
                                    list.is_default ? "bg-sale/10 text-sale" : "bg-accent-soft text-accent-ink",
                                )}
                            >
                                {list.is_default ? (
                                    <Heart aria-hidden="true" className="size-5 fill-current" />
                                ) : (
                                    <ListTree aria-hidden="true" className="size-5" />
                                )}
                            </span>
                            <span className="min-w-0 flex-1">
                                <span className="block truncate text-body font-bold text-foreground">{list.name}</span>
                                <span className="text-body-sm text-muted-foreground">
                                    {t("itemCount", { count: list.item_count, formatted: formatNumber(list.item_count, locale) })}
                                </span>
                            </span>
                            {list.is_default ? <ChevronForward className="text-muted-foreground" /> : null}
                        </ShopLink>
                        {list.is_default ? null : (
                            <Menu
                                trigger={
                                    <button
                                        type="button"
                                        aria-label={t("renameList", { name: list.name })}
                                        className={iconButtonClasses({ size: "md" })}
                                    >
                                        <Pencil aria-hidden="true" className="size-4.5 text-muted-foreground" />
                                    </button>
                                }
                                entries={[
                                    {
                                        label: t("rename"),
                                        icon: <Pencil aria-hidden="true" className="size-4" />,
                                        onSelect: () => openSheet({ mode: "rename", list }),
                                    },
                                    {
                                        label: t("deleteList", { name: list.name }),
                                        icon: <Trash2 aria-hidden="true" className="size-4" />,
                                        tone: "danger",
                                        onSelect: () => openSheet({ mode: "delete", list }),
                                    },
                                ]}
                            />
                        )}
                    </li>
                ))}
            </ul>
            <Button
                variant="outline"
                className="self-start"
                onClick={() => openSheet({ mode: "create" })}
                iconStart={<ListPlus aria-hidden="true" className="size-4.5" />}
            >
                {t("newList")}
            </Button>
            {target ? (
                <Sheet
                    {...sheet.props}
                    title={titles[target.mode]}
                    footer={
                        <Button
                            type="submit"
                            form="list-form"
                            block
                            size="lg"
                            loading={pending}
                            variant={target.mode === "delete" ? "danger" : "primary"}
                        >
                            {target.mode === "create"
                                ? t("create")
                                : target.mode === "delete"
                                  ? tb("listDeleteConfirm")
                                  : t("save")}
                        </Button>
                    }
                >
                    <form id="list-form" onSubmit={submit} noValidate>
                        {target.mode === "delete" ? (
                            <p className="text-body text-muted-foreground">{tb("listDeleteBody")}</p>
                        ) : (
                            <Field label={t("rename")} htmlFor="list-name" error={error}>
                                <Input
                                    id="list-name"
                                    value={name}
                                    maxLength={80}
                                    placeholder={t("newListPlaceholder")}
                                    onChange={(event) => setName(event.target.value)}
                                    invalid={Boolean(error)}
                                />
                            </Field>
                        )}
                        {target.mode === "delete" && error ? (
                            <p role="alert" className="mt-2 text-body-sm text-danger-ink">
                                {error}
                            </p>
                        ) : null}
                    </form>
                </Sheet>
            ) : null}
        </div>
    );
}

/**
 * Under a product on one of the shopper's lists: move to another list and remove. Removing from the
 * favourites list also drops the product from the shared favourites cache, so hearts elsewhere on
 * the page agree immediately.
 */
export function ListItemActions({
    listId,
    isDefault,
    productId,
    productName,
    lists,
}: {
    listId: number;
    isDefault: boolean;
    productId: number;
    productName: string;
    lists: Wishlist[];
}) {
    const t = useTranslations("wishlist");
    const run = useActionRunner();
    const toast = useToast();
    const router = useRouter();
    const queryClient = useQueryClient();
    const [pending, startTransition] = useTransition();
    const others = lists.filter((list) => list.id !== listId);

    const dropFavorite = () => {
        if (!isDefault) return;
        queryClient.setQueryData<number[] | null>(keys.favorites(), (ids) => (ids ? ids.filter((id) => id !== productId) : ids));
    };
    const remove = () =>
        startTransition(async () => {
            const result = await run(() => removeFromList(listId, productId));
            if (!result.ok) return toast({ tone: "error", title: result.error });
            dropFavorite();
            router.refresh();
        });
    const move = (toId: number) =>
        startTransition(async () => {
            const result = await run(() => moveToList(listId, productId, toId));
            if (!result.ok) return toast({ tone: "error", title: result.error });
            dropFavorite();
            toast({ tone: "success", title: t("moved", { name: lists.find((l) => l.id === toId)?.name ?? "" }) });
            router.refresh();
        });

    return (
        <div className="flex items-center gap-1 border-t border-divider px-2 py-1.5">
            {others.length > 0 ? (
                <Menu
                    align="start"
                    trigger={
                        <button
                            type="button"
                            disabled={pending}
                            className={cn(
                                "h-9 flex-1 truncate rounded-control px-2 text-start text-body-sm font-medium text-accent-ink hover:bg-muted",
                                FOCUS_RING,
                            )}
                        >
                            {t("moveTo")}
                        </button>
                    }
                    entries={others.map((list) => ({ label: list.name, onSelect: () => move(list.id) }))}
                />
            ) : (
                <span className="flex-1" />
            )}
            <button
                type="button"
                onClick={remove}
                disabled={pending}
                aria-label={t("removeFromList", { name: productName })}
                className={iconButtonClasses({
                    size: "md",
                    className: "text-muted-foreground hover:bg-danger-soft hover:text-danger-ink",
                })}
            >
                <Trash2 aria-hidden="true" className="size-4.5" />
            </button>
        </div>
    );
}
