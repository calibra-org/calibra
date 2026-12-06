"use client";

import { OverlayTarget } from "@raayti/panel-kit";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { Code } from "#/components/Code";
import { OwnerHandoffCard } from "#/components/OwnerHandoffCard";
import { Panel } from "#/components/Panel";
import { Button, IconButton } from "#/components/ui/button";
import { Dialog } from "#/components/ui/dialog";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { Skeleton } from "#/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "#/components/ui/table";
import { toast } from "#/components/ui/toast";
import { Trash2, UserPlus } from "#/icons";
import { serverMessage } from "#/lib/errors";
import { formatDateTime, formatGrouped } from "#/lib/format";
import { useAddShopOwner, useRemoveShopOwner, useShopOwners } from "#/lib/queries";
import type { OwnerCredentials, ShopOwner, TenantDetail } from "#/lib/types";

/**
 * The shop's owners — its only admin accounts (there are no staff or roles). Owners are added and
 * removed only here: adding creates the account and shows its one-time password in the hand-off
 * card; removing deletes the account (history keeps naming it). The last owner can't be removed.
 */
export function OwnersPanel({ shop }: { shop: TenantDetail }) {
    const t = useTranslations("Owners");
    const locale = useLocale();
    const owners = useShopOwners(shop.id);
    const rows = owners.data ?? [];
    const [adding, setAdding] = useState(false);
    const [removing, setRemoving] = useState<ShopOwner | null>(null);
    const lastOne = rows.length <= 1;

    return (
        <Panel
            title={t("title")}
            description={t("subtitle", { count: formatGrouped(rows.length, locale) })}
            flush
            action={
                <Button size="sm" variant="outline" onClick={() => setAdding(true)} data-testid="owners-add">
                    <UserPlus className="size-4" aria-hidden="true" />
                    {t("add")}
                </Button>
            }
        >
            <Table className="console-table">
                <TableHeader>
                    <TableRow>
                        <TableHead>{t("email")}</TableHead>
                        <TableHead>{t("name")}</TableHead>
                        <TableHead>{t("lastLogin")}</TableHead>
                        <TableHead>{t("added")}</TableHead>
                        <TableHead className="w-12">
                            <span className="sr-only">{t("actions")}</span>
                        </TableHead>
                    </TableRow>
                </TableHeader>
                <TableBody>
                    {owners.isPending
                        ? ["o1", "o2"].map((k) => (
                              <TableRow key={k}>
                                  {Array.from({ length: 5 }, (_, i) => (
                                      <TableCell key={i}>
                                          <Skeleton className="h-5 w-full" />
                                      </TableCell>
                                  ))}
                              </TableRow>
                          ))
                        : rows.map((owner) => (
                              <TableRow key={owner.id} data-testid="owner-row">
                                  <TableCell>
                                      <Code bare className="text-xs">
                                          {owner.email ?? owner.phone ?? "—"}
                                      </Code>
                                  </TableCell>
                                  <TableCell className="max-w-48 truncate text-sm" title={owner.display_name ?? undefined}>
                                      {owner.display_name ?? "—"}
                                  </TableCell>
                                  <TableCell className="text-sm">
                                      {owner.last_login_at ? formatDateTime(owner.last_login_at, locale) : t("never")}
                                  </TableCell>
                                  <TableCell className="text-sm">{formatDateTime(owner.created_at, locale)}</TableCell>
                                  <TableCell className="text-end">
                                      <IconButton
                                          variant="ghost"
                                          size="sm"
                                          disabled={lastOne}
                                          title={lastOne ? t("lastOwner") : t("remove")}
                                          aria-label={t("remove")}
                                          onClick={() => setRemoving(owner)}
                                          data-testid="owner-remove"
                                      >
                                          <Trash2 className="size-4" aria-hidden="true" />
                                      </IconButton>
                                  </TableCell>
                              </TableRow>
                          ))}
                </TableBody>
            </Table>
            <OverlayTarget target={adding ? shop : null}>
                {(shown, { open }) => <AddOwnerDialog shop={shown} open={open} onOpenChange={setAdding} />}
            </OverlayTarget>
            <OverlayTarget target={removing} identity={(row) => row.id}>
                {(owner, { open }) => (
                    <RemoveOwnerDialog shop={shop} owner={owner} open={open} onClose={() => setRemoving(null)} />
                )}
            </OverlayTarget>
        </Panel>
    );
}

