import { describe, expect, it } from "vitest";

import { QUEUE_WORKER_QUEUES, queueWorkerArgs } from "../src/core/servers";

describe("queueWorkerArgs", () => {
    it("consumes the default queue alongside imports, exports and messages", () => {
        expect(QUEUE_WORKER_QUEUES).toEqual(["default", "imports", "exports", "messages"]);
        expect(queueWorkerArgs()).toEqual([
            "--filter",
            "@calibra/api",
            "exec",
            "node",
            "ace",
            "queue:work",
            "--queue=default,imports,exports,messages",
        ]);
    });
});
