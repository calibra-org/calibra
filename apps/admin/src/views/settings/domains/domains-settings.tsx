"use client";

import { OverlayTarget } from "@raayti/panel-kit";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useEffectEvent, useState } from "react";

import { CopyButton } from "#/components/record/copy-field";
import { RecordCard } from "#/components/record/record-card";
import { RecordHeader } from "#/components/record/record-header";
import { RECORD_STACK, RECORD_WIDTH } from "#/components/record/record-layout";
import { StatusBadge, type StatusTone } from "#/components/StatusBadge";
import { ConfirmDialog } from "#/components/ui/alert-dialog";
import { Badge } from "#/components/ui/badge";
import { Button, IconButton } from "#/components/ui/button";
import { Dialog } from "#/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "#/components/ui/dropdown-menu";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { Skeleton } from "#/components/ui/skeleton";
import { toast } from "#/components/ui/toast";
import { ExternalLink, Globe, MoreHorizontal, Plus, RefreshCw, Star, Trash2 } from "#/icons";
import { formatRelativeTime } from "#/lib/format";
import { ProxyError } from "#/lib/queries/api-client";
import {
    type ShopDomain,
    useAddDomain,
    useCheckDomain,
    useDomains,
    useMakeMainDomain,
    useRemoveDomain,
} from "#/lib/queries/domains";
import { cn } from "#/lib/utils";

const STATE_TONE: Record<ShopDomain["state"], StatusTone> = {
    connected: "success",
    dns: "warning",
    certificate: "info",
    broken: "danger",
};

/** How often an open page looks at a domain that is not connected yet. */
const AUTO_CHECK_MS = 90_000;

/** The API words its domain refusals for the merchant; anything else reads as a generic failure. */
function useErrorText(): (error: unknown) => string {
    const t = useTranslations("Domains");
    return (error) => {
        const first =
            error instanceof ProxyError ? (error.body as { errors?: { code?: string; message?: string }[] })?.errors?.[0] : null;
        return first?.message && /^E_(DOMAIN|PROBE)_/.test(first.code ?? "") ? first.message : t("failed");
    };
}

/**
 * Settings → Domains (`/<shop>/settings/domains`): the shop's Raayti address and its own domains. A
 * domain that is not connected shows the one DNS record it needs, ready to copy, and is checked again
 * while the page is open. Nothing here waits for Raayti's team.
 */
export function DomainsSettings() {
    const t = useTranslations("Domains");
    const query = useDomains();
    const [adding, setAdding] = useState(false);
    const [removing, setRemoving] = useState<ShopDomain | null>(null);
    const errorText = useErrorText();
    const remove = useRemoveDomain();
    const domains = query.data?.domains ?? [];
    const customs = domains.filter((domain) => domain.kind === "custom").length;
    const max = query.data?.max_custom ?? 0;
    const reason = query.data !== undefined && customs >= max ? t("add.full", { max }) : undefined;

    return (
        <section className={cn(RECORD_WIDTH.single, RECORD_STACK)}>
            <RecordHeader
                title={t("title")}
                subtitle={t("subtitle")}
                primaryAction={
                    <Button variant="primary" size="sm" disabledReason={reason} onClick={() => setAdding(true)}>
                        <Plus aria-hidden="true" />
                        {t("add.action")}
                    </Button>
                }
            />
            <RecordCard bodyClassName="gap-0 p-0">
                {query.isPending && (
                    <div className="flex items-center justify-between gap-4 p-4" aria-busy="true">
                        <Skeleton className="h-4 w-52" />
                        <Skeleton className="h-5 w-20 rounded-full" />
                    </div>
                )}
                {query.isError && <p className="p-4 text-danger text-ui">{t("loadFailed")}</p>}
                {domains.length > 0 && (
                    <ul className="flex flex-col divide-y divide-border-subtle">
                        {domains.map((domain) => (
                            <DomainRow key={domain.id} domain={domain} onRemove={() => setRemoving(domain)} />
                        ))}
                    </ul>
                )}
            </RecordCard>
            {query.data !== undefined && customs === 0 && (
                <div className="flex items-start gap-3 rounded-lg bg-inset p-4">
                    <Globe className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
                    <div className="flex flex-col gap-1">
                        <h2 className="font-medium text-foreground text-ui">{t("ownTitle")}</h2>
                        <p className="text-muted-foreground text-ui leading-6">{t("ownBody")}</p>
                    </div>
                </div>
            )}
            <OverlayTarget target={adding ? "add" : null}>
                {(_target, { open }) => <AddDomainDialog open={open} onClose={() => setAdding(false)} />}
            </OverlayTarget>
            <OverlayTarget target={removing}>
                {(domain, { open }) => (
                    <ConfirmDialog
                        open={open}
                        onOpenChange={(next) => {
                            if (!next) setRemoving(null);
                        }}
                        tone="danger"
                        title={t("remove.title")}
                        description={t.rich("remove.body", { domain: domain.domain, bdi: (text) => <bdi dir="ltr">{text}</bdi> })}
                        confirmLabel={t("remove.confirm")}
                        cancelLabel={t("remove.cancel")}
                        onConfirm={() =>
                            remove.mutateAsync(domain.id).then(
                                () => {
                                    toast.add({ title: t("remove.done"), timeout: 3000, data: { tone: "success" } });
                                },
                                (error: unknown) => {
                                    toast.add({ title: errorText(error), timeout: 5000, data: { tone: "error" } });
                                    throw error;
                                },
                            )
                        }
                    />
                )}
            </OverlayTarget>
        </section>
    );
}

