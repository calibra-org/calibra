import { type MouseEvent, useRef } from "react";

import { plainButtonClasses } from "#/components/cta/button-classes";
import { ArrowEnd, Info } from "#/icons";

import { fillBdi } from "./parts";
import type { SignupStrings } from "./signup-types";

/**
 * «I have my own domain» beside the address, and the dialog that says how a shop moves to it. What it
 * promises is what the product does: the merchant adds the domain in the panel (Settings → Domains),
 * creates the one DNS record shown there, and the certificate follows by itself.
 */
export function DomainInfo({ strings, host }: { strings: SignupStrings["shop"]["domain"]; host: string }) {
    const dialog = useRef<HTMLDialogElement>(null);
    const closeOnBackdrop = (event: MouseEvent) => {
        if (event.target === dialog.current) dialog.current?.close();
    };
    return (
        <>
            <button
                type="button"
                aria-haspopup="dialog"
                onClick={() => dialog.current?.showModal()}
                className="su-domain-open mk-focus-ring"
            >
                <Info aria-hidden="true" />
                {strings.open}
            </button>
            {/* oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions -- a press on the backdrop closes; the keyboard has Escape and the button */}
            <dialog ref={dialog} className="su-dialog" aria-labelledby="signup-domain-title" onClick={closeOnBackdrop}>
                <div className="su-dialog-body">
                    <h2 id="signup-domain-title">{strings.title}</h2>
                    <p>{strings.lede}</p>
                    <div className="su-move">
                        <span>
                            <small>{strings.free}</small>
                            <bdi dir="ltr" lang="en">
                                {host}
                            </bdi>
                        </span>
                        <ArrowEnd aria-hidden="true" />
                        <span>
                            <small>{strings.own}</small>
                            <bdi dir="ltr" lang="en">
                                {strings.example}
                            </bdi>
                        </span>
                    </div>
                    <ol>
                        <li>{strings.ask}</li>
                        <li>{fillBdi(strings.record, "record", "DNS")}</li>
                        <li>{fillBdi(strings.secure, "secure", "TLS")}</li>
                    </ol>
                    <p>{strings.note}</p>
                    <button
                        type="button"
                        onClick={() => dialog.current?.close()}
                        className={`${plainButtonClasses({ variant: "primary", size: "xl" })} w-full`}
                    >
                        {strings.close}
                    </button>
                </div>
            </dialog>
        </>
    );
}
