/**
 * The iPhone around the phone preview: metal edge, side buttons, the camera island in a status bar
 * and the home bar. Decoration only; the page sits between the two bars, so the screen's round
 * corners never cut it. Drawn in CSS (`editor.css`, `.cmp-phone*`) at the device's real proportions
 * ({@link PHONE_DEVICE}), every length multiplied by `--phone-scale`, so it shrinks as one object.
 * Two pieces rather than a wrapper: the canvas keeps one tree for both devices, because moving the
 * iframe to another parent would reload the page.
 */
export function PhoneTop({ rtl }: { rtl: boolean }) {
    return (
        <>
            <span aria-hidden="true" className="cmp-phone-button" data-button="action" />
            <span aria-hidden="true" className="cmp-phone-button" data-button="volume-up" />
            <span aria-hidden="true" className="cmp-phone-button" data-button="volume-down" />
            <span aria-hidden="true" className="cmp-phone-button" data-button="power" />
            <div aria-hidden="true" className="cmp-phone-screen">
                <div className="cmp-phone-status" dir={rtl ? "rtl" : "ltr"}>
                    <span className="cmp-phone-time">{rtl ? "۹:۴۱" : "9:41"}</span>
                    <span className="cmp-phone-island" />
                    <span className="cmp-phone-icons" dir="ltr">
                        <svg viewBox="0 0 18 12" className="cmp-phone-signal" fill="currentColor">
                            <rect x="0" y="8" width="3" height="4" rx="1" />
                            <rect x="5" y="5.5" width="3" height="6.5" rx="1" />
                            <rect x="10" y="3" width="3" height="9" rx="1" />
                            <rect x="15" y="0" width="3" height="12" rx="1" />
                        </svg>
                        <svg viewBox="0 0 17 12" className="cmp-phone-wifi" fill="none" stroke="currentColor" strokeWidth="2">
                            <path d="M1 4.2a10.6 10.6 0 0 1 15 0M3.8 7.2a6.6 6.6 0 0 1 9.4 0" strokeLinecap="round" />
                            <circle cx="8.5" cy="10.2" r="1.5" fill="currentColor" stroke="none" />
                        </svg>
                        <svg viewBox="0 0 27 13" className="cmp-phone-battery">
                            <rect
                                x="0.5"
                                y="0.5"
                                width="23"
                                height="12"
                                rx="3.8"
                                fill="none"
                                stroke="currentColor"
                                opacity="0.4"
                            />
                            <rect x="2" y="2" width="20" height="9" rx="2.5" fill="currentColor" />
                            <path d="M25 4.5v4c.8-.3 1.4-1.1 1.4-2s-.6-1.7-1.4-2Z" fill="currentColor" opacity="0.5" />
                        </svg>
                    </span>
                </div>
            </div>
        </>
    );
}

/** The home bar, on the strip under the page. */
export function PhoneBottom() {
    return <span aria-hidden="true" className="cmp-phone-home" />;
}
