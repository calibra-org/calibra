"use client";

import type { LinkTarget, LinkValue } from "@raayti/links";
import type { Editor } from "@tiptap/react";
import { useTranslations } from "next-intl";
import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";

import { richTextHref } from "#/components/link-picker/href";
import { LazyLinkPickerPanel } from "#/components/link-picker/lazy-panel";
import { Button } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "#/components/ui/popover";
import { linkDisplayText, normalizeLinkHref } from "#/components/ui/rich-text-link";
import { SegmentedControl, SegmentedControlItem } from "#/components/ui/segmented-control";
import { Link2 } from "#/icons";

import { ToolButton } from "./tool-button";

interface LinkControlProps {
    editor: Editor | null;
    active: boolean;
    /** Controlled open state, so `Mod+K` in the text can open the toolbar's popover. */
    open?: boolean;
    onOpenChange?: (next: boolean) => void;
    disabled?: boolean;
}

/** How the link popover sets a link: pick a page of the shop, or type an address. */
type LinkMode = "shop" | "address";

/**
 * Link button + popover (toolbar and the selection bubble). Its primary way is the shop link picker
 * ("A page of your shop"): the picked target becomes an id-based href (`/category/12`, which the
 * storefront redirects to the localized slug) because rich text stores a plain href that nothing
 * resolves later. The "Address" mode is the raw field, prefilled with the link under the cursor and
 * validated against the same scheme allowlist the sanitizer enforces (a bare `example.com` gets
 * `https://`, `mailto:` / `tel:` work); an empty value removes the link. The picker's "another
 * website" option hands off to it. With nothing selected and the cursor outside a link, the
 * target's name (or the address) is inserted as the link text.
 *
 * Deliberately not a `<form>`: the popover portals out of the DOM, but React still bubbles its
 * `submit` into the surrounding product form, which would save the whole product on Enter.
 */
export function LinkControl({ editor, active, open: controlledOpen, onOpenChange, disabled = false }: LinkControlProps) {
    const t = useTranslations("RichTextEditor");
    const inputId = useId();
    const errorId = useId();
    const [localOpen, setLocalOpen] = useState(false);
    const open = controlledOpen ?? localOpen;
    const [mode, setMode] = useState<LinkMode>("shop");
    const [draft, setDraft] = useState("");
    const [invalid, setInvalid] = useState(false);
    const addressRef = useRef<HTMLInputElement>(null);
    const seededFor = useRef(false);

    const setOpen = (next: boolean) => {
        setLocalOpen(next);
        onOpenChange?.(next);
    };

    /** Seed the fields whenever the popover opens, however it was opened (click or `Mod+K`). */
    useEffect(() => {
        if (!open) {
            seededFor.current = false;
            return;
        }
        if (seededFor.current || editor === null) return;
        seededFor.current = true;
        const current = (editor.getAttributes("link").href as string | undefined) ?? "";
        setDraft(current);
        setMode(current ? "address" : "shop");
        setInvalid(false);
    }, [open, editor]);

    /** The address field takes focus when it shows (opening on an existing link, or the picker's hand-off). */
    useEffect(() => {
        if (!open || mode !== "address") return;
        const frame = requestAnimationFrame(() => addressRef.current?.focus());
        return () => cancelAnimationFrame(frame);
    }, [open, mode]);

    const removeLink = () => {
        editor?.chain().focus().extendMarkRange("link").unsetLink().run();
        setOpen(false);
    };

    /** Writes `href` on the selection, or inserts `text` carrying it at a bare cursor. */
    const setHref = (href: string, text: string) => {
        if (!editor) return;
        if (editor.state.selection.empty && !editor.isActive("link")) {
            /** A bare cursor has no text to wrap — `setLink` would only arm a stored mark and nothing visible happens. */
            editor
                .chain()
                .focus()
                .insertContent({ type: "text", text, marks: [{ type: "link", attrs: { href } }] })
                .run();
        } else {
            editor.chain().focus().extendMarkRange("link").setLink({ href }).run();
        }
        setOpen(false);
    };

    const apply = () => {
        if (!editor) return;
        const result = normalizeLinkHref(draft);
        if (result.kind === "invalid") {
            setInvalid(true);
            return;
        }
        if (result.kind === "remove") {
            removeLink();
            return;
        }
        setHref(result.href, linkDisplayText(result.href));
    };

    const pick = (link: LinkValue, target: LinkTarget | null) => {
        const href = richTextHref(link, target);
        const result = href === null ? null : normalizeLinkHref(href);
        if (result?.kind !== "set") {
            /** Nothing storable (should not happen for a picked target): let the merchant type it instead. */
            setDraft(href ?? "");
            setMode("address");
            return;
        }
        setHref(result.href, target?.label || linkDisplayText(result.href));
    };

    const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
        if (event.key !== "Enter") return;
        event.preventDefault();
        apply();
    };

    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger
                disabled={editor === null || disabled}
                render={(props) => (
                    <ToolButton {...props} label={t("link")} keys="Mod+K" active={active}>
                        <Link2 aria-hidden="true" />
                    </ToolButton>
                )}
            />
            <PopoverContent className="flex w-[26rem] max-w-[calc(100vw-2rem)] flex-col overflow-hidden p-0">
                <div className="border-border border-b p-2">
                    <SegmentedControl aria-label={t("linkModeLabel")} value={mode} onValueChange={setMode} className="w-full">
                        <SegmentedControlItem value="shop" className="flex-1">
                            {t("linkModeShop")}
                        </SegmentedControlItem>
                        <SegmentedControlItem value="address" className="flex-1">
                            {t("linkModeAddress")}
                        </SegmentedControlItem>
                    </SegmentedControl>
                </div>
                {mode === "shop" ? (
                    <LazyLinkPickerPanel
                        value={null}
                        onPick={pick}
                        onClose={() => setOpen(false)}
                        onExternal={(initial) => {
                            setDraft(initial);
                            setInvalid(false);
                            setMode("address");
                        }}
                    />
                ) : (
                    <div className="flex flex-col gap-2 p-3">
                        <label htmlFor={inputId} className="font-medium text-ui">
                            {t("linkUrl")}
                        </label>
                        <Input
                            id={inputId}
                            dir="ltr"
                            inputMode="url"
                            autoComplete="off"
                            ref={addressRef}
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
                                {t("linkInvalid")}
                            </p>
                        ) : null}
                        <div className="flex items-center justify-end gap-2 pt-1">
                            {active ? (
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    tone="danger"
                                    className="me-auto"
                                    onClick={removeLink}
                                >
                                    {t("linkRemove")}
                                </Button>
                            ) : null}
                            <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)}>
                                {t("linkCancel")}
                            </Button>
                            <Button variant="primary" type="button" size="sm" onClick={apply}>
                                {t("linkApply")}
                            </Button>
                        </div>
                    </div>
                )}
            </PopoverContent>
        </Popover>
    );
}
