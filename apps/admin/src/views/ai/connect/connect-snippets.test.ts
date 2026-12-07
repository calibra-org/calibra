import { describe, expect, it } from "vitest";

import {
    cursorInstallLink,
    mcpServerUrl,
    oauthSnippets,
    TOKEN_CLIENTS,
    TOKEN_ENV,
    tokenSnippets,
    vscodeInstallLink,
} from "./connect-snippets";

const URL_ = "https://mcp.staging.raayti.com/mcp";

describe("mcpServerUrl", () => {
    it("maps the dashboard host to its mcp twin, keeping the port", () => {
        expect(mcpServerUrl("dashboard.staging.raayti.com", "https")).toBe(URL_);
        expect(mcpServerUrl("Dashboard.raayti.com", null)).toBe("https://mcp.raayti.com/mcp");
        expect(mcpServerUrl("dashboard.local.raayti.localhost:13200", "https")).toBe(
            "https://mcp.local.raayti.localhost:13200/mcp",
        );
        expect(mcpServerUrl("dashboard.example.test:8080", "http, https")).toBe("http://mcp.example.test:8080/mcp");
    });

    it("refuses a host it cannot map instead of guessing", () => {
        for (const host of ["localhost:3001", "admin.raayti.com", "dashboard.", "dashboard.evil.com/x", "", null]) {
            expect(mcpServerUrl(host, "https"), String(host)).toBeNull();
        }
    });
});

describe("snippets", () => {
    it("put the shop's address in every sign-in snippet", () => {
        for (const [client, snippets] of Object.entries(oauthSnippets(URL_))) {
            expect(
                snippets!.some((s) => s.code.includes(URL_)),
                client,
            ).toBe(true);
        }
        const cursor = JSON.parse(oauthSnippets(URL_).cursor![0]!.code);
        expect(cursor).toEqual({ mcpServers: { raayti: { url: URL_ } } });
    });

    it("never inline a token: every token snippet reads the environment or a secret prompt", () => {
        const all = tokenSnippets(URL_);
        for (const client of TOKEN_CLIENTS) {
            const code = all[client].map((s) => s.code).join("\n");
            expect(code, client).toContain(URL_);
            expect(code, client).not.toMatch(/mat_[A-Za-z0-9]/);
            expect(code.includes(TOKEN_ENV) || code.includes("${input:"), client).toBe(true);
        }
        for (const snippet of Object.values(all).flat()) {
            if (snippet.language === "json") expect(() => JSON.parse(snippet.code)).not.toThrow();
        }
    });

    it("builds install links that decode back to the server config", () => {
        const cursor = new URL(cursorInstallLink(URL_));
        expect(cursor.protocol).toBe("cursor:");
        expect(cursor.searchParams.get("name")).toBe("raayti");
        expect(JSON.parse(Buffer.from(cursor.searchParams.get("config")!, "base64").toString("utf8"))).toEqual({ url: URL_ });
        const vscode = vscodeInstallLink(URL_);
        expect(JSON.parse(decodeURIComponent(vscode.slice("vscode:mcp/install?".length)))).toEqual({
            name: "raayti",
            type: "http",
            url: URL_,
        });
    });
});
