import { describe, expect, it } from "vitest";

import fa from "../../messages/fa.json";

import { ERROR_COPY, ERROR_HOME_HREF } from "./error-copy";
import { routes } from "./routes";

describe("error page copy", () => {
    it("matches the catalog's error namespace", () => {
        expect(ERROR_COPY).toEqual(fa.error);
    });

    it("links home where the route table does", () => {
        expect(ERROR_HOME_HREF).toBe(routes.home.generate());
    });
});
