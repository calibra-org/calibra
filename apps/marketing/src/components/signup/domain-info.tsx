import { type MouseEvent, type ReactNode, useRef } from "react";

import { plainButtonClasses } from "#/components/cta/button-classes";
import { Globe, Info, ListPlus, Lock, ShieldCheck } from "#/icons";

import { fillBdi } from "./parts";
import type { SignupStrings } from "./signup-types";

/**
 * «I have my own domain» beside the address, and the dialog that says how a shop moves to it. Its art
 * shows the move: an address bar whose free address becomes the merchant's own. What it promises is what
 * the product does: the merchant adds the domain in the panel (Settings → Domains), creates the one DNS
 * record shown there, and the certificate follows by itself.
 */
export function DomainInfo({ strings, host }: { strings: SignupStrings["shop"]["domain"]; host: string }) {
    const dialog = useRef<HTMLDialogElement>(null);
    const title = useRef<HTMLHeadingElement>(null);
    const open = () => {
        dialog.current?.showModal();
        title.current?.focus();
    };
    const closeOnBackdrop = (event: MouseEvent) => {
        if (event.target === dialog.current) dialog.current?.close();
    };
    const steps: [typeof Globe, ReactNode, ReactNode][] = [
        [Globe, strings.ask.title, strings.ask.body],
        [ListPlus, fillBdi(strings.record.title, "record", "DNS"), strings.record.body],
        [ShieldCheck, strings.secure.title, fillBdi(strings.secure.body, "secure", "TLS")],
    ];
    return (
        <>
            <button type="button" aria-haspopup="dialog" onClick={open} className="su-domain-open mk-focus-ring">
                <Info aria-hidden="true" />
                {strings.open}
            </button>
            {/* oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions -- a press on the backdrop closes; the keyboard has Escape and the button */}
            <dialog ref={dialog} className="su-dialog" aria-labelledby="signup-domain-title" onClick={closeOnBackdrop}>
                <div className="su-dialog-art" aria-hidden="true">
                    <span dir="ltr" lang="en">
                        <Lock strokeWidth={2.25} />
                        <bdi>{host}</bdi>
                        <bdi>{strings.example}</bdi>
                    </span>
                </div>
                <div className="su-dialog-body">
                    <h2 id="signup-domain-title" ref={title} tabIndex={-1}>
                        {strings.title}
                    </h2>
                    <p>{strings.lede}</p>
                    <ol>
                        {steps.map(([Icon, heading, body], index) => (
                            <li key={index}>
                                <Icon aria-hidden="true" strokeWidth={1.75} />
                                <strong>{heading}</strong>
                                <span>{body}</span>
                            </li>
                        ))}
                    </ol>
                </div>
                <div className="su-dialog-foot">
                    <button
                        type="button"
                        onClick={() => dialog.current?.close()}
                        className={plainButtonClasses({ variant: "primary", size: "xl" })}
                    >
                        {strings.close}
                    </button>
                </div>
            </dialog>
        </>
    );
}
