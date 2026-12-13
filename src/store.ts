import { expiry } from "./expiry";
import { fetchSyncPost } from "./sdk";
import { inlineAssets, base64 } from "./snapshot";

const root = "/data/storage/siyuan-link-share";
const enc = new TextEncoder();
const bytes = (n: number) => crypto.getRandomValues(new Uint8Array(n));
const hex = (arr: Uint8Array) =>
  Array.from(arr, (b) => b.toString(16).padStart(2, "0")).join("");
function token(n: number) {
  return base64(bytes(n))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=/g, "");
}
async function hash(password: string) {
  const salt = bytes(16);
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const result = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations: 600000, hash: "SHA-256" },
    key,
    256,
  );
  return { salt: hex(salt), hash: hex(new Uint8Array(result)) };
}
export interface Share {
  id: string;
  doc: string;
  version: 1;
  revision: string;
  blob: string;
  title: string;
  updated: number;
  credential: { salt: string; hash: string } | null;
  expires: number | null;
}
async function api(url: string, body: object) {
  const r = await fetchSyncPost("/api/" + url, body);
  if (!r || r.code !== 0) throw Error(r?.msg || url);
  return r.data;
}
async function put(name: string, text: string) {
  const body = new FormData();
  body.append("path", root + "/" + name);
  body.append("file", new Blob([text]), name);
  const r = await fetch("/api/file/putFile", {
    method: "POST",
    body,
    redirect: "error",
  });
  const reply = await r.json();
  if (!r.ok || reply.code !== 0) throw Error(reply.msg || "putFile");
}
async function read(id: string): Promise<Share> {
  if (!/^[\w-]{16}$/.test(id)) throw Error("Invalid link");
  const r = await fetch("/api/file/getFile", {
    method: "POST",
    body: JSON.stringify({ path: root + "/" + id + ".json" }),
    redirect: "error",
  });
  const item = await r.json();
  if (
    !r.ok ||
    item.version !== 1 ||
    item.id !== id ||
    !/^[\w-]{22}$/.test(item.blob) ||
    !/^\d{14}-[a-z0-9]{7}$/.test(item.doc)
  )
    throw Error("Invalid or revoked share");
  return item;
}
export async function list(): Promise<Share[]> {
  const parent: { name: string }[] = await api("file/readDir", {
    path: "/data/storage",
  });
  if (!parent.some((file) => file.name === "siyuan-link-share")) return [];
  const files: { name: string }[] = await api("file/readDir", { path: root });
  const ids = files
    .filter((f) => /^[\w-]{16}\.json$/.test(f.name))
    .map((f) => f.name.slice(0, -5));
  const rows: Share[] = [];
  for (let i = 0; i < ids.length; i += 8)
    rows.push(...(await Promise.all(ids.slice(i, i + 8).map(read))));
  return rows.sort((a, b) => b.updated - a.updated);
}
export async function title(doc: string) {
  const info = await api("block/getDocInfo", { id: doc });
  return String(info.name || info.ial?.title || doc);
}
async function check(old: Share) {
  if ((await read(old.id)).revision !== old.revision)
    throw Error("Share changed. Reopen the dialog.");
}
const remove = (name: string) =>
  api("file/removeFile", { path: root + "/" + name });
const cleanup = (blob: string) =>
  remove(blob + ".md").catch(() => console.warn("Unused snapshot:", blob));
export async function revoke(old: Share) {
  await check(old);
  await remove(old.id + ".json");
  await cleanup(old.blob);
}
export async function save(
  doc: string,
  old: Share | undefined,
  period: string,
  password: string | undefined,
  refresh: boolean,
  tooLarge: string,
  unavailable: string,
): Promise<Share> {
  const link: Share = old
    ? { ...old }
    : {
        id: token(12),
        version: 1,
        doc,
        title: "",
        updated: 0,
        revision: "",
        credential: null,
        expires: null,
        blob: "",
      };
  link.revision = token(12);
  if (password !== undefined)
    link.credential = password ? await hash(password) : null;
  const publish = !old || refresh;
  if (publish || period !== "keep") {
    const r = await fetch("/s/_health", {
      cache: "no-store",
      redirect: "error",
    }).catch(() => null);
    if (!r?.ok || (await r.text()) !== "siyuan-link-share/v1")
      throw Error(unavailable);
  }
  if (publish) {
    link.title = await title(doc);
    const result = await api("export/exportMdContent", { id: doc });
    if (!result?.hPath || typeof result.content !== "string")
      throw Error("Export failed");
    const heading =
      "# " +
      link.title.replace(/[\r\n]+/g, " ").replace(/[\\<>\[\]*_`]/g, "\\$&");
    // SiYuan enables generated YAML front matter by default. Keep it private.
    const content = result.content.replace(
      /^---\r?\ntitle:[^\n]*\n[\s\S]*?\n---\r?\n+/,
      "",
    );
    const md =
      content.trimStart().split("\n")[0].trim() === "# " + link.title
        ? content
        : heading + "\n\n" + content;
    const text = await inlineAssets(md, tooLarge);
    link.blob = token(16);
    await put(link.blob + ".md", text);
    link.updated = Date.now();
  }
  if (period !== "keep") link.expires = expiry(period);
  if (old) {
    try {
      await check(old);
    } catch (error) {
      if (publish) await cleanup(link.blob);
      throw error;
    }
  }
  await put(link.id + ".json", JSON.stringify(link));
  if (publish && old) await cleanup(old.blob);
  return link;
}
