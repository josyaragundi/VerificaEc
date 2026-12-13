import assert from "node:assert/strict";
import { test } from "node:test";
import app from "../apps/worker/src/index.ts";

test("GET /health responde 200 con el estado del Worker", async () => {
  const response = await app.request("/health");

  assert.equal(response.status, 200);
  assert.match(
    response.headers.get("content-type") ?? "",
    /^application\/json/,
  );
  assert.deepEqual(await response.json(), { status: "ok" });
});