function AddOwnerDialog({
    shop,
    open,
    onOpenChange,
}: {
    shop: TenantDetail;
    open: boolean;
    onOpenChange: (open: boolean) => void;
}) {
    const t = useTranslations("Owners");
    const tc = useTranslations("Common");
    const add = useAddShopOwner(shop.id);
    const [email, setEmail] = useState("");
    const [name, setName] = useState("");
    const [credentials, setCredentials] = useState<OwnerCredentials | null>(null);
    const valid = /^\S+@\S+\.\S+$/.test(email.trim());
    const error = add.isError ? (serverMessage(add.error) ?? tc("errorTitle")) : null;

    return (
        <Dialog
            open={open}
            onOpenChange={onOpenChange}
            title={credentials ? t("addedTitle") : t("addTitle")}
            description={credentials ? undefined : t("addBody")}
            footer={
                credentials ? (
                    <Button variant="primary" onClick={() => onOpenChange(false)}>
                        {t("done")}
                    </Button>
                ) : (
                    <div className="flex justify-end gap-2">
                        <Button variant="outline" onClick={() => onOpenChange(false)}>
                            {tc("cancel")}
                        </Button>
                        <Button
                            variant="primary"
                            disabled={!valid}
                            isLoading={add.isPending}
                            data-testid="owners-add-confirm"
                            onClick={() =>
                                add.mutate(
                                    { email: email.trim(), display_name: name.trim() || null },
                                    {
                                        onSuccess: (result) => {
                                            if (result.credentials) setCredentials(result.credentials);
                                            else onOpenChange(false);
                                        },
                                    },
                                )
                            }
                        >
                            {t("addConfirm")}
                        </Button>
                    </div>
                )
            }
        >
            {credentials ? (
                <OwnerHandoffCard tenantId={shop.id} shopName={shop.name} credentials={credentials} />
            ) : (
                <div className="flex flex-col gap-4">
                    <div className="flex flex-col gap-1.5">
                        <Label htmlFor="owner-email">{t("email")}</Label>
                        <Input
                            id="owner-email"
                            type="email"
                            dir="ltr"
                            autoComplete="off"
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            data-testid="owners-add-email"
                        />
                    </div>
                    <div className="flex flex-col gap-1.5">
                        <Label htmlFor="owner-name">{t("nameOptional")}</Label>
                        <Input id="owner-name" value={name} onChange={(e) => setName(e.target.value)} />
                    </div>
                    {error ? (
                        <p role="alert" className="text-danger text-sm">
                            {error}
                        </p>
                    ) : null}
                </div>
            )}
        </Dialog>
    );
}

function RemoveOwnerDialog({
    shop,
    owner,
    open,
    onClose,
}: {
    shop: TenantDetail;
    owner: ShopOwner;
    open: boolean;
    onClose: () => void;
}) {
    const t = useTranslations("Owners");
    const tc = useTranslations("Common");
    const remove = useRemoveShopOwner(shop.id);
    const login = owner.email ?? owner.phone ?? String(owner.id);

    return (
        <Dialog
            open={open}
            onOpenChange={(next) => (next ? undefined : onClose())}
            title={t("removeTitle", { login })}
            description={t("removeBody", { shop: shop.name })}
            footer={
                <div className="flex justify-end gap-2">
                    <Button variant="outline" onClick={onClose}>
                        {tc("cancel")}
                    </Button>
                    <Button
                        variant="primary"
                        tone="danger"
                        isLoading={remove.isPending}
                        onClick={() =>
                            remove.mutate(owner.id, {
                                onSuccess: () => {
                                    toast.add({ title: t("removed", { login }), data: { tone: "success" } });
                                    onClose();
                                },
                                onError: (err) =>
                                    toast.add({ title: serverMessage(err) ?? tc("errorTitle"), data: { tone: "error" } }),
                            })
                        }
                    >
                        {t("removeConfirm")}
                    </Button>
                </div>
            }
        >
            {null}
        </Dialog>
    );
}
