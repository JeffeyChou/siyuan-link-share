import { createServer } from "node:http";
import { open, access, constants } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { pbkdf2, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { documentPage, prompt } from "./render.mjs";

const derive = promisify(pbkdf2);
const headers = {
  "Cache-Control": "private, no-store, max-age=0",
  Vary: "Accept, Authorization",
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy":
    "default-src 'none'; img-src data:; style-src 'unsafe-inline'; frame-src data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
  "Cross-Origin-Resource-Policy": "same-origin",
};

async function read(path, limit) {
  const f = await open(
    path,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const stat = await f.stat();
    if (!stat.isFile() || stat.size > limit) throw Error("Invalid snapshot");
    return await f.readFile("utf8");
  } finally {
    await f.close();
  }
}
async function password(req) {
  if (req.method === "POST") {
    if (
      !req.headers["content-type"]?.startsWith(
        "application/x-www-form-urlencoded",
      )
    )
      return null;
    let body = "";
    for await (const part of req) {
      body += part.toString("latin1");
      if (body.length > 2048) return null;
    }
    return new URLSearchParams(body).get("password");
  }
  const auth = req.headers.authorization?.match(/^Basic ([A-Za-z0-9+/=]+)$/i);
  if (!auth) return null;
  const pair = Buffer.from(auth[1], "base64").toString("utf8");
  return pair.startsWith("share:") ? pair.slice(6) : null;
}

export function reader(dir, now = Date.now) {
  // Never use visitor-controlled forwarding headers as rate limit keys.
  const attempts = new Map();
  let inFlight = 0;
  return createServer(async (req, res) => {
    const send = (code, text, type = "text/plain") => {
      res.writeHead(code, {
        ...headers,
        "Content-Type": type + "; charset=utf-8",
      });
      res.end(req.method === "HEAD" ? undefined : text);
    };
    const missing = () => send(404, "分享不存在或已失效。\n");
    try {
      if (!["GET", "HEAD", "POST"].includes(req.method))
        return send(405, "Method not allowed");
      if (req.url === "/s/_health") {
        await access(dir, constants.R_OK);
        return send(200, "siyuan-link-share/v1");
      }
      const path = req.url.split("?")[0];
      const id = path.match(/^\/s\/([\w-]{16})$/)?.[1];
      if (!id) return missing();
      const query = new URLSearchParams(req.url.slice(path.length));
      const html = query.has("format")
        ? query.get("format") === "html"
        : /\btext\/html\b/i.test(req.headers.accept || "") &&
          !/\btext\/markdown\b/i.test(req.headers.accept || "");
      const meta = () => read(join(dir, id + ".json"), 65536);
      const raw = await meta();
      const record = JSON.parse(raw);
      const { expires, credential, blob } = record;
      const expired = () =>
        expires !== null &&
        (!Number.isSafeInteger(expires) || expires <= now());
      if (
        record.version !== 1 ||
        record.id !== id ||
        !/^[\w-]{22}$/.test(blob) ||
        expired()
      )
        return missing();
      if (credential !== null) {
        if (
          !/^[0-9a-f]{32}$/.test(credential.salt) ||
          !/^[0-9a-f]{64}$/.test(credential.hash)
        )
          return missing();
        const input = await password(req);
        const ask = () => {
          if (!html)
            res.setHeader(
              "WWW-Authenticate",
              'Basic realm="share", charset="UTF-8"',
            );
          return html
            ? send(401, prompt(input !== null), "text/html")
            : send(401, "Password required. Use curl -u share <URL>\n");
        };
        if (!input || input.length > 128) return ask();
        const time = now();
        for (const [key, value] of attempts)
          if (value.until <= time) attempts.delete(key);
        const meter = attempts.get(id) || { count: 0, until: time + 60000 };
        if (meter.count >= 10 || inFlight >= 4 || attempts.size > 4096) {
          res.setHeader("Retry-After", "60");
          return send(429, "Please retry later.\n");
        }
        meter.count++;
        attempts.set(id, meter);
        inFlight++;
        try {
          const actual = await derive(
            input,
            Buffer.from(credential.salt, "hex"),
            600000,
            32,
            "sha256",
          );
          if (!timingSafeEqual(actual, Buffer.from(credential.hash, "hex")))
            return ask();
          meter.count--;
        } finally {
          inFlight--;
        }
      }
      const markdown = await read(join(dir, blob + ".md"), 16 * 1024 * 1024);
      if (expired() || (await meta()) !== raw) return missing();
      if (html) return send(200, documentPage(record, markdown), "text/html");
      return send(200, markdown, "text/markdown");
    } catch {
      if (!res.headersSent) missing();
      else res.destroy();
    }
  });
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  reader(process.env.SHARE_DIR || "/shares").listen(
    Number(process.env.PORT || 6817),
    process.env.HOST || "127.0.0.1",
  );
}
