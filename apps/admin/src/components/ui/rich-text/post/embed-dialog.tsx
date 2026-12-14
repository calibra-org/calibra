"use client";

import { type EmbedTarget, parseEmbedUrl } from "@raayti/composer/post";
import { useTranslations } from "next-intl";
import { type FormEvent, useId, useState } from "react";

import { Button } from "#/components/ui/button";
import { Dialog } from "#/components/ui/dialog";
import { Input } from "#/components/ui/input";
import { ProviderLogo } from "#/components/ui/provider-logo";

export interface EmbedDialogProps {
    open: boolean;
    /** `insert`: a new video block; `replace`: another video in an existing one. */
    mode: "insert" | "replace";
    /** The address the field starts with (the current video's page on replace). */
    initialUrl?: string;
    onSubmit: (target: EmbedTarget) => void;
    onClose: () => void;
}

/**
 * «ویدیو»: the address of an Aparat or YouTube video, read by `parseEmbedUrl` as it is typed (the
 * provider's logo shows once it is recognised). Only the provider, the id and a YouTube start time
 * are kept; anything else is refused in place with the accepted forms.
 */
export function EmbedDialog({ open, mode, initialUrl = "", onSubmit, onClose }: EmbedDialogProps) {
    const t = useTranslations("RichTextEditor.blocks.embed");
    const tc = useTranslations("RichTextEditor");
    const fieldId = useId();
    const helpId = useId();
    const errorId = useId();
    const formId = useId();
    const [url, setUrl] = useState(initialUrl);
    const [invalid, setInvalid] = useState(false);
    const target = parseEmbedUrl(url);

    const submit = (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        /** Keep the submit inside the dialog: React bubbles it into the post form through the portal. */
        event.stopPropagation();
        if (target === null) {
            setInvalid(true);
            document.getElementById(fieldId)?.focus();
            return;
        }
        onSubmit(target);
    };

    return (
        <Dialog
            open={open}
            onOpenChange={(next) => {
                if (!next) onClose();
            }}
            title={mode === "insert" ? t("insertTitle") : t("replaceTitle")}
            footer={
                <>
                    <Button type="button" variant="ghost" size="sm" onClick={onClose}>
                        {tc("cancel")}
                    </Button>
                    <Button type="submit" form={formId} variant="primary" size="sm">
                        {mode === "insert" ? t("insert") : t("replace")}
                    </Button>
                </>
            }
        >
            <form id={formId} noValidate onSubmit={submit} className="flex flex-col gap-1.5">
                <label htmlFor={fieldId} className="font-medium text-foreground text-ui">
                    {t("url")}
                </label>
                <div className="flex items-center gap-2">
                    <Input
                        id={fieldId}
                        dir="ltr"
                        type="url"
                        inputMode="url"
                        autoComplete="off"
                        spellCheck={false}
                        value={url}
                        placeholder="https://www.aparat.com/v/…"
                        aria-invalid={invalid || undefined}
                        aria-describedby={invalid ? errorId : helpId}
                        onChange={(event) => {
                            setUrl(event.target.value);
                            setInvalid(false);
                        }}
                        className="min-w-0 flex-1"
                    />
                    {target !== null && <ProviderLogo code={target.provider} alt={t(`providers.${target.provider}`)} />}
                </div>
                {invalid ? (
                    <p id={errorId} role="alert" className="text-danger text-meta">
                        {t("invalid")}
                    </p>
                ) : (
                    <p id={helpId} className="text-meta text-muted-foreground">
                        {t("urlHelp")}
                    </p>
                )}
            </form>
        </Dialog>
    );
}
