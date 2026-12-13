import MarkdownIt from "markdown-it";
import sanitize from "sanitize-html";

const md = new MarkdownIt({ html: true, breaks: true });
const image =
  /^data:image\/(?:png|gif|jpeg|webp|avif|bmp|svg\+xml);base64,[a-z0-9+/]+=*$/i;
const frame = /^data:text\/html;base64,[a-z0-9+/]+=*$/i;
// Recognize inline assets as links so raw base64 never becomes paragraph text.
// Only the sanitizer below decides which target attributes reach visitors.
const accepts = md.validateLink;
md.validateLink = (url) =>
  /^data:[a-z0-9.+-]+\/[a-z0-9.+-]+;base64,/i.test(url) || accepts(url);
const remote = /^https?:\/\//i;
const link = (href) => ({
  tagName: "a",
  attribs: { href, rel: "noreferrer noopener", target: "_blank" },
});
const placeholder = (src, text) =>
  remote.test(src)
    ? { ...link(src), text }
    : { tagName: "span", attribs: {}, text };
const rules = {
  allowedEmptyAttributes: ["sandbox", "alt"],
  allowedTags: [
    ...sanitize.defaults.allowedTags,
    "img",
    "iframe",
    "details",
    "summary",
    "del",
    "mark",
    "s",
    "kbd",
    "sub",
    "sup",
  ],
  allowedAttributes: {
    a: ["href", "target", "rel"],
    img: ["src", "alt", "title", "loading"],
    iframe: ["src", "sandbox", "title", "loading"],
    ol: ["start"],
  },
  allowedSchemes: ["https", "http", "mailto"],
  allowedSchemesByTag: { img: ["data"], iframe: ["data"] },
  allowProtocolRelative: false,
  transformTags: {
    a: (_, a) =>
      /^(?:https?:\/\/|mailto:|#)/i.test(a.href)
        ? link(a.href)
        : { tagName: "span", attribs: {} },
    img: (_, a) =>
      image.test(a.src)
        ? {
            tagName: "img",
            attribs: { src: a.src, alt: a.alt || "", loading: "lazy" },
          }
        : placeholder(a.src, a.alt || "外部图片 ↗"),
    iframe: (_, a) =>
      frame.test(a.src)
        ? {
            tagName: "iframe",
            attribs: {
              src: a.src,
              sandbox: "",
              title: "嵌入内容",
              loading: "lazy",
            },
          }
        : placeholder(a.src, "嵌入页面 ↗"),
  },
};

export function escape(s) {
  return s.replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
}
const css = `
:root{color-scheme:light dark;--paper:#fff;--ink:#222925;--muted:#69766e;--line:#dee5df;--accent:#146c54;--wash:#f3f7f5}
@media(prefers-color-scheme:dark){:root{--paper:#191d1c;--ink:#e6edea;--muted:#a8b5b0;--accent:#83daba;--line:#394440;--wash:#222c28}}
*{box-sizing:border-box}body{background:var(--paper);color:var(--ink);margin:0 auto;padding:0 6vw 8vh;max-width:920px;font:17px/1.8 system-ui,sans-serif;overflow-wrap:anywhere}
header,footer{display:flex;align-items:center;justify-content:space-between;gap:14px;color:var(--muted);font-size:13px;padding:22px 0}
header{border-bottom:1px solid var(--line)}footer{border-top:1px solid var(--line);margin-top:64px}b{color:var(--accent);display:flex;gap:9px;align-items:center;font-size:15px}
h1,h2,h3,h4{line-height:1.35;margin:1.5em 0 .65em}h1{font-size:clamp(28px,5vw,40px);letter-spacing:-.03em}
a{color:var(--accent);text-underline-offset:4px}img,iframe{display:block;max-width:100%;margin:1.5em auto;border-radius:8px}
iframe{width:100%;height:400px;border:1px solid var(--line)}pre,code,blockquote{background:var(--wash);border-radius:6px}
pre,blockquote{margin:1.5em 0;padding:16px;overflow:auto}blockquote{border-left:4px solid var(--accent)}
code{font-size:.91em;padding:.15em .32em}pre code{padding:0}table{display:block;overflow:auto;border-collapse:collapse}
th,td{border:1px solid var(--line);padding:7px 14px}th{background:var(--wash)}hr{border:0;border-top:1px solid var(--line)}
form{max-width:360px;margin:14vh auto}form h1{font-size:26px}form p{font-size:14px;color:var(--muted)}
input,button{display:block;font:inherit;padding:10px 14px;border-radius:8px;border:1px solid var(--line);width:100%;margin:14px 0}
button{background:#146c54;color:white;border:0;cursor:pointer}input:focus{outline:2px solid var(--accent)}
`;
function page(title, body) {
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(title)}</title><style>${css}</style>
  <header><b><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M14 8l-6 6a4 4 0 0 0 6 6l6-6a7 7 0 0 0-10-10l-7 7"/></svg>思源笔记</b>只读分享</header>
  <main>${body}</main></html>`;
}
export function prompt(wrong) {
  return page(
    "需要访问密码",
    `<form method="post"><h1>这篇笔记受密码保护</h1><p>${wrong ? "密码不正确，请重试。" : "请输入分享者提供的访问密码。"}</p><input required autofocus name="password" type="password" aria-label="访问密码" placeholder="访问密码" maxlength="128" autocomplete="off"><button>阅读笔记</button></form>`,
  );
}
export function documentPage(record, markdown) {
  const date = new Date(record.updated).toISOString().slice(0, 10);
  const body = sanitize(md.render(markdown), rules);
  return page(
    record.title,
    `<article>${body}</article><footer>快照更新于 ${date} <a href="?format=md">Markdown ↓</a></footer>`,
  );
}
