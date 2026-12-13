import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm, unlink, symlink } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { pbkdf2Sync } from "node:crypto";
import { reader } from "../server/index.mjs";

const id = "ABCDEFGHIJ_12-34",
  blob = "abcd123456789123456789";
const content =
  '# Example\n\n**Hello**\n\n![png](data:image/png;base64,YQ==)\n\n<iframe src="data:text/html;base64,YQ==" onload="alert(1)" allow="camera"></iframe>\n\n<iframe src="https://example.org/a"></iframe>\n\n<script>danger()</script>\n';
async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), "siyuan-share-test-"));
  const file = join(dir, id + ".json");
  const md = join(dir, blob + ".md");
  const now = Date.now();
  const meta = (override) =>
    writeFile(
      file,
      JSON.stringify({
        version: 1,
        id,
        blob,
        title: "<Hello>",
        updated: now,
        credential: null,
        expires: null,
        ...override,
      }),
    );
  await meta({});
  await writeFile(md, content);
  const server = reader(dir, () => now);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    server.close();
    await rm(dir, { recursive: true, force: true });
  });
  const url = "http://127.0.0.1:" + server.address().port + "/s/" + id;
  const get = (headers = {}, suffix = "") => fetch(url + suffix, { headers });
  return { get, meta, file, md, url, now };
}
test("one URL supports HTML, Markdown, HEAD, explicit formats and inline data", async (t) => {
  const { get, url } = await fixture(t);
  const md = await get();
  assert.match(md.headers.get("content-type"), /^text\/markdown/);
  assert.equal(await md.text(), content);
  const html = await get({ Accept: "text/html,application/xhtml+xml" });
  assert.match(html.headers.get("cache-control"), /no-store/);
  assert.match(
    html.headers.get("content-security-policy"),
    /default-src 'none'/,
  );
  const text = await html.text();
  assert.match(text, /<strong>Hello<\/strong>/);
  assert.match(text, /&lt;Hello&gt;/);
  assert.match(text, /src="data:image\/png;base64,YQ=="/);
  assert.match(text, /<iframe [^>]*sandbox=""/);
  assert.match(text, /href="https:\/\/example.org\/a"/);
  assert.doesNotMatch(text, /danger|onload|<script|allow="camera"/);
  assert.equal(
    await (await get({ accept: "text/html" }, "?format=md")).text(),
    content,
  );
  assert.match(
    (await get({ accept: "text/markdown,text/html" })).headers.get(
      "content-type",
    ),
    /^text\/markdown/,
  );
  assert.equal(await (await fetch(url, { method: "HEAD" })).text(), "");
  assert.equal((await fetch(url, { method: "DELETE" })).status, 405);
});
test("missing, expired, corrupt, revoked and symlinked snapshots fail closed", async (t) => {
  const { get, meta, file, now, md } = await fixture(t);
  for (const invalid of [
    { expires: now },
    { expires: now - 1 },
    { expires: "forever" },
    { credential: {} },
    { version: 2 },
    { blob: "../file" },
  ]) {
    await meta(invalid);
    assert.equal((await get()).status, 404);
  }
  await meta({ expires: now + 1 });
  assert.equal((await get()).status, 200);
  await unlink(file);
  assert.equal((await get()).status, 404);
  await meta({});
  await unlink(md);
  await symlink(file, md);
  assert.equal((await get()).status, 404);
});
test("password is required for both formats and is never read from the URL", async (t) => {
  const { get, meta, url } = await fixture(t);
  const salt = "12".repeat(16);
  const lock = (password) =>
    meta({
      credential: {
        salt,
        hash: pbkdf2Sync(
          password,
          Buffer.from(salt, "hex"),
          600000,
          32,
          "sha256",
        ).toString("hex"),
      },
    });
  const auth = (password) => ({
    Authorization:
      "Basic " + Buffer.from("share:" + password).toString("base64"),
  });
  await lock("a: 测试");
  assert.equal((await get({}, "?password=a")).status, 401);
  const form = await get({ Accept: "text/html" });
  assert.equal(form.status, 401);
  assert.doesNotMatch(await form.text(), /Example|Hello/);
  assert.equal((await get(auth("wrong"))).status, 401);
  assert.equal(await (await get(auth("a: 测试"))).text(), content);
  const response = await fetch(url, {
    method: "POST",
    body: new URLSearchParams({ password: "a: 测试" }),
    headers: { accept: "text/html" },
  });
  assert.match(await response.text(), /<article>/);
  await lock("changed");
  assert.equal((await get(auth("a: 测试"))).status, 401);
  assert.equal((await get(auth("changed"))).status, 200);
  for (let n = 0; n < 8; n++)
    assert.equal((await get(auth("bad"))).status, 401);
  assert.equal((await get(auth("bad"))).status, 429);
  await meta({});
  assert.equal((await get()).status, 200);
});
