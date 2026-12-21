"use client";

import { OverlayTarget } from "@raayti/panel-kit";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { Code } from "#/components/Code";
import { ConsoleSelect } from "#/components/ConsoleSelect";
import { Panel } from "#/components/Panel";
import { localizedName } from "#/components/support/SupportParts";
import { ConfirmDialog } from "#/components/ui/alert-dialog";
import { Badge } from "#/components/ui/badge";
import { Button, IconButton } from "#/components/ui/button";
import { Checkbox } from "#/components/ui/checkbox";
import { Dialog } from "#/components/ui/dialog";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { Skeleton } from "#/components/ui/skeleton";
import { SortableHandle, SortableList, useSortableItem } from "#/components/ui/sortable-list";
import { Switch } from "#/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "#/components/ui/table";
import { Textarea } from "#/components/ui/textarea";
import { Pencil, Plus, Trash2 } from "#/icons";
import { formatNumber } from "#/lib/format";
import {
    SUPPORT_PRIORITIES,
    SUPPORT_SETTABLE_STATUSES,
    type SupportCategoryInput,
    type SupportMacroInput,
    type SupportSnippetInput,
    type SupportTeamInput,
    useReorderSupportCategories,
    useSupportCategories,
    useSupportCategoryCrud,
    useSupportMacroCrud,
    useSupportMacros,
    useSupportOperators,
    useSupportSnippetCrud,
    useSupportSnippets,
    useSupportTeamCrud,
    useSupportTeams,
} from "#/lib/queries/support";
import { useSortableOrder } from "#/lib/queries/use-sortable-order";
import { splitList } from "#/lib/support";
import type { SupportCategory, SupportMacro, SupportSnippet, SupportTeam } from "#/lib/types";
import { cn } from "#/lib/utils";

type SupportT = ReturnType<typeof useTranslations<"Support">>;
const NONE = "__none";
const NO_CATEGORIES: SupportCategory[] = [];

function Field({ id, label, hint, children }: { id?: string; label: string; hint?: string; children: React.ReactNode }) {
    return (
        <div className="flex flex-col gap-1.5">
            <Label htmlFor={id}>{label}</Label>
            {children}
            {hint ? <p className="text-muted-foreground text-xs">{hint}</p> : null}
        </div>
    );
}

/**
 * Topics: the order shops see in the new-ticket sheet, set by dragging rows (`SortableList` +
 * `useSortableOrder`, settle-then-persist, rollback on failure; never a number field). Each row
 * shows its name, key, default team and priority, keywords count and whether it is active.
 */
export function CategoriesSection({ canEdit }: { canEdit: boolean }) {
    const t = useTranslations("Support");
    const locale = useLocale();
    const categories = useSupportCategories();
    const teams = useSupportTeams();
    const crud = useSupportCategoryCrud({ saved: t("settings.saved"), deleted: t("settings.deleted") });
    const reorder = useReorderSupportCategories();
    const order = useSortableOrder({
        items: categories.data ?? NO_CATEGORIES,
        getId: (row: SupportCategory) => row.id,
        persist: reorder.mutateAsync,
    });
    const [editing, setEditing] = useState<SupportCategory | "new" | null>(null);
    const [deleting, setDeleting] = useState<SupportCategory | null>(null);
    const teamName = (key: string | null) =>
        key ? localizedName(teams.data?.find((team) => team.key === key)?.name, locale, key) : "—";

    return (
        <Panel
            title={t("settings.categoriesTitle")}
            description={t("settings.categoriesHint")}
            flush
            action={
                canEdit ? (
                    <Button variant="primary" size="sm" onClick={() => setEditing("new")}>
                        <Plus className="size-4" aria-hidden="true" />
                        {t("settings.newCategory")}
                    </Button>
                ) : null
            }
        >
            {categories.isPending ? (
                <Skeleton className="m-4 h-40" />
            ) : (
                <Table className="console-table">
                    <TableHeader>
                        <TableRow>
                            <TableHead className="w-10" />
                            <TableHead>{t("settings.name")}</TableHead>
                            <TableHead className="w-36">{t("settings.key")}</TableHead>
                            <TableHead className="w-40">{t("field.team")}</TableHead>
                            <TableHead className="w-32">{t("field.priority")}</TableHead>
                            <TableHead className="w-28">{t("settings.keywords")}</TableHead>
                            <TableHead className="w-24">{t("settings.active")}</TableHead>
                            <TableHead className="w-20" />
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        <SortableList
                            id="support-categories"
                            items={order.ordered}
                            getId={(row) => row.id}
                            getLabel={(row) => localizedName(row.name, locale, row.key)}
                            onReorder={(ids) => order.reorder(ids as number[])}
                            disabled={!canEdit || order.isSaving}
                            renderOverlay={(row) => (
                                <div className="flex items-center gap-3 rounded-md bg-card px-3 py-3 text-sm">
                                    <span className="font-medium">{localizedName(row.name, locale, row.key)}</span>
                                    <Code className="text-[11px]">{row.key}</Code>
                                </div>
                            )}
                        >
                            {order.ordered.map((row) => (
                                <CategoryRow
                                    key={row.id}
                                    row={row}
                                    canEdit={canEdit}
                                    teamName={teamName(row.default_team)}
                                    onEdit={() => setEditing(row)}
                                    onDelete={() => setDeleting(row)}
                                    onToggle={(active) => crud.update.mutate({ id: row.id, input: { active } })}
                                    t={t}
                                    locale={locale}
                                />
                            ))}
                        </SortableList>
                    </TableBody>
                </Table>
            )}
            <OverlayTarget target={editing} identity={(row) => (row === "new" ? "new" : row.id)}>
                {(row, { open }) => (
                    <CategoryDialog
                        open={open}
                        category={row === "new" ? null : row}
                        onClose={() => setEditing(null)}
                        onSave={(input) =>
                            row === "new"
                                ? crud.create.mutateAsync(input).then(() => setEditing(null))
                                : crud.update.mutateAsync({ id: row.id, input }).then(() => setEditing(null))
                        }
                        t={t}
                    />
                )}
            </OverlayTarget>
            <OverlayTarget target={deleting} identity={(row) => row.id}>
                {(row, { open }) => (
                    <ConfirmDialog
                        open={open}
                        onOpenChange={(next) => !next && setDeleting(null)}
                        title={t("settings.deleteTitle", { name: localizedName(row.name, locale, row.key) })}
                        description={t("settings.deleteCategoryBody")}
                        confirmLabel={t("common.delete")}
                        cancelLabel={t("common.cancel")}
                        tone="danger"
                        onConfirm={() => crud.remove.mutateAsync(row.id).then(() => setDeleting(null))}
                    />
                )}
            </OverlayTarget>
        </Panel>
    );
}

