import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { performance } from "node:perf_hooks";
import test from "node:test";
import type { WorkStore } from "next/dist/server/app-render/work-async-storage.external";

// Initialize the same ALS prerequisite as the Next Node server before loading it.
Reflect.set(globalThis, "AsyncLocalStorage", AsyncLocalStorage);
const require = createRequire(import.meta.url);
const { after } = require("next/server") as typeof import("next/server");
const { AfterContext } = require("next/dist/server/after/after-context") as typeof import("next/dist/server/after/after-context");
const { workAsyncStorage } = require("next/dist/server/app-render/work-async-storage.external") as typeof import("next/dist/server/app-render/work-async-storage.external");

test("installed Next after lifecycle runs after HTTP finish and keeps slow synthetic persistence off the response", async (context) => {
  let responseFinishedAt = 0, writeStartedAt = 0, writeFinishedAt = 0;
  const pending: Promise<unknown>[] = [];
  let releaseWrite!: () => void;
  const writeGate = new Promise<void>(resolve => { releaseWrite = resolve; });
  const server = createServer((_request, response) => {
    const afterContext = new AfterContext({
      waitUntil: promise => { pending.push(promise); },
      onClose: callback => { response.once("finish", () => { responseFinishedAt = performance.now(); callback(); }); },
      onTaskError: error => { throw error; },
    });
    const store = { isStaticGeneration: false, page: "/synthetic/route", route: "/synthetic", afterContext } as WorkStore;
    workAsyncStorage.run(store, () => {
      after(async () => { writeStartedAt = performance.now(); await writeGate; writeFinishedAt = performance.now(); });
      response.writeHead(200, { "content-type": "application/json" });
      response.end('{"synthetic":true}');
    });
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  try {
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const start = performance.now();
    const response = await fetch(`http://127.0.0.1:${address.port}/synthetic`);
    assert.deepEqual(await response.json(), { synthetic: true });
    const responseMs = performance.now() - start;
    assert.ok(responseFinishedAt > 0 && writeStartedAt >= responseFinishedAt);
    assert.equal(writeFinishedAt, 0);
    assert.equal(pending.length, 1);
    await new Promise(resolve => setTimeout(resolve, 120));
    releaseWrite();
    await Promise.all(pending);
    assert.ok(writeFinishedAt - writeStartedAt >= 100);
    context.diagnostic(`Local HTTP response ${responseMs.toFixed(1)} ms; synthetic persistence ${(writeFinishedAt - writeStartedAt).toFixed(1)} ms; response completed before persistence.`);
  } finally {
    releaseWrite();
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});

test("unsupported after execution fails synchronously, as covered by the route's failure isolation", () => {
  assert.throws(() => after(() => undefined), /outside a request scope/);
  const afterContext = new AfterContext({ waitUntil: undefined, onClose: () => undefined, onTaskError: undefined });
  assert.throws(() => workAsyncStorage.run({ afterContext } as WorkStore, () => after(() => undefined)), /waitUntil.*not available/);
});
