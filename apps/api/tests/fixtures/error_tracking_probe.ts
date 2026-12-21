import * as Sentry from "@sentry/node";
import { createServer, get } from "node:http";
import type { AddressInfo } from "node:net";

import { errorTrackingOptions } from "#lib/error_tracking";

/**
 * Run as its own process by `tests/unit/sales_invoices/error_tracking.spec.ts`, because the SDK patches
 * `http` for the whole process: serves one failing request to the path in `argv[2]` under the server's
 * real options, every trace sampled, and prints each envelope the SDK would have sent.
 */
const path = process.argv[2]!;
const envelopes: unknown[] = [];

Sentry.init({
    ...errorTrackingOptions("http://key@127.0.0.1:9/1"),
    tracesSampleRate: 1,
    transport: () => ({
        send: async (envelope) => {
            envelopes.push(envelope);
            return {};
        },
        flush: async () => true,
    }),
});

const server = createServer((_request, response) => {
    Sentry.captureException(new Error(`failed at ${path}`));
    response.end("ok");
});
await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
await new Promise<void>((resolve, reject) => {
    get(`${origin}${path}?try=1`, { headers: { referer: `${origin}${path}` } }, (response) => {
        response.resume().on("end", resolve);
    }).on("error", reject);
});
server.close();
await Sentry.close(2000);
process.stdout.write(JSON.stringify(envelopes));
