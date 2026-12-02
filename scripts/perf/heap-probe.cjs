/**
 * Preloaded into `next dev` by `dev-loop.mjs` (`NODE_OPTIONS=--require …`, which `next dev` passes on
 * to its server process). Every 2 s the dev server appends one line to `PERF_HEAP_LOG`: V8 heap used /
 * total / limit and the process's RSS, external and array-buffer bytes, in MB. RSS minus the V8 heap is
 * native memory (Turbopack, mostly), which a heap cap does not bound. The launcher and other Node
 * children (PostCSS workers, the static-paths workers) are skipped: only the process `next dev` forks
 * as its server (`server/lib/start-server.js`) reports.
 */
const { appendFileSync } = require("node:fs");
const v8 = require("node:v8");

const file = process.env.PERF_HEAP_LOG;
/** The forked server runs `server/lib/start-server.js`; its jest workers inherit the same env, so match the entry. */
const isDevServer = process.env.__NEXT_DEV_SERVER === "1" && /start-server(\.js)?$/.test(process.argv[1] ?? "");
if (file && isDevServer) {
    const mb = (n) => Math.round(n / 1048576);
    const timer = setInterval(() => {
        const heap = v8.getHeapStatistics();
        const mem = process.memoryUsage();
        try {
            appendFileSync(
                file,
                `${JSON.stringify({
                    t: Date.now(),
                    pid: process.pid,
                    heapUsedMb: mb(heap.used_heap_size),
                    heapTotalMb: mb(heap.total_heap_size),
                    heapLimitMb: mb(heap.heap_size_limit),
                    rssMb: mb(mem.rss),
                    externalMb: mb(mem.external),
                    arrayBuffersMb: mb(mem.arrayBuffers),
                })}\n`,
            );
        } catch {
            /** The harness removed the log directory; stop quietly. */
            clearInterval(timer);
        }
    }, 2000);
    timer.unref();
}
