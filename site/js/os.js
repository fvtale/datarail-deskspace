/* RailOS 95: the desktop on the computer.
 *
 * A small window manager inside the monitor's screen: desktop icons, windows
 * you can drag, minimize, maximize and close, a taskbar with a Start menu and
 * a clock, an Explorer for the mock file system in fs.js, a text viewer, and
 * DEEP CORE. railterm, the terminal, is one of its windows: its markup lives
 * in index.html and terminal.js runs it, and this file only gives it chrome.
 *
 * Window positions are pixels inside the screen. A maximized window fills the
 * desktop above the taskbar, so it follows the screen when the monitor is
 * zoomed. */

import { $, el, prefersReducedMotion } from "./ui.js";
import { createFileSystem } from "./fs.js";

const ICONS = {
  computer: '<rect x="4" y="4" width="24" height="17" fill="#c0c0c0" stroke="#000"/><rect x="7" y="7" width="18" height="11" fill="#008080"/><rect x="11" y="21" width="10" height="3" fill="#c0c0c0" stroke="#000"/><rect x="6" y="24" width="20" height="4" fill="#c0c0c0" stroke="#000"/>',
  folder: '<path d="M2 8h11l2 3h15v16H2z" fill="#ffd84a" stroke="#000"/><path d="M3 13h26" stroke="#c9a227"/>',
  file: '<path d="M7 3h13l6 6v20H7z" fill="#fff" stroke="#000"/><path d="M20 3v6h6" fill="#c0c0c0" stroke="#000"/><path d="M10 13h12M10 17h12M10 21h9" stroke="#000080"/>',
  app: '<rect x="3" y="6" width="26" height="20" fill="#c0c0c0" stroke="#000"/><rect x="4" y="7" width="24" height="4" fill="#000080"/><rect x="6" y="14" width="20" height="9" fill="#fff" stroke="#808080"/>',
  disk: '<rect x="3" y="11" width="26" height="12" fill="#c0c0c0" stroke="#000"/><path d="M4 12h24" stroke="#fff"/><rect x="21" y="18" width="4" height="2" fill="#00c000"/>',
  floppy: '<rect x="5" y="4" width="22" height="24" fill="#3a3a44" stroke="#000"/><rect x="10" y="4" width="12" height="8" fill="#c0c0c0"/><rect x="18" y="5" width="3" height="6" fill="#3a3a44"/><rect x="9" y="17" width="14" height="11" fill="#fff"/>',
  network: '<rect x="3" y="4" width="18" height="13" fill="#c0c0c0" stroke="#000"/><rect x="5" y="6" width="14" height="8" fill="#008080"/><path d="M12 17v6H26v4" stroke="#000" fill="none"/><rect x="21" y="26" width="9" height="4" fill="#c0c0c0" stroke="#000"/>',
  bin: '<path d="M8 9h16l-2 19H10z" fill="#fff" stroke="#000"/><path d="M6 8h20" stroke="#000" stroke-width="2"/><path d="M12 12v13M16 12v13M20 12v13" stroke="#808080"/>',
  pinball: '<circle cx="16" cy="16" r="13" fill="#1b1030" stroke="#000"/><circle cx="16" cy="11" r="4" fill="#7b3fc4"/><path d="M8 23l6 3M24 23l-6 3" stroke="#ff8a1e" stroke-width="2.5"/><circle cx="20" cy="18" r="2.5" fill="#5ad8ff"/>',
  terminal: '<rect x="3" y="5" width="26" height="22" fill="#000" stroke="#c0c0c0"/><path d="M7 11l4 3-4 3M13 20h7" stroke="#42ffb3" stroke-width="2" fill="none"/>',
  info: '<circle cx="16" cy="16" r="13" fill="#fff" stroke="#000080" stroke-width="2"/><path d="M16 9v1M16 14v10" stroke="#000080" stroke-width="3"/>',
  warn: '<path d="M16 3l14 25H2z" fill="#ffd84a" stroke="#000"/><path d="M16 11v9M16 23v2" stroke="#000" stroke-width="3"/>',
};