function CategoryRow({
    row,
    canEdit,
    teamName,
    onEdit,
    onDelete,
    onToggle,
    t,
    locale,
}: {
    row: SupportCategory;
    canEdit: boolean;
    teamName: string;
    onEdit: () => void;
    onDelete: () => void;
    onToggle: (active: boolean) => void;
    t: SupportT;
    locale: string;
}) {
    const sortable = useSortableItem(row.id);
    return (
        <TableRow
            ref={sortable.setNodeRef}
            style={sortable.style}
            {...sortable.dataAttributes}
            className={cn(!row.active && "opacity-60", sortable.isDragging && "opacity-35")}
        >
            <TableCell>{canEdit ? <SortableHandle {...sortable.handle} /> : null}</TableCell>
            <TableCell className="font-medium">{localizedName(row.name, locale, row.key)}</TableCell>
            <TableCell>
                <Code bare className="text-xs">
                    {row.key}
                </Code>
            </TableCell>
            <TableCell className="text-muted-foreground">{teamName}</TableCell>
            <TableCell>{t(`priority.${row.default_priority}`)}</TableCell>
            <TableCell className="text-muted-foreground tabular-nums">{formatNumber(row.keywords.length, locale)}</TableCell>
            <TableCell>
                <Switch
                    checked={row.active}
                    disabled={!canEdit}
                    onCheckedChange={onToggle}
                    aria-label={t("settings.activeFor", { name: localizedName(row.name, locale, row.key) })}
                />
            </TableCell>
            <TableCell>
                {canEdit ? (
                    <span className="flex justify-end">
                        <IconButton variant="ghost" size="xs" aria-label={t("common.edit")} onClick={onEdit}>
                            <Pencil className="size-3.5" aria-hidden="true" />
                        </IconButton>
                        <IconButton variant="ghost" size="xs" aria-label={t("common.delete")} onClick={onDelete}>
                            <Trash2 className="size-3.5" aria-hidden="true" />
                        </IconButton>
                    </span>
                ) : null}
            </TableCell>
        </TableRow>
    );
}

