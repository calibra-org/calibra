import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { takePdf, warmPdf } from "./warm-pdf";

const fetchPdf = vi.hoisted(() => vi.fn<(url: string) => Promise<string>>());
vi.mock("./fetch-pdf", () => ({ fetchPdf }));
vi.mock("#/components/pdf-viewer", () => ({ preloadPdfViewer: () => undefined }));

describe("a PDF made ahead of its sheet", () => {
    const revoke = vi.fn();
    beforeEach(() => {
        vi.useFakeTimers();
        fetchPdf.mockReset().mockResolvedValue("blob:1");
        revoke.mockReset();
        URL.revokeObjectURL = revoke;
    });
    afterEach(() => vi.useRealTimers());

    it("is made once and handed to the sheet", async () => {
        warmPdf("/a", "1");
        warmPdf("/a", "1");
        await expect(takePdf("/a", "1")).resolves.toBe("blob:1");
        expect(fetchPdf).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(120_000);
        expect(revoke).not.toHaveBeenCalled();
    });

    it("is made again for an edited record", async () => {
        warmPdf("/b", "1");
        await takePdf("/b", "2");
        expect(fetchPdf).toHaveBeenCalledTimes(2);
    });

    it("is let go when nobody opens it", async () => {
        warmPdf("/c", "1");
        await vi.advanceTimersByTimeAsync(60_000);
        expect(revoke).toHaveBeenCalledWith("blob:1");
    });

    it("asks again after a failure", async () => {
        fetchPdf.mockRejectedValueOnce(new Error("busy"));
        warmPdf("/d", "1");
        await vi.advanceTimersByTimeAsync(0);
        await expect(takePdf("/d", "1")).resolves.toBe("blob:1");
    });
});