const icon = (name, size = 32) => {
  const holder = document.createElement("span");
  holder.className = "os-icon";
  holder.innerHTML = `<svg viewBox="0 0 32 32" width="${size}" height="${size}" shape-rendering="crispEdges" aria-hidden="true">${ICONS[name] || ICONS.file}</svg>`;
  return holder;
};

const iconFor = (node) => node.icon || { dir: "folder", file: "file", app: node.opens === "pinball" ? "pinball" : node.opens === "railterm" ? "terminal" : "app", bin: "bin" }[node.kind] || "file";
const TASKBAR = 28;

export function createOS(ctx) {
  const os = $("#os");
  const desktop = $("#os-desktop");
  const layer = $("#os-windows");
  const tasks = $("#os-tasks");
  const startButton = $("#os-start");
  const menu = $("#os-menu");
  const fs = createFileSystem(ctx);

  const windows = [];
  let top = 10;
  let cascade = 0;

  /* ---------- Windows ---------- */

  function bounds() {
    return { w: os.clientWidth, h: os.clientHeight - TASKBAR };
  }

  function place(win) {
    const { w, h } = bounds();
    const width = Math.min(win.size.w, w - 8);
    const height = Math.min(win.size.h, h - 8);
    win.x = Math.max(0, Math.min(win.x, w - width));
    win.y = Math.max(0, Math.min(win.y, h - height));
    Object.assign(win.el.style, { left: `${win.x}px`, top: `${win.y}px`, width: `${width}px`, height: `${height}px` });
  }

  function focus(win) {
    for (const other of windows) other.el.classList.toggle("is-active", other === win);
    win.el.style.zIndex = String((top += 1));
    win.el.hidden = false;
    win.minimized = false;
    renderTasks();
  }

  function setMax(win, on) {
    win.max = on;
    win.el.classList.toggle("is-max", on);
    win.el.querySelector('[data-act="max"]').setAttribute("aria-label", on ? `Restore ${win.title}` : `Maximize ${win.title}`);
    if (!on) place(win);
    win.onResize?.();
  }

  function minimize(win) {
    win.minimized = true;
    win.el.hidden = true;
    win.el.classList.remove("is-active");
    win.onHide?.();
    renderTasks();
  }

  function close(win) {
    win.onHide?.();
    win.onClose?.();
    if (win.keep) {
      win.el.hidden = true;
      win.open = false;
    } else {
      win.el.remove();
    }
    windows.splice(windows.indexOf(win), 1);
    renderTasks();
    const next = [...windows].reverse().find((w) => !w.minimized);
    if (next) focus(next);
  }

  function chrome(win) {
    const bar = el("div", { class: "os-title" },
      icon(win.icon, 16),
      win.titleNode || el("span", { class: "os-title-text", text: win.title }),
      el("span", { class: "os-ctrls" },
        el("button", { type: "button", "data-act": "min", "aria-label": `Minimize ${win.title}`, text: "_" }),
        el("button", { type: "button", "data-act": "max", "aria-label": `Maximize ${win.title}`, text: "□" }),
        el("button", { type: "button", "data-act": "close", "aria-label": `Close ${win.title}`, text: "×" })));
    bar.addEventListener("click", (event) => {
      const act = event.target.closest("[data-act]")?.dataset.act;
      if (act === "min") minimize(win);
      else if (act === "max") setMax(win, !win.max);
      else if (act === "close") close(win);
    });
    bar.addEventListener("dblclick", (event) => {
      if (!event.target.closest("button")) setMax(win, !win.max);
    });
    // Drag by the title bar.
    bar.addEventListener("pointerdown", (event) => {
      if (event.button !== 0 || event.target.closest("button") || win.max) return;
      const start = { x: event.clientX, y: event.clientY, wx: win.x, wy: win.y };
      bar.setPointerCapture?.(event.pointerId);
      const move = (e) => {
        win.x = start.wx + e.clientX - start.x;
        win.y = start.wy + e.clientY - start.y;
        place(win);
      };
      const up = () => {
        bar.removeEventListener("pointermove", move);
        bar.removeEventListener("pointerup", up);
        bar.removeEventListener("pointercancel", up);
      };
      bar.addEventListener("pointermove", move);
      bar.addEventListener("pointerup", up);
      bar.addEventListener("pointercancel", up);
    });
    return bar;
  }

  /**
   * open({ id, title, icon, body, w, h, max, keep, el }) -> window
   * With an id, a second open just brings the first one forward.
   */
  function open(spec) {
    const existing = spec.id && windows.find((w) => w.id === spec.id);
    if (existing) {
      focus(existing);
      return existing;
    }
    const win = { ...spec, size: { w: spec.w || 360, h: spec.h || 240 }, open: true };
    if (spec.el) {
      win.el = spec.el;
      if (!win.el.querySelector(".os-title")) win.el.prepend(chrome(win));
    } else {
      win.el = el("section", { class: "os-window", role: "region", "aria-label": spec.title },
        chrome(win), el("div", { class: "os-body" }, spec.body));
    }
    win.el.addEventListener("pointerdown", () => { if (!win.el.classList.contains("is-active")) focus(win); });
    win.x = 18 + (cascade % 6) * 18;
    win.y = 12 + (cascade % 6) * 16;
    cascade += 1;
    if (!win.el.isConnected) layer.append(win.el);
    windows.push(win);
    win.el.hidden = false;
    place(win);
    setMax(win, Boolean(spec.max));
    focus(win);
    win.onShow?.();
    return win;
  }

  function setTitle(win, title) {
    win.title = title;
    const text = win.el.querySelector(".os-title-text");
    if (text) text.textContent = title;
    win.el.setAttribute("aria-label", title);
    renderTasks();
  }

  function renderTasks() {
    tasks.replaceChildren(...windows.map((win) => el("button", {
      type: "button",
      class: `os-task${win.el.classList.contains("is-active") && !win.minimized ? " is-down" : ""}`,
      onclick: () => (win.el.classList.contains("is-active") && !win.minimized ? minimize(win) : focus(win)),
    }, icon(win.icon, 16), el("span", { text: win.title }))));
  }

  /* ---------- Message boxes ---------- */

  function message(title, text, kind = "info") {
    const ok = el("button", { type: "button", class: "os-btn", text: "OK" });
    const win = open({
      title, icon: kind, w: 300, h: 150,
      body: el("div", { class: "os-message", role: "alertdialog", "aria-label": title },
        icon(kind), el("p", { text }), el("div", { class: "os-actions" }, ok)),
    });
    win.x = (bounds().w - win.size.w) / 2;
    win.y = (bounds().h - win.size.h) / 3;
    place(win);
    ok.addEventListener("click", () => close(win));
    ok.focus({ preventScroll: true });
    return win;
  }

  /* ---------- Programs ---------- */

  function notepad(node) {
    const text = el("textarea", { class: "os-text", readonly: true, spellcheck: "false", "aria-label": node.name });
    text.value = fs.textOf(node) ?? "";
    open({
      title: `${node.name} - Notepad`, icon: "file", w: 340, h: 220,
      body: el("div", { class: "os-notepad" },
        el("div", { class: "os-menubar", "aria-hidden": "true" }, el("span", { text: "File" }), el("span", { text: "Edit" }), el("span", { text: "Search" }), el("span", { text: "Help" })),
        text),
    });
  }

  function explorer(node, path = [node]) {
    const address = el("span", { class: "os-address" });
    const up = el("button", { type: "button", class: "os-btn", "aria-label": "Up one level", text: "↑ Up" });
    const grid = el("ul", { class: "os-grid", role: "list" });
    const status = el("div", { class: "os-status" });
    const win = open({
      title: node.name, icon: iconFor(node), w: 380, h: 240,
      body: el("div", { class: "os-explorer" }, el("div", { class: "os-toolbar" }, up, address), grid, status),
    });

    function show(trail) {
      const here = trail[trail.length - 1];
      const kids = fs.list(here) || [];
      path = trail;
      setTitle(win, here.name);
      address.textContent = trail.map((n) => n.name).join(" \\ ");
      up.disabled = trail.length < 2;
      let selected = null;
      grid.replaceChildren(...kids.map((kid) => {
        const button = el("button", { type: "button", class: "os-item", title: kid.name }, icon(iconFor(kid)), el("span", { text: kid.name }));
        const go = () => activate(kid, trail, win);
        button.addEventListener("click", () => {
          if (selected === button) go();
          selected?.classList.remove("is-selected");
          selected = button;
          button.classList.add("is-selected");
        });
        button.addEventListener("dblclick", go);
        button.addEventListener("keydown", (event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            go();
          }
        });
        return el("li", {}, button);
      }));
      status.textContent = `${kids.length} object(s)${here.kind === "bin" ? " · it can stay like that" : ""}`;
    }
    win.show = show;
    up.addEventListener("click", () => show(path.slice(0, -1)));
    show(path);
    return win;
  }

  /* What opening a file system node does. trail is the folder path it was
   * found in, and host the Explorer window showing it: folders open in place. */
  function activate(node, trail, host) {
    if (node.kind === "file") return notepad(node);
    if (node.kind === "app") return launch(node.opens);
    if (node.opens === "storage") return launch("storage");
    if (node.kind === "drive" && fs.list(node) === null) return message(node.name, node.notReady || "The device is not ready.", "warn");
    return host.show([...trail, node]);
  }

  let game = null;

  function launch(what) {
    closeMenu();
    if (what === "railterm") {
      const win = open({
        id: "railterm", title: "railterm", icon: "terminal", el: $("#win-railterm"), keep: true, max: true, w: 420, h: 240,
        titleNode: $("#win-railterm .os-title-text"),
        onShow: () => $("#term-input").focus({ preventScroll: true }),
      });
      return win;
    }
    if (what === "storage") {
      launch("railterm");
      ctx.term?.run(ctx.link ? "ls" : "connect");
      return null;
    }
    if (what === "computer") return explorer(fs.root);
    if (what === "documents") return explorer(fs.documents, [fs.root, fs.root.children[1], fs.documents]);
    if (what === "bin") return explorer(fs.recycleBin, [fs.recycleBin]);
    if (what === "readme") return notepad(fs.readme);
    if (what === "pinball") {
      const canvas = el("canvas", { class: "pinball", tabindex: "0", "aria-label": "DEEP CORE pinball table. Space launches, Z and slash flip, F2 new game." });
      const hud = el("div", { class: "os-status" });
      const newGame = el("button", { type: "button", class: "os-btn", text: "New game (F2)" });
      const win = open({
        id: "pinball", title: "DEEP CORE", icon: "pinball", w: 300, h: 420, max: true,
        body: el("div", { class: "os-pinball" }, el("div", { class: "os-toolbar" }, newGame, el("span", { class: "os-hint", text: "Z / flip · space launches" })),
          el("div", { class: "pinball-well" }, canvas), hud),
        onHide: () => game?.pause(),
        onClose: () => { game?.destroy(); game = null; },
      });
      import("./pinball.js").then(({ createPinball }) => {
        if (!win.el.isConnected) return;
        let saved = 0;
        game = createPinball(canvas, {
          highScore: ctx.state.pinball.high,
          onScore: ({ score, balls, high, mult, over }) => {
            hud.textContent = `SCORE ${score.toLocaleString()}   BALL ${over ? "-" : 4 - balls}/3   x${mult}   HIGH ${high.toLocaleString()}`;
            if (high > ctx.state.pinball.high) {
              ctx.state.pinball.high = high;
              // Save at most every couple of seconds while the score climbs.
              if (Date.now() - saved > 2000 || over) {
                saved = Date.now();
                ctx.save();
              }
            }
          },
        });
        newGame.addEventListener("click", () => game.newGame());
        canvas.focus({ preventScroll: true });
      });
      return win;
    }
    if (what === "settings") {
      const drawer = $("#drawer");
      if (drawer.hidden) $("#drawer-handle").click();
      $("#tab-desk").click();
      $("#tab-desk").scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "center" });
      return null;
    }
    if (what === "shutdown") return shutDown();
    return null;
  }

  /* ---------- Desktop and Start menu ---------- */

  const SHORTCUTS = [
    ["My Computer", "computer", "computer"],
    ["Recycle Bin", "bin", "bin"],
    ["DEEP CORE", "pinball", "pinball"],
    ["railterm", "terminal", "railterm"],
    ["My Documents", "folder", "documents"],
    ["README.TXT", "file", "readme"],
  ];
  desktop.replaceChildren(...SHORTCUTS.map(([name, kind, what]) => {
    const button = el("button", { type: "button", class: "os-item os-shortcut" }, icon(kind), el("span", { text: name }));
    let armed = false;
    // One click selects, a second click (or a double-click) opens.
    button.addEventListener("click", () => {
      if (armed) launch(what);
      for (const other of desktop.querySelectorAll(".is-selected")) other.classList.remove("is-selected");
      button.classList.add("is-selected");
      armed = true;
      setTimeout(() => { armed = false; }, 900);
    });
    button.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        launch(what);
      }
    });
    return button;
  }));

  const MENU = [
    ["DEEP CORE", "pinball", "pinball"],
    ["railterm", "terminal", "railterm"],
    ["My Computer", "computer", "computer"],
    ["My Documents", "folder", "documents"],
    null,
    ["Desk settings…", "app", "settings"],
    ["Help", "info", "readme"],
    null,
    ["Shut Down…", "computer", "shutdown"],
  ];
  menu.replaceChildren(
    el("div", { class: "os-menu-band", "aria-hidden": "true" }, el("b", { text: "Rail" }), "OS 95"),
    el("ul", { role: "menu" }, ...MENU.map((entry) => (entry
      ? el("li", { role: "none" }, el("button", { type: "button", role: "menuitem", onclick: () => launch(entry[2]) }, icon(entry[1], 24), el("span", { text: entry[0] })))
      : el("li", { class: "os-sep", role: "separator" })))));

  function closeMenu() {
    menu.hidden = true;
    startButton.setAttribute("aria-expanded", "false");
    startButton.classList.remove("is-down");
  }
  startButton.addEventListener("click", () => {
    const opening = menu.hidden;
    menu.hidden = !opening;
    startButton.setAttribute("aria-expanded", String(opening));
    startButton.classList.toggle("is-down", opening);
    if (opening) menu.querySelector("button")?.focus({ preventScroll: true });
  });
  document.addEventListener("pointerdown", (event) => {
    if (!menu.hidden && !menu.contains(event.target) && !startButton.contains(event.target)) closeMenu();
  });
  menu.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      closeMenu();
      startButton.focus();
    }
  });

  /* ---------- Clock ---------- */

  const clock = $("#os-clock");
  const tick = () => {
    const now = new Date();
    clock.textContent = now.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
    clock.title = now.toLocaleDateString(undefined, { weekday: "long", year: "numeric", month: "long", day: "numeric" });
  };
  tick();
  setInterval(tick, 10_000);

  /* ---------- Boot and shut down ---------- */

  const cover = $("#os-cover");

  function boot() {
    cover.className = "os-cover is-boot";
    cover.replaceChildren(el("div", { class: "os-logo" }, el("i"), el("b", { text: "Rail" }), "OS ", el("span", { text: "95" })),
      el("p", { text: "Starting RailOS 95…" }), el("div", { class: "os-progress" }, el("i")));
    cover.hidden = false;
    setTimeout(() => { cover.hidden = true; }, prefersReducedMotion() ? 0 : 1400);
  }

  function shutDown() {
    for (const win of [...windows]) close(win);
    cover.className = "os-cover is-off";
    cover.replaceChildren(el("p", { text: "It's now safe to turn off your computer." }),
      el("button", { type: "button", class: "os-btn", text: "Turn it back on", onclick: () => { boot(); setTimeout(() => launch("railterm"), 50); } }));
    cover.hidden = false;
    cover.querySelector("button").focus({ preventScroll: true });
    return null;
  }

  /* Keep windows inside the screen when it changes size (the monitor zoom). */
  new ResizeObserver(() => {
    for (const win of windows) if (!win.max) place(win);
  }).observe(os);

  boot();
  launch("railterm");

  return { launch, message, get game() { return game; } };
}
