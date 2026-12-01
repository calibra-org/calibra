"use client";

import { useTranslations } from "next-intl";
import { type FormEvent, useId, useState } from "react";

import { useEditor, useEditorStore } from "../state/context";
import { Button, Dialog, Field, Input, RadioGroup } from "../ui";

/**
 * "New page…" from the editor (docs/pages.md §1 Should 7): pick a starter (Blank, About, Contact,
 * FAQ, the policies, Landing), give it a Persian title (English is optional: without it no English
 * copy is seeded and nothing English blocks publishing), and the page is created as a draft and
 * opened. The slug comes from the preset or the title; the admin's page settings can change it.
 */
export function NewPageDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
    const t = useTranslations("composer.editor.pages.create");
    const id = useId();
    return (
        <Dialog
            open={open}
            onOpenChange={onOpenChange}
            title={t("title")}
            description={t("description")}
            size="lg"
            footer={
                <div className="flex justify-end gap-2">
                    <Button variant="ghost" onClick={() => onOpenChange(false)}>
                        {t("cancel")}
                    </Button>
                    <Button type="submit" form={`${id}-form`} data-testid="composer-page-create">
                        {t("submit")}
                    </Button>
                </div>
            }
        >
            {/* A fresh form (preset, titles, error) every time the dialog opens. */}
            {open ? <NewPageForm formId={`${id}-form`} onCreated={() => onOpenChange(false)} /> : <div className="h-64" />}
        </Dialog>
    );
}

function NewPageForm({ formId, onCreated }: { formId: string; onCreated: () => void }) {
    const t = useTranslations("composer.editor.pages.create");
    const store = useEditorStore();
    const presets = useEditor((s) => s.manifest.contentPage?.presets ?? []);
    const [preset, setPreset] = useState("blank");
    const [fa, setFa] = useState("");
    const [en, setEn] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const id = useId();

    const choose = (key: string) => {
        const previous = presets.find((candidate) => candidate.key === preset);
        const next = presets.find((candidate) => candidate.key === key);
        setPreset(key);
        /** The preset's title fills the field until the merchant typed their own. */
        if (next && (fa.trim() === "" || fa === previous?.title.fa)) setFa(next.key === "blank" ? "" : (next.title.fa ?? ""));
        if (next && en !== "" && en === previous?.title.en) setEn(next.title.en ?? "");
    };

    const submit = async (event: FormEvent) => {
        event.preventDefault();
        if (fa.trim() === "") {
            setError(t("titleRequired"));
            return;
        }
        setBusy(true);
        setError(null);
        const result = await store.createPage({ preset, title: { fa: fa.trim(), en: en.trim() || null } });
        setBusy(false);
        if (result.ok) {
            onCreated();
            const url = new URL(window.location.href);
            url.searchParams.set("page", `page:${result.id}`);
            window.history.replaceState(window.history.state, "", url);
            return;
        }
        setError(t.has(`errors.${result.code}`) ? t(`errors.${result.code}`) : t("errors.generic"));
    };

    return (
        <form id={formId} onSubmit={submit} aria-busy={busy} className="flex flex-col gap-4 p-4">
            <RadioGroup
                label={t("preset")}
                variant="cards"
                value={preset}
                onValueChange={choose}
                className="sm:grid-cols-3"
                options={presets.map((candidate) => ({
                    value: candidate.key,
                    label: t(`presets.${candidate.key}.label`),
                    description: t(`presets.${candidate.key}.description`),
                }))}
            />
            <Field label={t("titleFa")} htmlFor={`${id}-fa`} error={error ?? undefined}>
                <Input
                    id={`${id}-fa`}
                    dir="rtl"
                    lang="fa"
                    value={fa}
                    maxLength={120}
                    autoComplete="off"
                    enterKeyHint="done"
                    invalid={error !== null && fa.trim() === ""}
                    onChange={(event) => setFa(event.target.value)}
                    data-testid="composer-page-title-fa"
                />
            </Field>
            <Field label={t("titleEn")} htmlFor={`${id}-en`} hint={t("titleEnHint")} optional={t("optional")}>
                <Input
                    id={`${id}-en`}
                    dir="ltr"
                    lang="en"
                    value={en}
                    maxLength={120}
                    autoComplete="off"
                    enterKeyHint="done"
                    onChange={(event) => setEn(event.target.value)}
                />
            </Field>
        </form>
    );
}
