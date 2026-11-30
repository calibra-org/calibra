import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { monogramLetter, ProviderLogo, providerLogos, providerName, resolveProviderLogo } from "./provider-logo";

describe("resolveProviderLogo", () => {
    it.each(["zarinpal", "zibal", "idpay", "nextpay", "payir", "kavenegar", "smsir", "ghasedak"])(
        "bundles a local logo for %s",
        (code) => {
            const resolved = resolveProviderLogo(code);
            expect(resolved.type).toBe("image");
            if (resolved.type === "image") expect(resolved.src).not.toMatch(/^https?:/);
        },
    );

    it.each(["cod", "bank_transfer", "mock", "platform"])("gives Calibra's own option %s an icon", (code) => {
        expect(resolveProviderLogo(code).type).toBe("icon");
    });

    it("matches codes case-insensitively", () => {
        expect(resolveProviderLogo("ZarinPal").type).toBe("image");
    });

    it("falls back to a monogram of the visible name for an unknown code", () => {
        expect(resolveProviderLogo("barbari_novin", "باربری نوین")).toEqual({ type: "monogram", letter: "ب" });
    });

    it("falls back to the code's initial when no name is given", () => {
        expect(resolveProviderLogo("courierx")).toEqual({ type: "monogram", letter: "C" });
    });

    it.each([null, undefined, ""])("shows a placeholder for an empty code (%s)", (code) => {
        expect(resolveProviderLogo(code)).toEqual({ type: "monogram", letter: "?" });
    });
});

describe("monogramLetter", () => {
    it("trims and upper-cases the first character", () => {
        expect(monogramLetter("  sms.ir")).toBe("S");
    });
});

describe("providerName", () => {
    it("returns the brand name per locale", () => {
        expect(providerName("kavenegar", "fa")).toBe("کاوه‌نگار");
        expect(providerName("kavenegar", "en")).toBe("Kavenegar");
    });

    it("returns null for an unknown code", () => {
        expect(providerName("unknown", "en")).toBeNull();
    });
});

describe("<ProviderLogo>", () => {
    it("renders the logo as a decorative image by default", () => {
        const html = renderToStaticMarkup(<ProviderLogo code="zarinpal" />);
        expect(html).toContain("<img");
        expect(html).toContain('aria-hidden="true"');
        expect(html).not.toContain("data-fallback");
    });

    it("exposes an accessible name when one is passed", () => {
        const html = renderToStaticMarkup(<ProviderLogo code="zibal" alt="Zibal" />);
        expect(html).toContain('role="img"');
        expect(html).toContain('aria-label="Zibal"');
    });

    it("renders a monogram tile for an unknown code", () => {
        const html = renderToStaticMarkup(<ProviderLogo code="acme-pay" name="Acme Pay" />);
        expect(html).toContain("data-fallback");
        expect(html).not.toContain("<img");
        expect(html).toMatch(/>A<\/span>$/);
    });

    it("keeps every registry entry renderable", () => {
        for (const code of Object.keys(providerLogos)) {
            expect(renderToStaticMarkup(<ProviderLogo code={code} />)).toContain('data-slot="provider-logo"');
        }
    });
});