function CategoryDialog({
    open,
    category,
    onClose,
    onSave,
    t,
}: {
    open: boolean;
    category: SupportCategory | null;
    onClose: () => void;
    onSave: (input: SupportCategoryInput) => Promise<unknown>;
    t: SupportT;
}) {
    const locale = useLocale();
    const teams = useSupportTeams();
    const [key, setKey] = useState(category?.key ?? "");
    const [fa, setFa] = useState(category?.name.fa ?? "");
    const [en, setEn] = useState(category?.name.en ?? "");
    const [keywords, setKeywords] = useState((category?.keywords ?? []).join("، "));
    const [routesText, setRoutesText] = useState((category?.route_prefixes ?? []).join(", "));
    const [team, setTeam] = useState(category?.default_team ?? NONE);
    const [priority, setPriority] = useState<string>(category?.default_priority ?? "normal");
    const [saving, setSaving] = useState(false);
    const valid = /^[a-z][a-z0-9_]{1,31}$/u.test(key) && fa.trim() !== "";
    return (
        <Dialog
            open={open}
            onOpenChange={(next) => !next && onClose()}
            title={category ? t("settings.editCategory") : t("settings.newCategory")}
            size="lg"
            footer={
                <>
                    <Button variant="ghost" onClick={onClose}>
                        {t("common.cancel")}
                    </Button>
                    <Button
                        variant="primary"
                        disabled={!valid || saving}
                        onClick={() => {
                            setSaving(true);
                            onSave({
                                key,
                                name: { fa: fa.trim(), en: en.trim() },
                                keywords: splitList(keywords),
                                route_prefixes: splitList(routesText),
                                default_team: team === NONE ? null : team,
                                default_priority: priority,
                                active: category?.active ?? true,
                            }).finally(() => setSaving(false));
                        }}
                    >
                        {t("common.save")}
                    </Button>
                </>
            }
        >
            <div className="grid gap-3 sm:grid-cols-2">
                <Field id="cat-fa" label={t("settings.nameFa")}>
                    <Input id="cat-fa" dir="rtl" value={fa} maxLength={80} onChange={(e) => setFa(e.target.value)} />
                </Field>
                <Field id="cat-en" label={t("settings.nameEn")}>
                    <Input id="cat-en" dir="ltr" value={en} maxLength={80} onChange={(e) => setEn(e.target.value)} />
                </Field>
                <Field id="cat-key" label={t("settings.key")} hint={t("settings.keyHint")}>
                    <Input
                        id="cat-key"
                        dir="ltr"
                        value={key}
                        disabled={category !== null}
                        onChange={(e) => setKey(e.target.value.trim())}
                    />
                </Field>
                <Field label={t("field.team")}>
                    <ConsoleSelect
                        value={team}
                        onValueChange={setTeam}
                        ariaLabel={t("field.team")}
                        options={[
                            { value: NONE, label: t("field.noTeam") },
                            ...(teams.data ?? []).map((row) => ({
                                value: row.key,
                                label: localizedName(row.name, locale, row.key),
                            })),
                        ]}
                    />
                </Field>
                <Field label={t("field.priority")}>
                    <ConsoleSelect
                        value={priority}
                        onValueChange={setPriority}
                        ariaLabel={t("field.priority")}
                        options={SUPPORT_PRIORITIES.map((p) => ({ value: p, label: t(`priority.${p}`) }))}
                    />
                </Field>
                <Field id="cat-routes" label={t("settings.routes")} hint={t("settings.routesHint")}>
                    <Input id="cat-routes" dir="ltr" value={routesText} onChange={(e) => setRoutesText(e.target.value)} />
                </Field>
                <div className="sm:col-span-2">
                    <Field id="cat-keywords" label={t("settings.keywords")} hint={t("settings.keywordsHint")}>
                        <Textarea
                            id="cat-keywords"
                            dir="auto"
                            rows={3}
                            value={keywords}
                            onChange={(e) => setKeywords(e.target.value)}
                        />
                    </Field>
                </div>
            </div>
        </Dialog>
    );
}

/**
 * Macros: saved replies with variables and actions. Personal macros belong to their operator;
 * shared ones are the owner's to write. Editing is one language (fa) at a time.
 */