function DomainRow({ domain, onRemove }: { domain: ShopDomain; onRemove: () => void }) {
    const t = useTranslations("Domains");
    const errorText = useErrorText();
    const main = useMakeMainDomain();
    const custom = domain.kind === "custom";
    const connected = domain.state === "connected";

    const makeMain = () =>
        main.mutate(domain.id, {
            onSuccess: () =>
                toast.add({ title: t("mainDone", { domain: domain.domain }), timeout: 4000, data: { tone: "success" } }),
            onError: (error) => toast.add({ title: errorText(error), timeout: 5000, data: { tone: "error" } }),
        });

    return (
        <li className="flex flex-col gap-3 px-4 py-3" data-testid={`domain-${domain.domain}`}>
            <div className="flex min-h-8 items-center gap-3">
                <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2.5 gap-y-1">
                    {connected ? (
                        <a
                            href={`https://${domain.domain}`}
                            target="_blank"
                            rel="noreferrer"
                            aria-label={t("open", { domain: domain.domain })}
                            className="inline-flex min-w-0 items-center gap-1.5 font-medium text-foreground text-ui hover:underline"
                        >
                            <bdi dir="ltr" className="truncate">
                                {domain.domain}
                            </bdi>
                            <ExternalLink className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                        </a>
                    ) : (
                        <bdi dir="ltr" className="truncate font-medium text-foreground text-ui">
                            {domain.domain}
                        </bdi>
                    )}
                    {domain.is_main && <Badge variant="secondary">{t("main")}</Badge>}
                    {!custom && <Badge variant="outline">{t("raayti")}</Badge>}
                </div>
                <StatusBadge tone={STATE_TONE[domain.state]}>{t(`state.${domain.state}`)}</StatusBadge>
                {custom ? (
                    <DropdownMenu>
                        <DropdownMenuTrigger
                            render={
                                <IconButton variant="ghost" size="sm" aria-label={t("actions", { domain: domain.domain })}>
                                    <MoreHorizontal aria-hidden="true" />
                                </IconButton>
                            }
                        />
                        <DropdownMenuContent align="end">
                            {connected && !domain.is_main && (
                                <DropdownMenuItem onClick={makeMain}>
                                    <Star aria-hidden="true" />
                                    {t("makeMain")}
                                </DropdownMenuItem>
                            )}
                            <DropdownMenuItem variant="danger" onClick={onRemove}>
                                <Trash2 aria-hidden="true" />
                                {t("remove.action")}
                            </DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                ) : (
                    <span className="size-8 shrink-0" aria-hidden="true" />
                )}
            </div>
            {!connected && domain.state !== "connected" && <DomainSetup domain={domain} state={domain.state} />}
        </li>
    );
}

