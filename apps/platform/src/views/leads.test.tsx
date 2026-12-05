import { NextIntlClientProvider } from "next-intl";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { QueryProvider } from "#/components/QueryProvider";
import { toast } from "#/components/ui/toast";
import type { Lead } from "#/lib/types";

import en from "../../messages/en.json";

import { LeadsView } from "./leads";

/** React only flushes `act` batches synchronously when this flag is set. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function lead(overrides: Partial<Lead>): Lead {
    return {
        id: 1,
        phone: "09121234567",
        phone_masked: "0912****567",
        shop_name: null,
        source_ref: null,
        status: "new",
        note: null,
        submit_count: 1,
        created_at: new Date(Date.now() - 5 * 60_000).toISOString(),
        last_submitted_at: new Date().toISOString(),
        contacted_at: null,
        contacted_by: null,
        ...overrides,
    };
}

const ROWS: Lead[] = [
    lead({ id: 1, shop_name: "Daneh o Dam", source_ref: "hero", submit_count: 3 }),
    lead({ id: 2, phone: "09351112233", phone_masked: "0935****233", shop_name: "@danehodam", source_ref: "final" }),
];

type Call = { method: string; url: string; body: unknown };
let calls: Call[];
let container: HTMLDivElement;
let root: Root;
let writeText: ReturnType<typeof vi.fn>;
/** Overrides the PATCH answer for one test; `null` echoes the patched row with 200. */
let patchResponse: (() => Response) | null;
/** The server's rows: a PATCH merges into them and a `status` filter reads them. */
let stored: Lead[];

beforeEach(() => {
    calls = [];
    patchResponse = null;
    stored = ROWS.map((r) => ({ ...r }));
    window.matchMedia = ((query: string) => ({
        matches: false,
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
    })) as unknown as typeof window.matchMedia;
    writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    vi.stubGlobal(
        "fetch",
        vi.fn(async (input: string, init?: RequestInit) => {
            const method = init?.method ?? "GET";
            const body = init?.body ? JSON.parse(String(init.body)) : undefined;
            calls.push({ method, url: input, body });
            if (method === "PATCH" && patchResponse) return patchResponse();
            if (method === "PATCH") {
                const id = Number(input.split("/").at(-1));
                const index = stored.findIndex((r) => r.id === id);
                stored[index] = { ...stored[index]!, ...body };
                return new Response(JSON.stringify({ data: stored[index], changed: true }), { status: 200 });
            }
            const status = new URL(input, "http://x").searchParams.get("status");
            const data = status ? stored.filter((r) => r.status === status) : stored;
            const meta = {
                page: 1,
                limit: 25,
                total: data.length,
                lastPage: 1,
                status_counts: { all: 2, new: 2, contacted: 0, converted: 0, spam: 0 },
                new_last_24h: 2,
            };
            return new Response(JSON.stringify({ data, meta }), { status: 200 });
        }),
    );
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

async function flush(ms = 0) {
    await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, ms));
    });
}

async function render(search = "") {
    act(() =>
        root.render(
            <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Tehran">
                <QueryProvider>
                    <NuqsTestingAdapter searchParams={search}>
                        <LeadsView />
                    </NuqsTestingAdapter>
                </QueryProvider>
            </NextIntlClientProvider>,
        ),
    );
    await flush(10);
}

function trigger(id: number) {
    return row(id).querySelector<HTMLElement>("[data-slot=select-trigger]")!;
}

function noteInput(id: number) {
    return row(id).querySelector<HTMLInputElement>('input[aria-label^="Note for lead"]')!;
}

/** Types into a controlled input the way React listens for it (the native setter, then `input`). */
async function type(input: HTMLInputElement, value: string) {
    await act(async () => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
        input.focus();
        setter.call(input, value);
        input.dispatchEvent(new Event("input", { bubbles: true }));
    });
}

async function key(input: HTMLElement, name: string) {
    await act(async () => {
        input.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true }));
    });
    await flush(10);
}

function row(id: number) {
    return container.querySelector<HTMLTableRowElement>(`[data-lead="${id}"]`)!;
}

/** Opens the row's status select from the keyboard (Base UI ignores synthetic pointer events in jsdom) and picks `label`. */
async function pickStatus(id: number, label: string) {
    const trigger = row(id).querySelector<HTMLElement>("[data-slot=select-trigger]")!;
    await act(async () => {
        trigger.focus();
        trigger.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    });
    await flush(10);
    const option = Array.from(document.querySelectorAll<HTMLElement>("[role=option]")).find(
        (el) => el.textContent?.trim() === label,
    );
    expect(option, `option ${label}`).toBeDefined();
    await act(async () => {
        option!.click();
    });
    await flush(10);
}