export function MacrosSection({ canShare }: { canShare: boolean }) {
    const t = useTranslations("Support");
    const locale = useLocale();
    const macros = useSupportMacros(true);
    const categories = useSupportCategories();
    const crud = useSupportMacroCrud({ saved: t("settings.saved"), deleted: t("settings.deleted") });
    const [editing, setEditing] = useState<SupportMacro | "new" | null>(null);
    const [deleting, setDeleting] = useState<SupportMacro | null>(null);
    const topic = (key: string | null) =>
        key ? localizedName(categories.data?.find((c) => c.key === key)?.name, locale, key) : t("macro.general");
    return (
        <Panel
            title={t("settings.macrosTitle")}
            description={t("settings.macrosHint")}
            flush
            action={
                // oxlint-disable-next-line raayti/single-primary-action -- each settings section renders alone under its tab, so only one "new" button is ever on screen
                <Button variant="primary" size="sm" onClick={() => setEditing("new")}>
                    <Plus className="size-4" aria-hidden="true" />
                    {t("settings.newMacro")}
                </Button>
            }
        >
            {macros.isPending ? (
                <Skeleton className="m-4 h-40" />
            ) : (
                <Table className="console-table">
                    <TableHeader>
                        <TableRow>
                            <TableHead>{t("settings.macroTitle")}</TableHead>
                            <TableHead className="w-40">{t("field.topic")}</TableHead>
                            <TableHead className="w-28">{t("settings.scope")}</TableHead>
                            <TableHead className="w-24">{t("settings.uses")}</TableHead>
                            <TableHead className="w-24">{t("settings.active")}</TableHead>
                            <TableHead className="w-20" />
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {(macros.data ?? []).map((row) => (
                            <TableRow key={row.id} className={cn(!row.active && "opacity-60")}>
                                <TableCell className="max-w-0">
                                    <span className="block truncate font-medium">{row.title}</span>
                                    <span dir="auto" className="block truncate text-muted-foreground text-xs">
                                        {row.body}
                                    </span>
                                </TableCell>
                                <TableCell className="text-muted-foreground">{topic(row.category_key)}</TableCell>
                                <TableCell>
                                    <Badge variant={row.shared ? "secondary" : "outline"}>
                                        {t(row.shared ? "macro.shared" : "macro.personal")}
                                    </Badge>
                                </TableCell>
                                <TableCell className="tabular-nums">{formatNumber(row.usage_count, locale)}</TableCell>
                                <TableCell>
                                    <Switch
                                        checked={row.active}
                                        disabled={row.shared && !canShare}
                                        onCheckedChange={(active) => crud.update.mutate({ id: row.id, input: { active } })}
                                        aria-label={t("settings.activeFor", { name: row.title })}
                                    />
                                </TableCell>
                                <TableCell>
                                    {!row.shared || canShare ? (
                                        <span className="flex justify-end">
                                            <IconButton
                                                variant="ghost"
                                                size="xs"
                                                aria-label={t("common.edit")}
                                                onClick={() => setEditing(row)}
                                            >
                                                <Pencil className="size-3.5" aria-hidden="true" />
                                            </IconButton>
                                            <IconButton
                                                variant="ghost"
                                                size="xs"
                                                aria-label={t("common.delete")}
                                                onClick={() => setDeleting(row)}
                                            >
                                                <Trash2 className="size-3.5" aria-hidden="true" />
                                            </IconButton>
                                        </span>
                                    ) : null}
                                </TableCell>
                            </TableRow>
                        ))}
                    </TableBody>
                </Table>
            )}
            <OverlayTarget target={editing} identity={(row) => (row === "new" ? "new" : row.id)}>
                {(row, { open }) => (
                    <MacroDialog
                        open={open}
                        macro={row === "new" ? null : row}
                        canShare={canShare}
                        onClose={() => setEditing(null)}
                        onSave={(input) =>
                            row === "new"
                                ? crud.create.mutateAsync(input).then(() => setEditing(null))
                                : crud.update.mutateAsync({ id: row.id, input }).then(() => setEditing(null))
                        }
                        t={t}
                    />
                )}
            </OverlayTarget>
            <OverlayTarget target={deleting} identity={(row) => row.id}>
                {(row, { open }) => (
                    <ConfirmDialog
                        open={open}
                        onOpenChange={(next) => !next && setDeleting(null)}
                        title={t("settings.deleteTitle", { name: row.title })}
                        confirmLabel={t("common.delete")}
                        cancelLabel={t("common.cancel")}
                        tone="danger"
                        onConfirm={() => crud.remove.mutateAsync(row.id).then(() => setDeleting(null))}
                    />
                )}
            </OverlayTarget>
        </Panel>
    );
}

const MACRO_VARIABLES = [
    "{{member.first_name|همکار گرامی}}",
    "{{shop.name}}",
    "{{shop.domain}}",
    "{{shop.plan}}",
    "{{ticket.number}}",
    "{{agent.first_name}}",
];

