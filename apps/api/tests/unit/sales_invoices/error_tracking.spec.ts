import { test } from "@japa/runner";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const TOKEN = "Ab3_-Zk9QwErTyUiOpAsDf";
const APP_ROOT = fileURLToPath(new URL("../../../", import.meta.url));

type Envelope = [unknown, Array<[{ type: string }, unknown]>];

test.group("Error tracking payloads", () => {
    test("no event and no span carries a link token", async ({ assert }) => {
        const { stdout } = await promisify(execFile)(
            process.execPath,
            [
                "--import",
                "@poppinss/ts-exec",
                "tests/fixtures/error_tracking_probe.ts",
                `/api/v1/storefront/sales-invoices/${TOKEN}/pay`,
            ],
            { cwd: APP_ROOT },
        );
        const envelopes = JSON.parse(stdout) as Envelope[];
        const types = envelopes.flatMap(([, items]) => items.map(([header]) => header.type));
        assert.includeMembers(types, ["event", "span"]);
        assert.include(stdout, "/storefront/sales-invoices/:token/pay");
        assert.notInclude(stdout, TOKEN);
    }).timeout(30_000);
});
