#!/usr/bin/env node
/**
 * Verifies the DKIM-Signature of a raw message against a published key record, offline (RFC 6376,
 * rsa-sha256, relaxed or simple canonicalization). Used by the rehearsal smoke test: the catcher
 * keeps the message as received, the record comes from `raayti-mail dkim-record`.
 *
 *   node dkim-verify.mjs <message.eml> <record.txt>     → prints d= s= h= and "dkim=pass", exit 0
 */
import { createHash, createPublicKey, createVerify } from "node:crypto";
import { readFileSync } from "node:fs";

const [messageFile, recordFile] = process.argv.slice(2);
if (!messageFile || !recordFile) {
    console.error("usage: dkim-verify.mjs <message.eml> <record.txt>");
    process.exit(2);
}
const raw = readFileSync(messageFile, "latin1").replace(/\r?\n/g, "\r\n");
const record = readFileSync(recordFile, "utf8").trim();

const split = raw.indexOf("\r\n\r\n");
const headerBlock = raw.slice(0, split);
const body = raw.slice(split + 4);
const headers = headerBlock.split(/\r\n(?![ \t])/).map((line) => {
    const colon = line.indexOf(":");
    return { name: line.slice(0, colon), value: line.slice(colon + 1), line };
});

const sigHeader = headers.find((h) => h.name.toLowerCase() === "dkim-signature");
if (!sigHeader) fail("no DKIM-Signature header");
const tags = Object.fromEntries(
    sigHeader.value
        .replace(/\s+/g, "")
        .split(";")
        .filter(Boolean)
        .map((pair) => [pair.slice(0, pair.indexOf("=")), pair.slice(pair.indexOf("=") + 1)]),
);
if (tags.a !== "rsa-sha256") fail(`unsupported algorithm ${tags.a}`);
const [headerCanon, bodyCanon = "simple"] = (tags.c ?? "simple/simple").split("/");

const relaxedHeader = (h) =>
    `${h.name.toLowerCase().trim()}:${h.value
        .replace(/\r\n/g, "")
        .replace(/[ \t]+/g, " ")
        .trim()}`;
const canonHeader = (h) => (headerCanon === "relaxed" ? relaxedHeader(h) : h.line);

function canonBody(text) {
    let out = text;
    if (bodyCanon === "relaxed") {
        out = out
            .split("\r\n")
            .map((line) => line.replace(/[ \t]+/g, " ").replace(/ $/, ""))
            .join("\r\n");
    }
    out = out.replace(/(\r\n)*$/, "");
    return out === "" && bodyCanon === "relaxed" ? "" : `${out}\r\n`;
}

const bodyHash = createHash("sha256").update(canonBody(body), "latin1").digest("base64");
if (bodyHash !== tags.bh) fail(`body hash mismatch (computed ${bodyHash}, signed ${tags.bh})`);

/** Signed headers are taken bottom-up; a name listed more often than it occurs (over-signing) adds nothing. */
const used = new Map();
let data = "";
for (const name of tags.h.split(":")) {
    const key = name.toLowerCase();
    const matches = headers.filter((h) => h.name.toLowerCase() === key);
    const n = used.get(key) ?? 0;
    used.set(key, n + 1);
    const pick = matches[matches.length - 1 - n];
    if (pick) data += `${canonHeader(pick)}\r\n`;
}
/** The signature header itself is signed last, with its b= value empty and without a trailing CRLF. */
const unsignedValue = sigHeader.value.replace(/(^|;)(\s*b=)[^;]*/, "$1$2");
const unsigned = { name: sigHeader.name, value: unsignedValue, line: `${sigHeader.name}:${unsignedValue}` };
data += canonHeader(unsigned);

const p = /p=([A-Za-z0-9+/=\s]+)/.exec(record)?.[1]?.replace(/\s+/g, "");
if (!p) fail("no p= in the key record");
const key = createPublicKey({ key: Buffer.from(p, "base64"), format: "der", type: "spki" });
const ok = createVerify("RSA-SHA256").update(data, "latin1").verify(key, Buffer.from(tags.b, "base64"));
console.log(`d=${tags.d} s=${tags.s} h=${tags.h} c=${headerCanon}/${bodyCanon}`);
if (!ok) fail("signature does not verify with the published key");
console.log("dkim=pass");

function fail(message) {
    console.error(`dkim=fail: ${message}`);
    process.exit(1);
}