function MacroDialog({
    open,
    macro,
    canShare,
    onClose,
    onSave,
    t,
}: {
    open: boolean;
    macro: SupportMacro | null;
    canShare: boolean;
    onClose: () => void;
    onSave: (input: SupportMacroInput) => Promise<unknown>;
    t: SupportT;
}) {
    const locale = useLocale();
    const categories = useSupportCategories();
    const teams = useSupportTeams();
    const [title, setTitle] = useState(macro?.title ?? "");
    const [body, setBody] = useState(macro?.body ?? "");
    const [category, setCategory] = useState(macro?.category_key ?? NONE);
    const [shared, setShared] = useState(macro?.shared ?? false);
    const [status, setStatus] = useState<string>(macro?.actions.status ?? NONE);
    const [priority, setPriority] = useState<string>(macro?.actions.priority ?? NONE);
    const [team, setTeam] = useState<string>(macro?.actions.team ?? NONE);
    const [tags, setTags] = useState((macro?.actions.tags ?? []).join("، "));
    const [saving, setSaving] = useState(false);
    return (
        <Dialog
            open={open}
            onOpenChange={(next) => !next && onClose()}
            title={macro ? t("settings.editMacro") : t("settings.newMacro")}
            size="xl"
            footer={
                <>
                    <Button variant="ghost" onClick={onClose}>
                        {t("common.cancel")}
                    </Button>
                    <Button
                        variant="primary"
                        disabled={title.trim() === "" || body.trim() === "" || saving}
                        onClick={() => {
                            setSaving(true);
                            const tagList = splitList(tags);
                            onSave({
                                title: title.trim(),
                                body,
                                category_key: category === NONE ? null : category,
                                shared: canShare ? shared : (macro?.shared ?? false),
                                actions: {
                                    ...(status !== NONE ? { status } : {}),
                                    ...(priority !== NONE ? { priority } : {}),
                                    ...(team !== NONE ? { team } : {}),
                                    ...(tagList.length ? { tags: tagList } : {}),
                                },
                                active: macro?.active ?? true,
                            }).finally(() => setSaving(false));
                        }}
                    >
                        {t("common.save")}
                    </Button>
                </>
            }
        >
            <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_16rem]">
                <div className="flex flex-col gap-3">
                    <Field id="macro-title" label={t("settings.macroTitle")}>
                        <Input
                            id="macro-title"
                            dir="auto"
                            value={title}
                            maxLength={120}
                            onChange={(e) => setTitle(e.target.value)}
                        />
                    </Field>
                    <Field id="macro-body" label={t("settings.macroBody")} hint={t("settings.macroBodyHint")}>
                        <Textarea id="macro-body" dir="auto" rows={9} value={body} onChange={(e) => setBody(e.target.value)} />
                    </Field>
                    <div className="flex flex-wrap gap-1">
                        {MACRO_VARIABLES.map((variable) => (
                            <button
                                key={variable}
                                type="button"
                                dir="ltr"
                                onClick={() => setBody((current) => `${current}${variable}`)}
                                className="rounded-sm bg-inset px-1.5 py-0.5 font-mono text-[11px] hover:bg-accent"
                            >
                                {variable}
                            </button>
                        ))}
                    </div>
                </div>
                <div className="flex flex-col gap-3">
                    <Field label={t("field.topic")}>
                        <ConsoleSelect
                            value={category}
                            onValueChange={setCategory}
                            ariaLabel={t("field.topic")}
                            options={[
                                { value: NONE, label: t("macro.general") },
                                ...(categories.data ?? []).map((c) => ({
                                    value: c.key,
                                    label: localizedName(c.name, locale, c.key),
                                })),
                            ]}
                        />
                    </Field>
                    {canShare ? (
                        <label className="flex items-center gap-2 text-sm">
                            <Switch checked={shared} onCheckedChange={setShared} />
                            {t("settings.macroShared")}
                        </label>
                    ) : null}
                    <p className="font-medium text-sm">{t("settings.macroActions")}</p>
                    <Field label={t("field.status")}>
                        <ConsoleSelect
                            value={status}
                            onValueChange={setStatus}
                            ariaLabel={t("field.status")}
                            options={[
                                { value: NONE, label: t("settings.noChange") },
                                ...SUPPORT_SETTABLE_STATUSES.map((s) => ({ value: s, label: t(`status.${s}`) })),
                            ]}
                        />
                    </Field>
                    <Field label={t("field.priority")}>
                        <ConsoleSelect
                            value={priority}
                            onValueChange={setPriority}
                            ariaLabel={t("field.priority")}
                            options={[
                                { value: NONE, label: t("settings.noChange") },
                                ...SUPPORT_PRIORITIES.map((p) => ({ value: p, label: t(`priority.${p}`) })),
                            ]}
                        />
                    </Field>
                    <Field label={t("field.team")}>
                        <ConsoleSelect
                            value={team}
                            onValueChange={setTeam}
                            ariaLabel={t("field.team")}
                            options={[
                                { value: NONE, label: t("settings.noChange") },
                                ...(teams.data ?? []).map((row) => ({
                                    value: row.key,
                                    label: localizedName(row.name, locale, row.key),
                                })),
                            ]}
                        />
                    </Field>
                    <Field id="macro-tags" label={t("field.tags")}>
                        <Input id="macro-tags" dir="auto" value={tags} onChange={(e) => setTags(e.target.value)} />
                    </Field>
                </div>
            </div>
        </Dialog>
    );
}

