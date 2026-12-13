import { test } from "node:test";
import assert from "node:assert/strict";
import { expiry } from "../src/expiry.ts";
import { inlineAssets } from "../src/snapshot.ts";
test("five time ranges, including leap day and calendar month clamping", () => {
  const now = Date.UTC(2024, 0, 31, 5);
  for (const h of [1, 24, 168])
    assert.equal(expiry(String(h), now), now + h * 3600000);
  assert.equal(expiry("month", now), Date.UTC(2024, 1, 29, 5));
  assert.equal(expiry("month", Date.UTC(2026, 0, 31)), Date.UTC(2026, 1, 28));
  assert.equal(expiry("month", Date.UTC(2026, 11, 7)), Date.UTC(2027, 0, 7));
  assert.equal(expiry("forever", now), null);
  assert.throws(() => expiry("bogus"));
});
test("asset rewriting respects code, reference links, spaces, queries, and deduplication", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async (path) => {
    assert.equal(path, "/assets/a%20b.png");
    return new Response("a", { headers: { "Content-Type": "image/png" } });
  });
  const input =
    '![a](<assets/a b.png> "demo")\n\n![b][ref]\n\n[ref]: /assets/a%20b.png?v=3\n\n`![inline](assets/x.png)`\n\n~~~\n![ignore](assets/y.png)\n~~~\n\n![remote](https://example.org/x)';
  const result = await inlineAssets(input, "large");
  assert.equal(
    result,
    input
      .replace("assets/a b.png", "data:image/png;base64,YQ==")
      .replace("/assets/a%20b.png?v=3", "data:image/png;base64,YQ=="),
  );
  assert.equal(fetch.mock.callCount(), 1);
});
test("invalid asset paths, missing files and excessive size abort publication", async (t) => {
  const fetch = t.mock.method(
    globalThis,
    "fetch",
    async () => new Response("", { status: 404 }),
  );
  await assert.rejects(
    inlineAssets("![x](assets/%2e%2e/private.png)", "large"),
    /Invalid/,
  );
  assert.equal(fetch.mock.callCount(), 0);
  await assert.rejects(
    inlineAssets("![x](assets/missing.png)", "large"),
    /404/,
  );
  await assert.rejects(
    inlineAssets("a".repeat(16 * 1024 * 1024 + 1), "large"),
    /large/,
  );
});