/** What is left to do for a domain: the record to create, and a check on demand and on a timer. */
function DomainSetup({ domain, state }: { domain: ShopDomain; state: Exclude<ShopDomain["state"], "connected"> }) {
    const t = useTranslations("Domains");
    const locale = useLocale() as Locale;
    const errorText = useErrorText();
    const check = useCheckDomain();
    const record = domain.record;

    const autoCheck = useEffectEvent(() => {
        if (document.visibilityState === "visible" && !check.isPending) check.mutate(domain.id);
    });
    useEffect(() => {
        const timer = window.setInterval(() => autoCheck(), AUTO_CHECK_MS);
        return () => window.clearInterval(timer);
    }, []);

    const checkNow = () =>
        check.mutate(domain.id, {
            onSuccess: ({ data }) => {
                const now = data.domains.find((entry) => entry.id === domain.id)?.state ?? "dns";
                toast.add({
                    title: t(`checkDone.${now}`),
                    timeout: 4000,
                    data: { tone: now === "connected" ? "success" : "info" },
                });
            },
            onError: (error) => toast.add({ title: errorText(error), timeout: 5000, data: { tone: "error" } }),
        });

    return (
        <div className="flex flex-col gap-3 rounded-md bg-inset p-3.5">
            <p className="text-foreground text-ui leading-6">{t(`setup.${state}`)}</p>
            {state !== "certificate" && record && (
                <dl className="grid gap-x-6 gap-y-3 rounded-md border border-border bg-card p-3 sm:grid-cols-[auto_auto_minmax(0,1fr)]">
                    <RecordPart label={t("setup.type")} value={record.type} />
                    <RecordPart label={t("setup.name")} value={record.name} copy />
                    {record.value === null ? (
                        <RecordPart label={t("setup.value")} value={null} fallback={t("setup.noAddress")} />
                    ) : (
                        <RecordPart label={t("setup.value")} value={record.value} copy />
                    )}
                </dl>
            )}
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                <p className="text-meta text-muted-foreground">
                    {state !== "certificate" && t("setup.wait")}
                    {domain.last_checked_at !== null && (
                        <> {t("setup.checked", { when: formatRelativeTime(domain.last_checked_at, locale) })}</>
                    )}
                </p>
                <Button variant="outline" size="sm" isLoading={check.isPending} onClick={checkNow}>
                    <RefreshCw aria-hidden="true" />
                    {t("setup.check")}
                </Button>
            </div>
        </div>
    );
}

function RecordPart({
    label,
    value,
    copy,
    fallback,
}: {
    label: string;
    value: string | null;
    copy?: boolean;
    fallback?: string;
}) {
    return (
        <div className="flex min-w-0 flex-col gap-1">
            <dt className="text-meta text-muted-foreground">{label}</dt>
            <dd className="flex min-h-6 min-w-0 items-center gap-1 text-foreground text-ui">
                {value === null ? (
                    <span className="text-muted-foreground">{fallback}</span>
                ) : (
                    <bdi dir="ltr" className="break-all font-medium font-mono">
                        {value}
                    </bdi>
                )}
                {copy && value !== null && <CopyButton value={value} />}
            </dd>
        </div>
    );
}

function AddDomainDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
    const t = useTranslations("Domains.add");
    const errorText = useErrorText();
    const add = useAddDomain();
    const [value, setValue] = useState("");
    const [error, setError] = useState<string | null>(null);

    const submit = async (event: React.FormEvent) => {
        event.preventDefault();
        if (value.trim() === "") {
            setError(t("empty"));
            return;
        }
        try {
            await add.mutateAsync(value.trim());
            toast.add({ title: t("done"), timeout: 4000, data: { tone: "success" } });
            onClose();
        } catch (failure) {
            setError(errorText(failure));
        }
    };

    return (
        <Dialog
            open={open}
            onOpenChange={(next) => {
                if (!next) onClose();
            }}
            title={t("title")}
            description={t("body")}
            footer={
                <>
                    <Button variant="ghost" onClick={onClose}>
                        {t("cancel")}
                    </Button>
                    <Button variant="primary" type="submit" form="add-domain-form" isLoading={add.isPending}>
                        {t("submit")}
                    </Button>
                </>
            }
        >
            <form id="add-domain-form" onSubmit={submit} className="grid gap-2" noValidate>
                <Label htmlFor="add-domain">{t("label")}</Label>
                <Input
                    id="add-domain"
                    dir="ltr"
                    inputMode="url"
                    autoComplete="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    placeholder="www.shop.com"
                    value={value}
                    aria-invalid={error !== null}
                    aria-describedby="add-domain-hint"
                    onChange={(event) => {
                        setValue(event.target.value);
                        setError(null);
                    }}
                />
                <p
                    id="add-domain-hint"
                    role={error === null ? undefined : "alert"}
                    className={cn("text-meta", error === null ? "text-muted-foreground" : "text-danger")}
                >
                    {error ?? t("hint")}
                </p>
            </form>
        </Dialog>
    );
}