/** Help snippets: the short curated answers the new-ticket sheet offers before a ticket is sent. */
export function SnippetsSection({ canEdit }: { canEdit: boolean }) {
    const t = useTranslations("Support");
    const locale = useLocale();
    const snippets = useSupportSnippets();
    const categories = useSupportCategories();
    const crud = useSupportSnippetCrud({ saved: t("settings.saved"), deleted: t("settings.deleted") });
    const [editing, setEditing] = useState<SupportSnippet | "new" | null>(null);
    const [deleting, setDeleting] = useState<SupportSnippet | null>(null);
    const topic = (key: string | null) =>
        key ? localizedName(categories.data?.find((c) => c.key === key)?.name, locale, key) : "—";
    return (
        <Panel
            title={t("settings.snippetsTitle")}
            description={t("settings.snippetsHint")}
            flush
            action={
                canEdit ? (
                    // oxlint-disable-next-line raayti/single-primary-action -- each settings section renders alone under its tab, so only one "new" button is ever on screen
                    <Button variant="primary" size="sm" onClick={() => setEditing("new")}>
                        <Plus className="size-4" aria-hidden="true" />
                        {t("settings.newSnippet")}
                    </Button>
                ) : null
            }
        >
            {snippets.isPending ? (
                <Skeleton className="m-4 h-40" />
            ) : (
                <Table className="console-table">
                    <TableHeader>
                        <TableRow>
                            <TableHead>{t("settings.snippetTitle")}</TableHead>
                            <TableHead className="w-40">{t("field.topic")}</TableHead>
                            <TableHead className="w-28">{t("settings.keywords")}</TableHead>
                            <TableHead className="w-24">{t("settings.active")}</TableHead>
                            <TableHead className="w-20" />
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {(snippets.data ?? []).map((row) => (
                            <TableRow key={row.id} className={cn(!row.active && "opacity-60")}>
                                <TableCell className="max-w-0">
                                    <span dir="auto" className="block truncate font-medium">
                                        {row.title}
                                    </span>
                                    <span dir="auto" className="block truncate text-muted-foreground text-xs">
                                        {row.body}
                                    </span>
                                </TableCell>
                                <TableCell className="text-muted-foreground">{topic(row.category_key)}</TableCell>
                                <TableCell className="tabular-nums">{formatNumber(row.keywords.length, locale)}</TableCell>
                                <TableCell>
                                    <Switch
                                        checked={row.active}
                                        disabled={!canEdit}
                                        onCheckedChange={(active) => crud.update.mutate({ id: row.id, input: { active } })}
                                        aria-label={t("settings.activeFor", { name: row.title })}
                                    />
                                </TableCell>
                                <TableCell>
                                    {canEdit ? (
                                        <span className="flex justify-end">
                                            <IconButton
                                                variant="ghost"
                                                size="xs"
                                                aria-label={t("common.edit")}
                                                onClick={() => setEditing(row)}
                                            >
                                                <Pencil className="size-3.5" aria-hidden="true" />
                                            </IconButton>
                                            <IconButton
                                                variant="ghost"
                                                size="xs"
                                                aria-label={t("common.delete")}
                                                onClick={() => setDeleting(row)}
                                            >
                                                <Trash2 className="size-3.5" aria-hidden="true" />
                                            </IconButton>
                                        </span>
                                    ) : null}
                                </TableCell>
                            </TableRow>
                        ))}
                    </TableBody>
                </Table>
            )}
            <OverlayTarget target={editing} identity={(row) => (row === "new" ? "new" : row.id)}>
                {(row, { open }) => (
                    <SnippetDialog
                        open={open}
                        snippet={row === "new" ? null : row}
                        onClose={() => setEditing(null)}
                        onSave={(input) =>
                            row === "new"
                                ? crud.create.mutateAsync(input).then(() => setEditing(null))
                                : crud.update.mutateAsync({ id: row.id, input }).then(() => setEditing(null))
                        }
                        t={t}
                    />
                )}
            </OverlayTarget>
            <OverlayTarget target={deleting} identity={(row) => row.id}>
                {(row, { open }) => (
                    <ConfirmDialog
                        open={open}
                        onOpenChange={(next) => !next && setDeleting(null)}
                        title={t("settings.deleteTitle", { name: row.title })}
                        confirmLabel={t("common.delete")}
                        cancelLabel={t("common.cancel")}
                        tone="danger"
                        onConfirm={() => crud.remove.mutateAsync(row.id).then(() => setDeleting(null))}
                    />
                )}
            </OverlayTarget>
        </Panel>
    );
}