describe("LeadsView", () => {
    it("lists masked numbers only, with the repeat count, source and the 24-hour count", async () => {
        await render();
        expect(calls[0]).toMatchObject({ method: "GET", url: "/api/platform/leads?page=1&limit=25" });
        expect(row(1).textContent).toContain("0912****567");
        expect(container.textContent).not.toContain("09121234567");
        expect(row(1).textContent).toContain("Submitted 3 times");
        expect(row(1).textContent).toContain("Hero");
        expect(container.textContent).toContain("2 new in the last 24 hours");
    });

    it("links an @handle to the Instagram profile and keeps a shop name as text", async () => {
        await render();
        expect(row(2).querySelector('[data-cell="shop"] a')?.getAttribute("href")).toBe("https://instagram.com/danehodam");
        expect(row(1).querySelector('[data-cell="shop"] a')).toBeNull();
    });

    it("copies the full number, not the masked one", async () => {
        await render();
        const copy = row(2).querySelector<HTMLButtonElement>('button[aria-label^="Copy full number"]')!;
        await act(async () => copy.click());
        expect(writeText).toHaveBeenCalledWith("09351112233");
    });

    it("sends one PATCH after the status settles", async () => {
        await render();
        await pickStatus(1, "Contacted");
        expect(calls.filter((c) => c.method === "PATCH")).toHaveLength(0);
        await flush(1300);
        const patches = calls.filter((c) => c.method === "PATCH");
        expect(patches).toEqual([{ method: "PATCH", url: "/api/platform/leads/1", body: { status: "contacted" } }]);
    });

    it("still saves a picked status when the row unmounts before it settles", async () => {
        await render();
        await pickStatus(1, "Contacted");
        const newTab = Array.from(container.querySelectorAll<HTMLButtonElement>("[role=tab]")).find((el) =>
            el.textContent?.startsWith("New"),
        )!;
        await act(async () => newTab.click());
        await flush(50);
        expect(calls.filter((c) => c.method === "PATCH")).toEqual([
            { method: "PATCH", url: "/api/platform/leads/1", body: { status: "contacted" } },
        ]);
        await flush(1300);
        expect(calls.filter((c) => c.method === "PATCH")).toHaveLength(1);
    });

    it("moves focus to the next row when a status change drops the focused row from the tab", async () => {
        await render("?tab=new");
        await pickStatus(1, "Contacted");
        trigger(1).focus();
        await flush(1300);
        await flush(50);
        expect(container.querySelector('[data-lead="1"]')).toBeNull();
        expect(document.activeElement).toBe(trigger(2));
    });

    it("puts the status back and toasts the server's message when the save fails", async () => {
        const added = vi.spyOn(toast, "add");
        patchResponse = () =>
            new Response(
                JSON.stringify({ errors: [{ code: "E_LEAD_DUPLICATE", message: "This number already has an open lead" }] }),
                { status: 409 },
            );
        await render();
        await pickStatus(1, "Spam");
        expect(trigger(1).textContent).toContain("Spam");
        await flush(1300);
        await flush(10);
        expect(calls.filter((c) => c.method === "PATCH")).toHaveLength(1);
        expect(trigger(1).textContent).toContain("New");
        expect(added).toHaveBeenCalledWith(
            expect.objectContaining({ title: "This number already has an open lead", data: { tone: "error" } }),
        );
    });

    it("dials the full number from the masked one", async () => {
        await render();
        const call = row(2).querySelector<HTMLAnchorElement>('a[href^="tel:"]')!;
        expect(call.getAttribute("href")).toBe("tel:09351112233");
        expect(call.textContent).toBe("0935****233");
    });

    it("saves a note on Enter and keeps focus in the field", async () => {
        await render();
        const input = noteInput(1);
        await type(input, "call back");
        await key(input, "Enter");
        expect(calls.filter((c) => c.method === "PATCH")).toEqual([
            { method: "PATCH", url: "/api/platform/leads/1", body: { note: "call back" } },
        ]);
        expect(document.activeElement).toBe(noteInput(1));
    });

    it("restores the saved note on Escape without saving", async () => {
        await render();
        const input = noteInput(1);
        await type(input, "draft");
        await key(input, "Escape");
        expect(noteInput(1).value).toBe("");
        await act(async () => noteInput(1).blur());
        expect(calls.filter((c) => c.method === "PATCH")).toHaveLength(0);
    });

    it("writes nothing when the status is flipped back inside the settle window", async () => {
        await render();
        await pickStatus(1, "Spam");
        await pickStatus(1, "New");
        await flush(1300);
        expect(calls.filter((c) => c.method === "PATCH")).toHaveLength(0);
    });

    it("saves a changed note on blur and skips an unchanged one", async () => {
        await render();
        const input = row(1).querySelector<HTMLInputElement>('input[aria-label^="Note for lead"]')!;
        await act(async () => {
            input.focus();
            input.blur();
        });
        expect(calls.filter((c) => c.method === "PATCH")).toHaveLength(0);
        await act(async () => {
            const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
            input.focus();
            setter.call(input, "  call after 5pm ");
            input.dispatchEvent(new Event("input", { bubbles: true }));
        });
        await act(async () => input.blur());
        await flush(10);
        expect(calls.filter((c) => c.method === "PATCH")).toEqual([
            { method: "PATCH", url: "/api/platform/leads/1", body: { note: "call after 5pm" } },
        ]);
    });
});
