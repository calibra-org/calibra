"use client";

import { safeHref } from "@raayti/shared/light-markdown";
import type { Editor } from "@tiptap/react";
import { useTranslations } from "next-intl";
import { type KeyboardEvent, useId, useRef, useState } from "react";

import { Button } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "#/components/ui/popover";
import { ExternalLink, Link2, Unlink } from "#/icons";

import { ToolButton } from "../core/tool-button";

/**
 * What the member typed, as a link: a full `http(s)` address, or a bare host (`docs.raayti.com/x`)
 * read as `https://`. `null` for anything else (another scheme, spaces, no host).
 */
export function supportLinkHref(raw: string): string | null {
    const value = raw.trim();
    if (value === "" || /\s/.test(value)) return null;
    if (/^https?:\/\//i.test(value)) return safeHref(value);
    if (/^[a-z][a-z0-9+.-]*:/i.test(value)) return null;
    if (!/^[\p{L}\p{N}-]+(\.[\p{L}\p{N}-]+)+([/?#:].*)?$/u.test(value)) return null;
    return safeHref(`https://${value}`);
}

export interface SupportLinkPopoverProps {
    editor: Editor | null;
    active: boolean;
    open: boolean;
    onOpenChange: (open: boolean) => void;
    disabled?: boolean;
    /** Why the control is off, when the person can change that. */
    disabledReason?: string;
}

/**
 * The support editor's link control: a toolbar button and ⌘/Ctrl+K open one field for the address
 * (left to right, `https://` assumed for a bare host, anything but `http(s)` refused with a reason).
 * On a link it seeds the field and offers «باز کردن» and «حذف پیوند»; with a bare caret it inserts
 * the address itself as the link. Enter applies, Esc closes, and the focus goes back to the text.
 */
export function SupportLinkPopover({ editor, active, open, onOpenChange, disabled, disabledReason }: SupportLinkPopoverProps) {
    const t = useTranslations("Support.editor.link");
    const inputId = useId();
    const errorId = useId();
    const [draft, setDraft] = useState("");
    const [invalid, setInvalid] = useState(false);
    const inputRef = useRef<HTMLInputElement>(null);
    const current = editor && active ? ((editor.getAttributes("link").href as string | undefined) ?? "") : "";

    /** Seed the field each time the popover opens, however it opened (the button or ⌘/Ctrl+K). */
    const [seeded, setSeeded] = useState(false);
    if (open !== seeded) {
        setSeeded(open);
        if (open) {
            setDraft(editor ? ((editor.getAttributes("link").href as string | undefined) ?? "") : "");
            setInvalid(false);
        }
    }

    const close = () => {
        onOpenChange(false);
        editor?.commands.focus();
    };

    const remove = () => {
        editor?.chain().focus().extendMarkRange("link").unsetLink().run();
        onOpenChange(false);
    };

    const apply = () => {
        if (editor === null) return;
        if (draft.trim() === "") {
            if (active) remove();
            else close();
            return;
        }
        const href = supportLinkHref(draft);
        if (href === null) {
            setInvalid(true);
            return;
        }
        if (editor.state.selection.empty && !editor.isActive("link")) {
            editor
                .chain()
                .focus()
                .insertContent({ type: "text", text: draft.trim(), marks: [{ type: "link", attrs: { href } }] })
                .unsetMark("link")
                .run();
        } else {
            editor.chain().focus().extendMarkRange("link").setLink({ href }).setMeta("preventAutolink", true).run();
        }
        onOpenChange(false);
    };

    const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
        if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
        event.preventDefault();
        apply();
    };

    return (
        <Popover open={open} onOpenChange={(next) => (next ? onOpenChange(true) : close())}>
            <PopoverTrigger
                disabled={editor === null || disabled}
                render={(props) => (
                    <ToolButton {...props} label={t("button")} keys="Mod+K" active={active} disabledReason={disabledReason}>
                        <Link2 aria-hidden="true" />
                    </ToolButton>
                )}
            />
            <PopoverContent className="flex w-[22rem] max-w-[calc(100vw-2rem)] flex-col gap-2 p-3" initialFocus={inputRef}>
                <label htmlFor={inputId} className="font-medium text-ui">
                    {active ? t("editTitle") : t("addTitle")}
                </label>
                <Input
                    id={inputId}
                    ref={inputRef}
                    dir="ltr"
                    inputMode="url"
                    autoComplete="off"
                    spellCheck={false}
                    placeholder="https://"
                    value={draft}
                    aria-invalid={invalid || undefined}
                    aria-describedby={invalid ? errorId : undefined}
                    onChange={(event) => {
                        setDraft(event.target.value);
                        setInvalid(false);
                    }}
                    onKeyDown={onKeyDown}
                />
                {invalid ? (
                    <p id={errorId} role="alert" className="text-danger text-meta">
                        {t("invalid")}
                    </p>
                ) : (
                    <p className="text-meta text-muted-foreground">{t("hint")}</p>
                )}
                <div className="flex items-center gap-1 pt-1">
                    {active && current !== "" ? (
                        <>
                            <Button
                                size="xs"
                                variant="ghost"
                                render={
                                    <a href={current} target="_blank" rel="noopener noreferrer nofollow" aria-label={t("open")} />
                                }
                            >
                                <ExternalLink className="size-3.5" aria-hidden="true" />
                                {t("open")}
                            </Button>
                            <Button size="xs" variant="ghost" tone="danger" onClick={remove}>
                                <Unlink className="size-3.5" aria-hidden="true" />
                                {t("remove")}
                            </Button>
                        </>
                    ) : null}
                    <Button size="xs" variant="ghost" className="ms-auto" onClick={close}>
                        {t("cancel")}
                    </Button>
                    <Button size="xs" variant="primary" onClick={apply}>
                        {t("apply")}
                    </Button>
                </div>
            </PopoverContent>
        </Popover>
    );
}
