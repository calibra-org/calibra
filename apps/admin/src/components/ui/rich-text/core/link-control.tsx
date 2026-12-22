"use client";

import type { LinkTarget, LinkValue } from "@raayti/links";
import type { Editor } from "@tiptap/react";
import { useTranslations } from "next-intl";
import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";

import { LazyLinkPickerPanel } from "#/components/link-picker/lazy-panel";
import { Button } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "#/components/ui/popover";
import { SegmentedControl, SegmentedControlItem } from "#/components/ui/segmented-control";
import { Link2 } from "#/icons";

import { HREF_LINK_CODEC, type LinkCodec, type LinkWrite } from "./link-codec";
import { ToolButton } from "./tool-button";

interface LinkControlProps {
    editor: Editor | null;
    active: boolean;
    /** Controlled open state, so `Mod+K` in the text can open the toolbar's popover. */
    open?: boolean;
    onOpenChange?: (next: boolean) => void;
    disabled?: boolean;
    /** Why the control is off, when the person can change that. */
    disabledReason?: string;
    /** How the preset stores the link (default: the description's plain `href`). */
    codec?: LinkCodec;
}

/** How the link popover sets a link: pick a page of the shop, or type an address. */
type LinkMode = "shop" | "address";

/**
 * Link button + popover (toolbar and the selection bubble). Its primary way is the shop link picker
 * ("A page of your shop"); the "Address" mode is the raw field, prefilled with the link under the
 * cursor; an empty value removes the link. The picker's "another website" option hands off to it.
 * What a pick or an address becomes is the preset's {@link LinkCodec}: the description stores a
 * plain href (an id-based `/category/12` for a pick, which the storefront redirects to the slug;
 * `mailto:` / `tel:` allowed), the post a structured `LinkValue`. With nothing selected and the cursor outside a link, the
 * target's name (or the address) is inserted as the link text.
 *
 * Deliberately not a `<form>`: the popover portals out of the DOM, but React still bubbles its
 * `submit` into the surrounding product form, which would save the whole product on Enter.
 */
export function LinkControl({
    editor,
    active,
    open: controlledOpen,
    onOpenChange,
    disabled = false,
    disabledReason,
    codec = HREF_LINK_CODEC,
}: LinkControlProps) {
    const t = useTranslations("RichTextEditor");
    const inputId = useId();
    const errorId = useId();
    const [localOpen, setLocalOpen] = useState(false);
    const open = controlledOpen ?? localOpen;
    const [mode, setMode] = useState<LinkMode>("shop");
    const [draft, setDraft] = useState("");
    const [current, setCurrent] = useState<LinkValue | null>(null);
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
        const seed = codec.seed(editor);
        setDraft(seed.address);
        setCurrent(seed.value);
        setMode(seed.address ? "address" : "shop");
        setInvalid(false);
    }, [open, editor, codec]);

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

    /** Writes the link on the selection, or inserts `text` carrying it at a bare cursor. */
    const write = ({ attrs, text }: LinkWrite) => {
        if (!editor) return;
        if (editor.state.selection.empty && !editor.isActive("link")) {
            /** A bare cursor has no text to wrap — setting the mark would only arm a stored mark and nothing visible happens. */
            editor
                .chain()
                .focus()
                .insertContent({ type: "text", text, marks: [{ type: "link", attrs }] })
                .run();
        } else {
            editor.chain().focus().extendMarkRange("link").setMark("link", attrs).setMeta("preventAutolink", true).run();
        }
        setOpen(false);
    };

    const apply = () => {
        if (!editor) return;
        const result = codec.fromAddress(draft);
        if (result === "invalid") {
            setInvalid(true);
            return;
        }
        if (result === "remove") {
            removeLink();
            return;
        }
        write(result);
    };

    const pick = (link: LinkValue, target: LinkTarget | null) => {
        const result = codec.fromPick(link, target);
        if ("address" in result) {
            /** Nothing storable (should not happen for a picked target): let the merchant type it instead. */
            setDraft(result.address);
            setMode("address");
            return;
        }
        write(result);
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
                    <ToolButton {...props} label={t("link")} keys="Mod+K" active={active} disabledReason={disabledReason}>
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
                        value={current}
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
                                {t(codec.invalidMessage)}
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