function SnippetDialog({
    open,
    snippet,
    onClose,
    onSave,
    t,
}: {
    open: boolean;
    snippet: SupportSnippet | null;
    onClose: () => void;
    onSave: (input: SupportSnippetInput) => Promise<unknown>;
    t: SupportT;
}) {
    const locale = useLocale();
    const categories = useSupportCategories();
    const [title, setTitle] = useState(snippet?.title ?? "");
    const [body, setBody] = useState(snippet?.body ?? "");
    const [category, setCategory] = useState(snippet?.category_key ?? NONE);
    const [keywords, setKeywords] = useState((snippet?.keywords ?? []).join("، "));
    const [saving, setSaving] = useState(false);
    return (
        <Dialog
            open={open}
            onOpenChange={(next) => !next && onClose()}
            title={snippet ? t("settings.editSnippet") : t("settings.newSnippet")}
            size="lg"
            footer={
                <>
                    <Button variant="ghost" onClick={onClose}>
                        {t("common.cancel")}
                    </Button>
                    <Button
                        variant="primary"
                        disabled={title.trim() === "" || body.trim() === "" || saving}
                        onClick={() => {
                            setSaving(true);
                            onSave({
                                title: title.trim(),
                                body,
                                category_key: category === NONE ? null : category,
                                keywords: splitList(keywords),
                                active: snippet?.active ?? true,
                            }).finally(() => setSaving(false));
                        }}
                    >
                        {t("common.save")}
                    </Button>
                </>
            }
        >
            <div className="flex flex-col gap-3">
                <Field id="snippet-title" label={t("settings.snippetTitle")}>
                    <Input
                        id="snippet-title"
                        dir="auto"
                        value={title}
                        maxLength={160}
                        onChange={(e) => setTitle(e.target.value)}
                    />
                </Field>
                <Field id="snippet-body" label={t("settings.snippetBody")}>
                    <Textarea
                        id="snippet-body"
                        dir="auto"
                        rows={6}
                        value={body}
                        maxLength={4000}
                        onChange={(e) => setBody(e.target.value)}
                    />
                </Field>
                <Field label={t("field.topic")}>
                    <ConsoleSelect
                        value={category}
                        onValueChange={setCategory}
                        ariaLabel={t("field.topic")}
                        options={[
                            { value: NONE, label: "—" },
                            ...(categories.data ?? []).map((c) => ({
                                value: c.key,
                                label: localizedName(c.name, locale, c.key),
                            })),
                        ]}
                    />
                </Field>
                <Field id="snippet-keywords" label={t("settings.keywords")} hint={t("settings.keywordsHint")}>
                    <Input id="snippet-keywords" dir="auto" value={keywords} onChange={(e) => setKeywords(e.target.value)} />
                </Field>
            </div>
        </Dialog>
    );
}

/** Teams and their members (topic routing lands tickets on a team; «بعدی» picks from my teams). */
export function TeamsSection({ canEdit }: { canEdit: boolean }) {
    const t = useTranslations("Support");
    const locale = useLocale();
    const teams = useSupportTeams();
    const crud = useSupportTeamCrud({ saved: t("settings.saved"), deleted: t("settings.deleted") });
    const [editing, setEditing] = useState<SupportTeam | "new" | null>(null);
    const [deleting, setDeleting] = useState<SupportTeam | null>(null);
    return (
        <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
                <p className="text-muted-foreground text-sm">{t("settings.teamsHint")}</p>
                {canEdit ? (
                    // oxlint-disable-next-line raayti/single-primary-action -- each settings section renders alone under its tab, so only one "new" button is ever on screen
                    <Button variant="primary" size="sm" onClick={() => setEditing("new")}>
                        <Plus className="size-4" aria-hidden="true" />
                        {t("settings.newTeam")}
                    </Button>
                ) : null}
            </div>
            {teams.isPending ? <Skeleton className="h-40" /> : null}
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                {(teams.data ?? []).map((team) => (
                    <section key={team.id} className={cn("mission-panel flex flex-col gap-2 p-4", !team.active && "opacity-60")}>
                        <header className="flex items-start justify-between gap-2">
                            <div className="flex flex-col gap-0.5">
                                <h3 className="font-semibold text-sm">{localizedName(team.name, locale, team.key)}</h3>
                                <Code bare className="text-muted-foreground text-xs">
                                    {team.key}
                                </Code>
                            </div>
                            {canEdit ? (
                                <span className="flex">
                                    <IconButton
                                        variant="ghost"
                                        size="xs"
                                        aria-label={t("common.edit")}
                                        onClick={() => setEditing(team)}
                                    >
                                        <Pencil className="size-3.5" aria-hidden="true" />
                                    </IconButton>
                                    <IconButton
                                        variant="ghost"
                                        size="xs"
                                        aria-label={t("common.delete")}
                                        onClick={() => setDeleting(team)}
                                    >
                                        <Trash2 className="size-3.5" aria-hidden="true" />
                                    </IconButton>
                                </span>
                            ) : null}
                        </header>
                        {team.members.length === 0 ? (
                            <p className="text-muted-foreground text-xs">{t("settings.noMembers")}</p>
                        ) : (
                            <ul className="flex flex-wrap gap-1">
                                {team.members.map((member) => (
                                    <li
                                        key={member.platform_user_id}
                                        className={cn(
                                            "inline-flex items-center gap-1 rounded-sm px-1.5 py-0.5 text-xs",
                                            member.is_lead ? "bg-accent-subtle text-accent-subtle-foreground" : "bg-secondary",
                                        )}
                                    >
                                        <bdi dir="auto">{member.name}</bdi>
                                        {member.is_lead ? <span>· {t("settings.lead")}</span> : null}
                                        {member.away ? (
                                            <span className="text-muted-foreground">· {t("composer.away")}</span>
                                        ) : null}
                                    </li>
                                ))}
                            </ul>
                        )}
                    </section>
                ))}
            </div>
            <OverlayTarget target={editing} identity={(row) => (row === "new" ? "new" : row.id)}>
                {(row, { open }) => (
                    <TeamDialog
                        open={open}
                        team={row === "new" ? null : row}
                        onClose={() => setEditing(null)}
                        onSave={(input) =>
                            row === "new"
                                ? crud.create.mutateAsync(input).then(() => setEditing(null))
                                : crud.update.mutateAsync({ id: row.id, input }).then(() => setEditing(null))
                        }
                        t={t}
                    />
                )}
            </OverlayTarget>
            <OverlayTarget target={deleting} identity={(row) => row.id}>
                {(row, { open }) => (
                    <ConfirmDialog
                        open={open}
                        onOpenChange={(next) => !next && setDeleting(null)}
                        title={t("settings.deleteTitle", { name: localizedName(row.name, locale, row.key) })}
                        confirmLabel={t("common.delete")}
                        cancelLabel={t("common.cancel")}
                        tone="danger"
                        onConfirm={() => crud.remove.mutateAsync(row.id).then(() => setDeleting(null))}
                    />
                )}
            </OverlayTarget>
        </div>
    );
}

