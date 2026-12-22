import { useEffect, useRef } from "react";

/** The WebOTP request and answer (Chromium on Android), which TypeScript's DOM types do not have. */
interface OtpRequest extends CredentialRequestOptions {
    otp: { transport: "sms"[] };
}

/**
 * Reads the code out of the text message where the browser can (WebOTP): the SMS ends with
 * `@raayti.com #12345`, the phone asks the visitor once, and the code arrives here. Elsewhere, and
 * when the visitor says no, nothing happens: iOS offers the code over the keyboard by itself
 * (`autocomplete="one-time-code"`). `sentAt` asks again after a resend.
 */
export function useTextedCode(sentAt: number, onCode: (code: string) => void) {
    const latest = useRef(onCode);
    useEffect(() => {
        latest.current = onCode;
    });
    useEffect(() => {
        if (!("OTPCredential" in window)) return;
        const abort = new AbortController();
        const request: OtpRequest = { otp: { transport: ["sms"] }, signal: abort.signal };
        navigator.credentials
            .get(request)
            .then((answer) => {
                const code = (answer as { code?: unknown } | null)?.code;
                if (typeof code === "string") latest.current(code);
            })
            .catch(() => undefined);
        return () => abort.abort();
    }, [sentAt]);
}
