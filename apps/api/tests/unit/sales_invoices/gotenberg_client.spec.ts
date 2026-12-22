import { test } from "@japa/runner";

import {
    GotenbergClient,
    MAX_CONCURRENT_RENDERS,
    MAX_WAITING_RENDERS,
    PDF_BREAKER_OPEN_MS,
    PDF_BREAKER_THRESHOLD,
    type PdfDocument,
    PdfRenderError,
} from "#services/pdf/gotenberg_client";

/** The PDF service client (`docs/invoices.md` §8.6): what it sends, how it bounds the load, when it gives up. */

const DOCUMENT: PdfDocument = {
    index: "<p>صفحه</p>",
    files: [{ name: "qr.svg", content: "<svg/>", mime: "image/svg+xml" }],
};
const TRACE = { traceId: "req-1" };
const pdf = () => new Response("%PDF-1.7 body");

async function failure(promise: Promise<unknown>): Promise<string> {
    try {
        await promise;
    } catch (error) {
        if (error instanceof PdfRenderError) return error.result;
        throw error;
    }
    return "ok";
}

test.group("Gotenberg client", () => {
    test("posts the page and its files, and answers the PDF", async ({ assert }) => {
        let seen: { url: string; init: RequestInit } | undefined;
        const client = new GotenbergClient({
            url: "http://gotenberg:3000/",
            fetch: async (url, init) => {
                seen = { url: String(url), init: init! };
                return pdf();
            },
        });
        const body = await client.render(DOCUMENT, TRACE);
        assert.equal(body.toString("utf8"), "%PDF-1.7 body");
        assert.equal(seen!.url, "http://gotenberg:3000/forms/chromium/convert/html");
        assert.equal(new Headers(seen!.init.headers).get("gotenberg-trace"), "req-1");
        const form = seen!.init.body as FormData;
        const files = form.getAll("files") as File[];
        assert.deepEqual(
            files.map((file) => file.name),
            ["index.html", "qr.svg"],
        );
        assert.equal(await files[0]!.text(), "<p>صفحه</p>");
        assert.equal(form.get("preferCssPageSize"), "true");
        assert.equal(form.get("failOnResourceLoadingFailed"), "true");
    });

    test("without a URL it is unavailable and never calls out", async ({ assert }) => {
        const client = new GotenbergClient({ url: undefined, fetch: () => assert.fail("called") as never });
        assert.isFalse(client.available());
        assert.equal(await failure(client.render(DOCUMENT, TRACE)), "unconfigured");
    });

    test("repeated failures open the breaker; after the pause one success closes it", async ({ assert }) => {
        let now = 1_000;
        let up = false;
        let calls = 0;
        const client = new GotenbergClient({
            url: "http://gotenberg:3000",
            now: () => now,
            fetch: async () => {
                calls += 1;
                return up ? pdf() : new Response("down", { status: 503 });
            },
        });
        for (let i = 0; i < PDF_BREAKER_THRESHOLD; i += 1) {
            assert.isTrue(client.available());
            assert.equal(await failure(client.render(DOCUMENT, TRACE)), "error");
        }
        assert.isFalse(client.available());
        assert.equal(await failure(client.render(DOCUMENT, TRACE)), "breaker_open");
        assert.equal(calls, PDF_BREAKER_THRESHOLD);

        now += PDF_BREAKER_OPEN_MS;
        assert.equal(await failure(client.render(DOCUMENT, TRACE)), "error");
        assert.isFalse(client.available());

        now += PDF_BREAKER_OPEN_MS;
        up = true;
        assert.equal(await failure(client.render(DOCUMENT, TRACE)), "ok");
        up = false;
        assert.equal(await failure(client.render(DOCUMENT, TRACE)), "error");
        assert.isTrue(client.available());
    });

    test("a refused document or a full queue is not an outage; an answer that is no PDF is", async ({ assert }) => {
        const answers = [new Response("bad", { status: 409 }), new Response("", { status: 429 }), new Response("<html>")];
        const client = new GotenbergClient({ url: "http://gotenberg:3000", fetch: async () => answers.shift()! });
        assert.equal(await failure(client.render(DOCUMENT, TRACE)), "rejected");
        assert.equal(await failure(client.render(DOCUMENT, TRACE)), "busy");
        assert.equal(await failure(client.render(DOCUMENT, TRACE)), "error");
    });

    test("renders at most so many at once, queues a few and refuses the rest", async ({ assert }) => {
        const pending: Array<(response: Response) => void> = [];
        const client = new GotenbergClient({
            url: "http://gotenberg:3000",
            fetch: () => new Promise((resolve) => pending.push(resolve)),
        });
        const accepted = Array.from({ length: MAX_CONCURRENT_RENDERS + MAX_WAITING_RENDERS }, () =>
            failure(client.render(DOCUMENT, TRACE)),
        );
        assert.equal(await failure(client.render(DOCUMENT, TRACE)), "busy");
        assert.lengthOf(pending, MAX_CONCURRENT_RENDERS);
        let done = 0;
        while (done < accepted.length) {
            assert.isAtMost(pending.length - done, MAX_CONCURRENT_RENDERS);
            pending[done]!(pdf());
            done += 1;
            await new Promise((resolve) => setImmediate(resolve));
        }
        assert.deepEqual(await Promise.all(accepted), Array(accepted.length).fill("ok"));
    });

    test("a render that takes too long is a timeout; a caller that never got a slot in time is told busy", async ({ assert }) => {
        const slow = new GotenbergClient({
            url: "http://gotenberg:3000",
            timeoutMs: 20,
            fetch: (_url, init) =>
                new Promise((_, reject) => init!.signal!.addEventListener("abort", () => reject(init!.signal!.reason))),
        });
        assert.equal(await failure(slow.render(DOCUMENT, TRACE)), "timeout");

        const pending: Array<(response: Response) => void> = [];
        const full = new GotenbergClient({
            url: "http://gotenberg:3000",
            timeoutMs: 20,
            fetch: () => new Promise((resolve) => pending.push(resolve)),
        });
        const running = Array.from({ length: MAX_CONCURRENT_RENDERS }, () => failure(full.render(DOCUMENT, TRACE)));
        assert.equal(await failure(full.render(DOCUMENT, TRACE)), "busy");
        assert.isTrue(full.available());
        for (const answer of pending) answer(pdf());
        assert.deepEqual(await Promise.all(running), ["ok", "ok"]);
    });

    test("the same document is printed once while it is fresh, a changed one again", async ({ assert }) => {
        let now = 0;
        let calls = 0;
        const client = new GotenbergClient({
            url: "http://gotenberg:3000",
            reuseMs: 1_000,
            now: () => now,
            fetch: async () => {
                calls += 1;
                return pdf();
            },
        });
        await Promise.all([client.render(DOCUMENT, TRACE), client.render(DOCUMENT, TRACE)]);
        await client.render(DOCUMENT, TRACE);
        assert.equal(calls, 1);
        await client.render({ ...DOCUMENT, files: [{ ...DOCUMENT.files[0]!, content: "<svg id='2'/>" }] }, TRACE);
        assert.equal(calls, 2);
        now = 1_000;
        await client.render(DOCUMENT, TRACE);
        assert.equal(calls, 3);
    });

    test("a failed render is never reused", async ({ assert }) => {
        let up = false;
        const client = new GotenbergClient({
            url: "http://gotenberg:3000",
            reuseMs: 1_000,
            fetch: async () => (up ? pdf() : new Response("down", { status: 503 })),
        });
        assert.equal(await failure(client.render(DOCUMENT, TRACE)), "error");
        up = true;
        assert.equal(await failure(client.render(DOCUMENT, TRACE)), "ok");
    });

    test("warming prints only when idle, and its failures never open the breaker", async ({ assert }) => {
        let now = 0;
        let up = true;
        const client = new GotenbergClient({
            url: "http://gotenberg:3000",
            now: () => now,
            fetch: async () => (up ? pdf() : new Response("down", { status: 503 })),
        });
        assert.isTrue(await client.warm(DOCUMENT, 60_000));
        assert.isFalse(await client.warm(DOCUMENT, 60_000), "printed a moment ago");
        up = false;
        for (let i = 0; i <= PDF_BREAKER_THRESHOLD; i += 1) {
            now += 60_000;
            assert.isFalse(await client.warm(DOCUMENT, 60_000));
        }
        assert.isTrue(client.available());
    });
});
