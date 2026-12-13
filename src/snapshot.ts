import { parse, preprocess, postprocess } from "micromark";
import { decodeString } from "micromark-util-decode-string";
const enc = new TextEncoder();
const maxBytes = 16 * 1024 * 1024;
const mime: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  svg: "image/svg+xml",
  bmp: "image/bmp",
  html: "text/html",
  htm: "text/html",
  pdf: "application/pdf",
  mp3: "audio/mpeg",
  mp4: "video/mp4",
  webm: "video/webm",
  txt: "text/plain",
  csv: "text/csv",
};

export function base64(bytes: Uint8Array) {
  let text = "";
  for (let i = 0; i < bytes.length; i += 16384)
    text += String.fromCharCode(...bytes.subarray(i, i + 16384));
  return btoa(text);
}

// Only retrieve actual local asset references. Never fetch remote embeds or API URLs.
function assetPath(url: string) {
  const raw = url.split(/[?#]/)[0].replace(/^(?:\.\/|\/)/, "");
  if (!raw.startsWith("assets/")) return;
  const pieces = raw.split("/").map(decodeURIComponent);
  if (
    pieces.some(
      (p) => !p || p === "." || p === ".." || /[\\/%?#\x00-\x1f]/.test(p),
    )
  ) {
    throw Error("Invalid asset path");
  }
  return "/" + pieces.map(encodeURIComponent).join("/");
}

export async function inlineAssets(markdown: string, tooLarge: string) {
  let remaining = maxBytes - enc.encode(markdown).length;
  if (remaining < 0) throw Error(tooLarge);
  const cache = new Map<string, string>();
  function data(bytes: Uint8Array, type: string) {
    remaining -= 4 * Math.ceil(bytes.length / 3);
    if (remaining < 0) throw Error(tooLarge);
    return "data:" + type + ";base64," + base64(bytes);
  }
  async function inline(url: string) {
    const path = assetPath(url);
    if (!path) return url;
    const cached = cache.get(path);
    if (cached) {
      remaining -= cached.length;
      if (remaining < 0) throw Error(tooLarge);
      return cached;
    }
    if (cache.size >= 128) throw Error(tooLarge);
    const response = await fetch(path, {
      mode: "same-origin",
      redirect: "error",
    });
    if (!response.ok || !response.body)
      throw Error(path + " · HTTP " + response.status);
    const type =
      mime[path.split(".").pop()!.toLowerCase()] || "application/octet-stream";
    const actual = response.headers.get("content-type") || "";
    if (actual.startsWith("text/html") && type !== "text/html")
      throw Error(path);
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if ((size * 4) / 3 > remaining) {
        await reader.cancel();
        throw Error(tooLarge);
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.length;
    }
    const converted = data(bytes, type);
    cache.set(path, converted);
    return converted;
  }

  // Source offsets preserve code fences, math, formatting and untouched links verbatim.
  const edits: { start: number; end: number; text: string }[] = [];
  const tokens = postprocess(
    parse()
      .document()
      .write(preprocess()(markdown, undefined, true)),
  );
  for (const [event, token] of tokens) {
    if (event !== "enter") continue;
    const start = token.start.offset,
      end = token.end.offset;
    const raw = markdown.slice(start, end);
    if (
      token.type === "resourceDestinationString" ||
      token.type === "definitionDestinationString"
    ) {
      const source = decodeString(raw);
      const text = await inline(source);
      if (text !== source) edits.push({ start, end, text });
    }
    if (
      (token.type === "htmlFlow" || token.type === "htmlText") &&
      /<(?:img|iframe|audio|video|source)\b/i.test(raw)
    ) {
      const template = document.createElement("template");
      template.innerHTML = raw;
      let changed = false;
      for (const el of template.content.querySelectorAll(
        "img,iframe,audio,video,source",
      )) {
        const attr = "src";
        const old = el.getAttribute(attr) || "";
        const srcdoc = el.getAttribute("srcdoc");
        if (el.tagName === "IFRAME" && srcdoc !== null) {
          el.removeAttribute("srcdoc");
          el.setAttribute("src", data(enc.encode(srcdoc), "text/html"));
          changed = true;
        } else {
          const url = await inline(old);
          if (url !== old) {
            el.setAttribute(attr, url);
            changed = true;
          }
        }
      }
      if (changed) edits.push({ start, end, text: template.innerHTML });
    }
  }
  const out: string[] = [];
  let cursor = 0;
  for (const edit of edits.sort((a, b) => a.start - b.start)) {
    out.push(markdown.slice(cursor, edit.start), edit.text);
    cursor = edit.end;
  }
  out.push(markdown.slice(cursor));
  const result = out.join("");
  if (enc.encode(result).length > maxBytes) throw Error(tooLarge);
  return result;
}