function TeamDialog({
    open,
    team,
    onClose,
    onSave,
    t,
}: {
    open: boolean;
    team: SupportTeam | null;
    onClose: () => void;
    onSave: (input: SupportTeamInput) => Promise<unknown>;
    t: SupportT;
}) {
    const operators = useSupportOperators();
    const [key, setKey] = useState(team?.key ?? "");
    const [fa, setFa] = useState(team?.name.fa ?? "");
    const [en, setEn] = useState(team?.name.en ?? "");
    const [members, setMembers] = useState<Map<number, boolean>>(
        () => new Map((team?.members ?? []).map((m) => [m.platform_user_id, m.is_lead])),
    );
    const [active, setActive] = useState(team?.active ?? true);
    const [saving, setSaving] = useState(false);
    const valid = /^[a-z][a-z0-9_]{1,31}$/u.test(key) && fa.trim() !== "";
    return (
        <Dialog
            open={open}
            onOpenChange={(next) => !next && onClose()}
            title={team ? t("settings.editTeam") : t("settings.newTeam")}
            footer={
                <>
                    <Button variant="ghost" onClick={onClose}>
                        {t("common.cancel")}
                    </Button>
                    <Button
                        variant="primary"
                        disabled={!valid || saving}
                        onClick={() => {
                            setSaving(true);
                            onSave({
                                key,
                                name: { fa: fa.trim(), en: en.trim() },
                                active,
                                members: [...members.entries()].map(([id, lead]) => ({ platform_user_id: id, is_lead: lead })),
                            }).finally(() => setSaving(false));
                        }}
                    >
                        {t("common.save")}
                    </Button>
                </>
            }
        >
            <div className="flex flex-col gap-3">
                <div className="grid gap-3 sm:grid-cols-2">
                    <Field id="team-fa" label={t("settings.nameFa")}>
                        <Input id="team-fa" dir="rtl" value={fa} maxLength={80} onChange={(e) => setFa(e.target.value)} />
                    </Field>
                    <Field id="team-en" label={t("settings.nameEn")}>
                        <Input id="team-en" dir="ltr" value={en} maxLength={80} onChange={(e) => setEn(e.target.value)} />
                    </Field>
                </div>
                <Field id="team-key" label={t("settings.key")} hint={t("settings.keyHint")}>
                    <Input
                        id="team-key"
                        dir="ltr"
                        value={key}
                        disabled={team !== null}
                        onChange={(e) => setKey(e.target.value.trim())}
                    />
                </Field>
                <label className="flex items-center gap-2 text-sm">
                    <Switch checked={active} onCheckedChange={setActive} />
                    {t("settings.active")}
                </label>
                <fieldset className="flex flex-col gap-2">
                    <legend className="mb-1 font-medium text-sm">{t("settings.members")}</legend>
                    {(operators.data ?? []).map((op) => (
                        <div key={op.id} className="flex items-center justify-between gap-2 text-sm">
                            <label className="flex items-center gap-2">
                                <Checkbox
                                    checked={members.has(op.id)}
                                    onCheckedChange={(v) =>
                                        setMembers((current) => {
                                            const next = new Map(current);
                                            if (v === true) next.set(op.id, false);
                                            else next.delete(op.id);
                                            return next;
                                        })
                                    }
                                />
                                <bdi dir="auto">{op.name}</bdi>
                            </label>
                            {members.has(op.id) ? (
                                <label className="flex items-center gap-2 text-muted-foreground text-xs">
                                    <Switch
                                        checked={members.get(op.id) === true}
                                        onCheckedChange={(lead) => setMembers((current) => new Map(current).set(op.id, lead))}
                                    />
                                    {t("settings.lead")}
                                </label>
                            ) : null}
                        </div>
                    ))}
                </fieldset>
            </div>
        </Dialog>
    );
}
