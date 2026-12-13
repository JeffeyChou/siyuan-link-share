import { Dialog, Plugin, getActiveEditor, showMessage } from "./sdk";
import { list, revoke, save, title, type Share } from "./store";

const esc = (s: string) =>
  s.replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!,
  );
const url = (r: Share) => location.origin + "/s/" + r.id;
const time = (ms: number) =>
  new Date(ms).toLocaleString(document.documentElement.lang || undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
const current = () =>
  getActiveEditor()?.protyle?.block?.rootID ||
  document.querySelector<HTMLElement>(
    ".layout__wnd--active .protyle:not(.fn__none) .protyle-background",
  )?.dataset.nodeId;
const button = (id: string, label: string, cls = "") =>
  `<button type="button" data-action="${id}" class="${cls}">${label}</button>`;
const option = (id: string, label: string) =>
  `<option value="${id}">${label}</option>`;

export default class LinkShare extends Plugin {
  private dialog?: Dialog;
  private get t() {
    return this.i18n as Record<string, string>;
  }
  onload() {
    this.addIcons(
      '<symbol id="iconSiLinkShare" viewBox="0 0 24 24"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" d="M13 11a4 4 0 0 0-6 0l-4 4a4.2 4.2 0 0 0 6 6l3-3m-1-5a4 4 0 0 0 6 0l4-4a4.2 4.2 0 0 0-6-6l-3 3"/></symbol>',
    );
    this.addTopBar({
      icon: "iconSiLinkShare",
      title: this.t.manage,
      position: "right",
      callback: () => this.open(current()),
    });
    this.addCommand({ langKey: "manage", callback: () => this.open() });
    this.eventBus.on("click-editortitleicon", this.menu);
    this.eventBus.on("open-menu-doctree", this.menu);
  }
  private menu = ({ detail }: CustomEvent) => {
    const id =
      detail.protyle?.block?.rootID ||
      (detail.type === "doc" &&
        detail.elements?.[0]?.getAttribute("data-node-id"));
    if (id)
      detail.menu.addItem({
        icon: "iconSiLinkShare",
        label: this.t.share,
        click: () => this.open(id),
      });
  };
  openSetting() {
    this.open();
  }
  onunload() {
    this.dialog?.destroy();
    this.eventBus.off("click-editortitleicon", this.menu);
    this.eventBus.off("open-menu-doctree", this.menu);
  }
  private open(doc?: string) {
    this.dialog?.destroy();
    const t = this.t;
    const dialog = (this.dialog = new Dialog({
      title: t.manage,
      content: '<div class="ls-panel"></div>',
      width: "min(520px, 94vw)",
    }));
    const root = dialog.element.querySelector<HTMLElement>(".ls-panel")!;
    const find = <T extends HTMLElement = HTMLElement>(sel: string) =>
      root.querySelector<T>(sel)!;
    const tag = (r: Share) =>
      r.expires === null
        ? t.forever
        : r.expires <= Date.now()
          ? t.expired
          : time(r.expires) + " " + t.until;
    let busy = false;
    async function run(fn: () => Promise<void>) {
      if (busy) return;
      busy = true;
      root.setAttribute("inert", "");
      root.setAttribute("aria-busy", "true");
      try {
        await fn();
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        showMessage(esc(msg), 6000, "error");
        if (!root.querySelector("button")) {
          root.innerHTML = `<p>${esc(msg)}</p>${button("retry", t.retry)}`;
          root.onclick = () => run(showList);
        }
      } finally {
        busy = false;
        root.removeAttribute("inert");
        root.removeAttribute("aria-busy");
      }
    }
    async function copy(r: Share, cmd = false, created = false) {
      const link = url(r);
      const value = cmd
        ? `curl ${r.credential ? "-u share " : ""}'${link}'`
        : link;
      try {
        await navigator.clipboard.writeText(value);
        showMessage(created ? t.created : t.copied);
      } catch {
        const field = cmd
          ? null
          : root.querySelector<HTMLInputElement>(".ls-link input");
        if (field) {
          field.value = value;
          setTimeout(() => field.select());
        } else window.prompt(t.manual, value);
        showMessage(t.manual);
      }
    }
    async function showList() {
      const rows = await list();
      const active = current();
      root.innerHTML = `<div class="ls-line"><strong>${t.all} · ${rows.length}</strong>${active ? button("new", "+ " + t.newShare, "primary") : ""}</div>
        ${rows.length ? "" : `<p class="ls-empty">${t.empty}</p>`}
        ${rows
          .map(
            (
              r,
              i,
            ) => `<div class="ls-line ls-item" data-row="${i}"><div><strong>${esc(r.title)}</strong>
        <small>${r.credential ? t.private : t.open} · ${tag(r)}</small></div>
        ${r.expires !== null && r.expires <= Date.now() ? "" : button("copy", t.copy)}${button("edit", t.edit)}</div>`,
          )
          .join("")}`;
      root.onclick = (e) => {
        const b = (e.target as HTMLElement).closest("button");
        if (!b) return;
        const r =
          rows[Number(b.closest<HTMLElement>("[data-row]")?.dataset.row)];
        if (b.dataset.action === "copy") return void copy(r);
        run(() =>
          b.dataset.action === "new"
            ? openDoc(active!)
            : editor(r.doc, r.title, r),
        );
      };
    }
    async function openDoc(id: string) {
      const r = (await list()).find((x) => x.doc === id);
      await editor(id, r?.title || (await title(id)), r);
    }
    async function editor(id: string, name: string, r?: Share) {
      const locked = !!r?.credential;
      root.innerHTML = `
        <div class="ls-line"><strong class="ls-title">${esc(name)}</strong>${button("all", t.all + " ›", "text")}</div>
        ${
          r
            ? `<div class="ls-link"><input readonly aria-label="URL" value="${esc(url(r))}">${button("copy", t.copy, "primary")}</div>
        <div class="ls-line ls-agent"><small>${locked ? t.agentAuth : t.agent}</small>${button("cmd", t.copyCmd, "text")}</div>
        <div class="ls-line ls-state"><div><strong>${locked ? t.private : t.open} · ${tag(r)}</strong>
        <small>${t.updatedAt} ${time(r.updated)}</small></div>${button("update", t.update)}</div>`
            : ""
        }
        <p>${r ? t.note : t.intro}</p>
        <label class="ls-line"><span>${t.expires}<small>${r ? t.duration : ""}</small></span>
        <select name="period">${r ? option("keep", t.keep) : ""}${option("1", t.hour)}${option("24", t.day)}${option("168", t.week)}${option("month", t.month)}${option("forever", t.forever)}</select></label>
        <label class="ls-line">${t.access}<select name="access">${locked ? option("keep", t.unchanged) : ""}${option("open", t.open)}${option("password", locked ? t.change : t.private)}</select></label>
        <input type="password" name="secret" autocomplete="new-password" placeholder="${t.password}" maxlength="128" required hidden>
        <div class="ls-line ls-footer">${r ? button("revoke", t.revoke, "danger") : button("cancel", t.cancel)}${button("save", r ? t.save : t.create, "primary")}</div>`;
      const access = find<HTMLSelectElement>("[name=access]"),
        period = find<HTMLSelectElement>("[name=period]");
      const secret = find<HTMLInputElement>("[name=secret]");
      if (!r) period.value = "24";
      access.onchange = () => {
        secret.hidden = access.value !== "password";
        if (!secret.hidden) secret.focus();
      };
      root.onclick = (e) => {
        const act = (e.target as HTMLElement).closest("button")?.dataset.action;
        if (!act) return;
        if (act === "cancel") return dialog.destroy();
        if (act === "all") return void run(showList);
        if (r && (act === "copy" || act === "cmd"))
          return void copy(r, act === "cmd");
        if (act === "revoke" && r) {
          find(".ls-footer").innerHTML =
            `<strong>${t.confirm}</strong>${button("back", t.cancel)}${button("yes", t.revoke, "danger")}`;
          return;
        }
        if (act === "back") return void editor(id, name, r);
        if (act === "yes" && r)
          return void run(async () => {
            await revoke(r);
            await showList();
          });
        if (act === "save" && !secret.hidden && !secret.reportValidity())
          return;
        const refresh = act === "update";
        const pass =
          refresh || access.value === "keep"
            ? undefined
            : access.value === "open"
              ? ""
              : secret.value;
        run(async () => {
          const result = await save(
            id,
            r,
            refresh ? "keep" : period.value,
            pass,
            refresh,
            t.tooLarge,
            t.unavailable,
          );
          await editor(id, result.title, result);
          if (!r) await copy(result, false, true);
          else showMessage(t.updated);
        });
      };
    }
    root.textContent = t.working;
    run(() => (doc ? openDoc(doc) : showList()));
  }
}
