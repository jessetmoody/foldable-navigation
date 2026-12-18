const obsidian = require("obsidian");
const Plugin = obsidian.Plugin;
const PluginSettingTab = obsidian.PluginSettingTab;
const Setting = obsidian.Setting;
const Platform = obsidian.Platform;


// Obsidian's mobile theme restyles every <button> (padding, borders, shadows,
// small icons), so tappable controls are plain divs with button semantics.
function makeTappable(el) {
  el.setAttribute("role", "button");
  el.setAttribute("tabindex", "0");
  el.addEventListener("keydown", evt => {
    if (evt.key === "Enter" || evt.key === " ") {
      evt.preventDefault();
      el.click();
    }
  });
  return el;
}

const DEFAULT_SETTINGS = {
  enabled: true,
  androidOnly: true,
  minWidth: 700,
  showTabs: true,
  showSearch: true,
  showNewTab: true,
  showBackForward: true,
  showMenu: true,
  hideWithKeyboard: true,
  includeSidebarPanes: false,
  tabPreviews: true,
  previewFrom: "end",
  searchCommand: "global-search:open",
  newTabCommand: "workspace:new-tab"
};

module.exports = class FoldableNavigation extends Plugin {
  async onload() {
    this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
    this.createBar();
    this.addSettingTab(new FoldableNavigationSettings(this.app, this));
    this.addCommand({
      id: "toggle-floating-navigation",
      name: "Toggle floating navigation",
      callback: () => {
        this.settings.enabled = !this.settings.enabled;
        this.saveData(this.settings);
        this.refresh();
      }
    });
    this.addCommand({
      id: "show-floating-navigation",
      name: "Show floating navigation",
      callback: () => {
        this.settings.enabled = true;
        this.saveData(this.settings);
        this.refresh();
      }
    });
    this.addCommand({
      id: "open-floating-tab-switcher",
      name: "Open floating tab switcher",
      callback: () => this.openTabSwitcher()
    });
    this.addCommand({
      id: "show-command-ids",
      name: "Show command IDs (for troubleshooting buttons)",
      callback: () => new CommandListModal(this.app, this.getCommands()).open()
    });
    this.registerDomEvent(window, "resize", () => this.refresh());
    this.registerDomEvent(window, "orientationchange", () => this.refresh());
    if (window.visualViewport) {
      this.registerDomEvent(window.visualViewport, "resize", () => this.refresh());
    }
    this.registerEvent(this.app.workspace.on("layout-change", () => this.refresh()));
    this.registerEvent(this.app.workspace.on("active-leaf-change", () => this.updateNavState()));
    this.registerEvent(this.app.workspace.on("file-open", () => this.updateNavState()));
    this.refresh();
  }

  onunload() {
    this.closeMenuSheet();
    document.body.classList.remove("foldnav-active");
    this.bar?.remove();
  }

  createBar() {
    this.bar = document.createElement("nav");
    this.bar.className = "foldnav-bar is-hidden";
    this.bar.setAttribute("aria-label", "Floating navigation");
    this.buttons = {};

    const makeButton = (key, icon, title, handler) => {
      const button = makeTappable(document.createElement("div"));
      button.className = "foldnav-button foldnav-" + key;
      button.setAttribute("aria-label", title);
      button.title = title;
      if (icon) {
        try { obsidian.setIcon(button, icon); } catch (e) { button.textContent = title; }
      }
      button.addEventListener("click", handler);
      this.bar.appendChild(button);
      this.buttons[key] = button;
      return button;
    };

    makeButton("back", "chevron-left", "Navigate back", () => this.navigate(-1));
    makeButton("forward", "chevron-right", "Navigate forward", () => this.navigate(1));
    makeButton("search", "search", "Search",
      () => this.runConfiguredCommand("searchCommand", ["global-search:open", "app:open-search", "search:open"]));
    makeButton("newTab", "plus", "New tab",
      () => this.runConfiguredCommand("newTabCommand", ["workspace:new-tab", "app:new-tab", "workspace:new-leaf"],
        () => this.openNewTabFallback()));
    const tabs = makeButton("tabs", null, "Show tabs", () => this.openTabSwitcher());
    this.tabCountEl = document.createElement("span");
    this.tabCountEl.className = "foldnav-tab-count";
    tabs.appendChild(this.tabCountEl);
    makeButton("menu", "menu", "More actions", () => this.openMenuSheet());

    document.body.appendChild(this.bar);
    this.updateButtons();
  }

  navigate(direction) {
    const id = direction < 0 ? "app:go-back" : "app:go-forward";
    const commands = this.getCommands();
    if (commands.some(c => c.id === id)) {
      this.app.commands.executeCommandById(id);
    } else {
      const history = this.getCurrentLeaf()?.history;
      if (history) direction < 0 ? history.back() : history.forward();
    }
    window.setTimeout(() => this.updateNavState(), 150);
  }

  updateNavState() {
    if (!this.buttons) return;
    // Leaf history is not part of the public API, so this is best effort.
    let canBack = true, canForward = true;
    try {
      const history = this.getCurrentLeaf()?.history;
      if (history && Array.isArray(history.backHistory) && Array.isArray(history.forwardHistory)) {
        canBack = history.backHistory.length > 0;
        canForward = history.forwardHistory.length > 0;
      }
    } catch (e) { /* keep enabled */ }
    this.buttons.back.classList.toggle("is-disabled", !canBack);
    this.buttons.forward.classList.toggle("is-disabled", !canForward);
    if (this.tabCountEl) {
      let count = 0;
      try { count = this.collectTabLeaves().length; } catch (e) { /* ignore */ }
      this.tabCountEl.textContent = count > 99 ? "99+" : String(count);
    }
  }

  getMenuItems() {
    const items = [];
    try {
      const ribbon = this.app.workspace.leftRibbon;
      for (const item of (ribbon && ribbon.items) || []) {
        if (!item || item.hidden || typeof item.callback !== "function") continue;
        items.push({ icon: item.icon, title: item.title, run: evt => item.callback(evt) });
      }
    } catch (e) { /* internal API changed */ }
    if (!items.length) {
      const commands = this.getCommands();
      const fallback = [
        ["file-search", "Open quick switcher", "switcher:open"],
        ["terminal-square", "Open command palette", "command-palette:open"]
      ];
      for (const [icon, title, id] of fallback) {
        if (commands.some(c => c.id === id)) {
          items.push({ icon, title, run: () => this.app.commands.executeCommandById(id) });
        }
      }
    }
    return items;
  }

  openMenuSheet() {
    this.closeMenuSheet();
    const items = this.getMenuItems();
    const overlay = document.createElement("div");
    overlay.className = "foldnav-sheet-overlay";
    const sheet = overlay.createDiv({ cls: "foldnav-sheet" });
    sheet.createDiv({ cls: "foldnav-sheet-handle" });
    const card = sheet.createDiv({ cls: "foldnav-sheet-card" });
    if (!items.length) card.createDiv({ cls: "foldnav-sheet-empty", text: "No actions available." });
    for (const item of items) {
      const row = makeTappable(card.createDiv({ cls: "foldnav-sheet-row" }));
      const icon = row.createSpan({ cls: "foldnav-sheet-icon" });
      try { obsidian.setIcon(icon, item.icon || "dot"); } catch (e) { /* ignore */ }
      row.createSpan({ cls: "foldnav-sheet-label", text: item.title || "" });
      row.addEventListener("click", evt => {
        this.closeMenuSheet();
        try { item.run(evt); } catch (e) { new obsidian.Notice("Could not run " + item.title); }
      });
    }
    overlay.addEventListener("click", evt => { if (evt.target === overlay) this.closeMenuSheet(); });
    this.sheetKeyHandler = evt => { if (evt.key === "Escape") this.closeMenuSheet(); };
    document.addEventListener("keydown", this.sheetKeyHandler);
    document.body.appendChild(overlay);
    this.sheetEl = overlay;
    window.requestAnimationFrame(() => overlay.classList.add("is-open"));
  }

  closeMenuSheet() {
    if (this.sheetKeyHandler) document.removeEventListener("keydown", this.sheetKeyHandler);
    this.sheetKeyHandler = null;
    this.sheetEl?.remove();
    this.sheetEl = null;
  }

  updateButtons() {
    if (!this.buttons) return;
    const visibility = {
      back: this.settings.showBackForward,
      forward: this.settings.showBackForward,
      search: this.settings.showSearch,
      newTab: this.settings.showNewTab,
      tabs: this.settings.showTabs,
      menu: this.settings.showMenu
    };
    for (const [key, button] of Object.entries(this.buttons)) {
      button.hidden = !visibility[key];
    }
  }

  isKeyboardLikelyOpen() {
    if (!this.settings.hideWithKeyboard || !window.visualViewport) return false;
    return window.innerHeight - window.visualViewport.height > 150;
  }

  shouldShow() {
    if (!this.settings.enabled) return false;
    if (this.settings.androidOnly && !Platform.isAndroidApp) return false;
    if (window.innerWidth < Number(this.settings.minWidth || 700)) return false;
    if (this.isKeyboardLikelyOpen()) return false;
    return true;
  }

  refresh() {
    if (!this.bar) return;
    this.updateButtons();
    this.updateNavState();
    const show = this.shouldShow();
    this.bar.classList.toggle("is-hidden", !show);
    document.body.classList.toggle("foldnav-active", show);
  }

  collectTabLeaves() {
    const leaves = [];
    const seen = new Set();
    const add = leaf => {
      if (leaf && !seen.has(leaf)) {
        seen.add(leaf);
        leaves.push(leaf);
      }
    };
    const workspace = this.app.workspace;
    if (this.settings.includeSidebarPanes) {
      workspace.iterateAllLeaves(add);
    } else if (typeof workspace.iterateRootLeaves === "function") {
      workspace.iterateRootLeaves(add);
    } else {
      workspace.iterateAllLeaves(leaf => {
        if (leaf.getRoot && leaf.getRoot() === workspace.rootSplit) add(leaf);
      });
    }
    // Pop-out windows are not used on Android, but include them on desktop.
    if (!this.settings.includeSidebarPanes && workspace.floatingSplit) {
      workspace.iterateAllLeaves(leaf => {
        if (leaf.getRoot && leaf.getRoot() === workspace.floatingSplit) add(leaf);
      });
    }
    return leaves;
  }

  getCurrentLeaf() {
    const workspace = this.app.workspace;
    try {
      if (typeof workspace.getMostRecentLeaf === "function") {
        const recent = workspace.getMostRecentLeaf();
        if (recent) return recent;
      }
    } catch (e) { /* fall through */ }
    const view = workspace.getActiveViewOfType(obsidian.View);
    return view ? view.leaf : null;
  }

  openTabSwitcher() {
    const leaves = this.collectTabLeaves();
    if (!leaves.length) {
      new obsidian.Notice("Foldable Navigation: no open tabs found.");
      return;
    }
    new TabSwitcherModal(this.app, this, leaves, this.getCurrentLeaf()).open();
  }

  async activateLeaf(leaf) {
    const workspace = this.app.workspace;
    try {
      if (typeof leaf.loadIfDeferred === "function") await leaf.loadIfDeferred();
    } catch (e) { /* older versions have no deferred views */ }
    try {
      if (typeof workspace.revealLeaf === "function") await workspace.revealLeaf(leaf);
    } catch (e) { /* reveal is best effort */ }
    if (typeof workspace.setActiveLeaf === "function") {
      workspace.setActiveLeaf(leaf, { focus: true });
    } else if (typeof leaf.setActive === "function") {
      leaf.setActive();
    }
  }

  openNewTabFallback() {
    const leaf = this.app.workspace.getLeaf("tab");
    this.app.workspace.setActiveLeaf(leaf, { focus: true });
  }

  getCommands() {
    try {
      return this.app.commands.listCommands();
    } catch (e) {
      return [];
    }
  }

  runConfiguredCommand(settingKey, fallbackIds, onMissing) {
    const configured = (this.settings[settingKey] || "").trim();
    const commands = this.getCommands();
    const candidates = [configured, ...fallbackIds].filter(Boolean);
    let commandId = candidates.find(id => commands.some(command => command.id === id));

    // As a compatibility fallback, match the command's visible name.
    if (!commandId) {
      const terms = settingKey === "searchCommand" ? ["search"] : ["new tab"];
      const match = commands.find(command =>
        terms.some(term => (command.name || "").toLowerCase().includes(term))
      );
      if (match) commandId = match.id;
    }

    if (commandId) {
      this.app.commands.executeCommandById(commandId);
      return;
    }

    if (onMissing) {
      onMissing();
      return;
    }

    new obsidian.Notice(
      `Foldable Navigation could not find the ${settingKey === "searchCommand" ? "Search" : "New tab"} command. Set its command ID in the plugin settings.`
    );
  }
};

class FoldableNavigationSettings extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display() {
    const { containerEl } = this;
    containerEl.empty();
    containerEl.createEl("p", {
      text: "Shows a floating navigation bar when the workspace is wide enough. It recreates the controls; it does not force Obsidian's native mobile layout."
    });

    new Setting(containerEl)
      .setName("Enable floating navigation")
      .setDesc("Master switch. You can also toggle this with the command palette.")
      .addToggle(toggle => toggle
        .setValue(this.plugin.settings.enabled)
        .onChange(async value => {
          this.plugin.settings.enabled = value;
          await this.plugin.saveData(this.plugin.settings);
          this.plugin.refresh();
        }));

    new Setting(containerEl)
      .setName("Android only")
      .setDesc("When enabled, the bar appears only in the Android app. Disable for desktop testing.")
      .addToggle(toggle => toggle
        .setValue(this.plugin.settings.androidOnly)
        .onChange(async value => {
          this.plugin.settings.androidOnly = value;
          await this.plugin.saveData(this.plugin.settings);
          this.plugin.refresh();
        }));

    new Setting(containerEl)
      .setName("Minimum workspace width")
      .setDesc("Show the bar at or above this viewport width, in CSS pixels. The default is 700.")
      .addText(text => text
        .setPlaceholder("700")
        .setValue(String(this.plugin.settings.minWidth))
        .onChange(async value => {
          const parsed = Number.parseInt(value, 10);
          if (Number.isFinite(parsed) && parsed >= 320 && parsed <= 3000) {
            this.plugin.settings.minWidth = parsed;
            await this.plugin.saveData(this.plugin.settings);
            this.plugin.refresh();
          }
        }));

    const toggles = [
      ["showBackForward", "Show back and forward buttons"],
      ["showSearch", "Show Search button"],
      ["showNewTab", "Show New Tab button"],
      ["showTabs", "Show Tabs button"],
      ["showMenu", "Show menu button"],
      ["hideWithKeyboard", "Hide when keyboard is open"],
      ["includeSidebarPanes", "Include sidebar panes in tab switcher"],
      ["tabPreviews", "Show tab previews in tab switcher"]
    ];
    for (const [key, label] of toggles) {
      new Setting(containerEl)
        .setName(label)
        .addToggle(toggle => toggle
          .setValue(this.plugin.settings[key])
          .onChange(async value => {
            this.plugin.settings[key] = value;
            await this.plugin.saveData(this.plugin.settings);
            this.plugin.refresh();
          }));
    }

    new Setting(containerEl)
      .setName("Tab preview shows")
      .setDesc("Which part of each note appears on its card in the tab switcher.")
      .addDropdown(dropdown => dropdown
        .addOption("end", "End of the note")
        .addOption("start", "Start of the note")
        .setValue(this.plugin.settings.previewFrom)
        .onChange(async value => {
          this.plugin.settings.previewFrom = value;
          await this.plugin.saveData(this.plugin.settings);
        }));

    new Setting(containerEl).setName("Command IDs").setHeading();
    containerEl.createEl("p", {
      text: "The Tabs button uses the plugin's own tab switcher and needs no command ID. If Search or New Tab does not work in your Obsidian version, enter the command ID used by your installation."
    });
    new Setting(containerEl)
      .setName("Browse command IDs")
      .setDesc("Lists every command installed in this vault, with a filter. Tap an entry to copy its ID.")
      .addButton(button => button
        .setButtonText("Show list")
        .onClick(() => new CommandListModal(this.app, this.plugin.getCommands()).open()));
    const commandSettings = [
      ["searchCommand", "Search command ID"],
      ["newTabCommand", "New Tab command ID"]
    ];
    for (const [key, label] of commandSettings) {
      new Setting(containerEl)
        .setName(label)
        .addText(text => text
          .setValue(this.plugin.settings[key])
          .onChange(async value => {
            this.plugin.settings[key] = value.trim();
            await this.plugin.saveData(this.plugin.settings);
          }));
    }
  }
}

const PREVIEW_WIDTH = 520;
const PREVIEW_MAX_CHARS = 1500;
const PREVIEW_MAX_LINES = 40;

// Turns the start of a note into safe, cheap Markdown for a thumbnail:
// no frontmatter, no embeds of other notes, no remote images, and code
// blocks without a language so plugins such as Dataview don't run queries.
function preparePreviewMarkdown(text, fromEnd) {
  let md = text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "").replace(/\s+$/, "");
  if (fromEnd) {
    const lines = md.split("\n");
    let start = Math.max(0, lines.length - PREVIEW_MAX_LINES);
    while (start < lines.length - 1 && lines.slice(start).join("\n").length > PREVIEW_MAX_CHARS) start++;
    // If the cut lands inside a code block, reopen it so the rest isn't misread.
    const fencesBefore = lines.slice(0, start).filter(l => /^\s*(`{3,}|~{3,})/.test(l)).length;
    md = (fencesBefore % 2 ? "```\n" : "") + lines.slice(start).join("\n");
    md = md.slice(-PREVIEW_MAX_CHARS * 2);
  } else {
    md = md.split("\n").slice(0, PREVIEW_MAX_LINES).join("\n").slice(0, PREVIEW_MAX_CHARS);
  }
  md = md.replace(/!\[\[/g, "[[");
  md = md.replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1");
  md = md.replace(/^(\s*)(`{3,}|~{3,})[^\n`]*$/gm, "$1$2");
  return md;
}

function getLeafFilePath(leaf) {
  try {
    const file = leaf.view && leaf.view.file;
    if (file && file.path) return file.path;
  } catch (e) { /* ignore */ }
  try {
    const state = leaf.getViewState();
    if (state && state.state && typeof state.state.file === "string") return state.state.file;
  } catch (e) { /* ignore */ }
  return null;
}

class TabSwitcherModal extends obsidian.Modal {
  constructor(app, plugin, leaves, currentLeaf) {
    super(app);
    this.plugin = plugin;
    this.leaves = leaves;
    this.currentLeaf = currentLeaf;
  }

  onOpen() {
    this.containerEl.addClass("foldnav-grid-container");
    document.body.classList.add("foldnav-grid-open");
    this.isClosed = false;
    this.component = new obsidian.Component();
    this.component.load();
    this.modalEl.addClass("foldnav-grid-modal");
    this.titleEl.empty();
    this.contentEl.empty();
    // The grid sits inside a scroller and is pushed to the bottom, so a few
    // tabs gather near the bottom bar and leave the empty space at the top.
    this.scrollEl = this.contentEl.createDiv({ cls: "foldnav-grid-scroll" });
    this.gridEl = this.scrollEl.createDiv({ cls: "foldnav-grid" });
    this.buildFooter();
    this.renderGrid();
    if (typeof ResizeObserver === "function") {
      this.resizeObserver = new ResizeObserver(() => this.scalePreviews());
      this.resizeObserver.observe(this.gridEl);
    }
    window.requestAnimationFrame(() => {
      this.scalePreviews();
      const active = this.gridEl.querySelector(".foldnav-grid-card.is-active");
      if (active && typeof active.scrollIntoView === "function") active.scrollIntoView({ block: "center" });
    });
  }

  getTitle(leaf) {
    let title = "";
    try { title = leaf.getDisplayText(); } catch (e) { /* ignore */ }
    if (!title) {
      try { title = leaf.getViewState().type; } catch (e) { /* ignore */ }
    }
    return title || "Untitled";
  }

  buildFooter() {
    const footer = this.contentEl.createDiv({ cls: "foldnav-grid-footer" });

    const newBtn = makeTappable(footer.createDiv({ cls: "foldnav-grid-footer-btn foldnav-grid-new", attr: { "aria-label": "New tab" } }));
    obsidian.setIcon(newBtn, "plus");
    newBtn.addEventListener("click", () => {
      this.close();
      this.plugin.runConfiguredCommand("newTabCommand", ["workspace:new-tab", "app:new-tab", "workspace:new-leaf"],
        () => this.plugin.openNewTabFallback());
    });

    this.countEl = makeTappable(footer.createDiv({ cls: "foldnav-grid-count" }));
    this.countEl.addEventListener("click", evt => this.openCountMenu(evt));

    const done = makeTappable(footer.createDiv({ cls: "foldnav-grid-footer-btn foldnav-grid-done", text: "Done" }));
    done.addEventListener("click", () => this.close());
  }

  updateCount() {
    this.countEl.empty();
    this.countEl.createSpan({ text: `${this.leaves.length} ${this.leaves.length === 1 ? "tab" : "tabs"}` });
    const chevron = this.countEl.createSpan({ cls: "foldnav-grid-chevron" });
    obsidian.setIcon(chevron, "chevron-down");
  }

  openCountMenu(evt) {
    const menu = new obsidian.Menu();
    const others = this.leaves.filter(l => l !== this.currentLeaf);
    menu.addItem(item => item
      .setTitle("Close other tabs")
      .setIcon("x-square")
      .setDisabled(!others.length || !this.currentLeaf)
      .onClick(() => {
        for (const leaf of others) leaf.detach();
        this.leaves = this.leaves.filter(l => !others.includes(l));
        this.renderGrid();
      }));
    menu.addItem(item => item
      .setTitle("Close all tabs")
      .setIcon("x")
      .onClick(() => {
        for (const leaf of this.leaves) leaf.detach();
        this.close();
      }));
    menu.showAtMouseEvent(evt);
  }

  renderGrid() {
    this.gridEl.empty();
    this.updateCount();
    for (const leaf of this.leaves) this.renderCard(leaf);
    window.requestAnimationFrame(() => this.scalePreviews());
  }

  renderCard(leaf) {
    const isActive = leaf === this.currentLeaf;
    const title = this.getTitle(leaf);
    const item = this.gridEl.createDiv({ cls: "foldnav-grid-item" });
    const card = makeTappable(item.createDiv({
      cls: "foldnav-grid-card" + (isActive ? " is-active" : ""),
      attr: { "aria-label": "Switch to " + title }
    }));
    const preview = card.createDiv({ cls: "foldnav-grid-preview is-icon" });
    const icon = preview.createDiv({ cls: "foldnav-grid-icon" });
    try { obsidian.setIcon(icon, leaf.getIcon ? leaf.getIcon() : "file"); } catch (e) { obsidian.setIcon(icon, "file"); }
    if (this.plugin.settings.tabPreviews) this.loadPreview(preview, leaf, title);

    const closeBtn = makeTappable(card.createDiv({ cls: "foldnav-grid-close", attr: { "aria-label": "Close " + title } }));
    obsidian.setIcon(closeBtn, "x");
    closeBtn.addEventListener("click", evt => {
      evt.stopPropagation();
      leaf.detach();
      this.leaves = this.leaves.filter(l => l !== leaf);
      if (!this.leaves.length) {
        this.close();
        return;
      }
      item.remove();
      this.updateCount();
    });

    card.addEventListener("click", async () => {
      this.close();
      await this.plugin.activateLeaf(leaf);
    });

    item.createDiv({ cls: "foldnav-grid-label", text: title });
  }

  // Draws a thumbnail of a Markdown note from its text. Other kinds of tab keep their icon.
  async loadPreview(preview, leaf, title) {
    try {
      const path = getLeafFilePath(leaf);
      if (!path) return;
      const file = this.app.vault.getAbstractFileByPath(path);
      if (!(file instanceof obsidian.TFile) || file.extension !== "md") return;
      const text = await this.app.vault.cachedRead(file);
      if (this.isClosed || !preview.isConnected) return;

      const inner = createDiv({ cls: "foldnav-grid-preview-inner" });
      inner.setAttribute("inert", "");
      inner.setAttribute("aria-hidden", "true");
      inner.createDiv({ cls: "foldnav-preview-title", text: file.basename || title });
      const fromEnd = this.plugin.settings.previewFrom !== "start";
      if (fromEnd) inner.addClass("is-from-end");
      const body = inner.createDiv({ cls: "foldnav-preview-body markdown-rendered" });
      const md = preparePreviewMarkdown(text, fromEnd);
      if (md.trim()) {
        if (typeof obsidian.MarkdownRenderer.render === "function") {
          await obsidian.MarkdownRenderer.render(this.app, md, body, file.path, this.component);
        } else {
          await obsidian.MarkdownRenderer.renderMarkdown(md, body, file.path, this.component);
        }
        body.querySelectorAll("iframe, video, audio, webview, object, embed, script, input, button, textarea, select")
          .forEach(el => el.remove());
      }
      if (this.isClosed || !preview.isConnected) return;
      preview.empty();
      preview.removeClass("is-icon");
      preview.appendChild(inner);
      this.scalePreviews();
    } catch (e) {
      // Keep the icon.
    }
  }

  scalePreviews() {
    if (!this.gridEl) return;
    this.gridEl.querySelectorAll(".foldnav-grid-preview-inner").forEach(inner => {
      const box = inner.parentElement;
      const scale = box.clientWidth / PREVIEW_WIDTH;
      if (!scale) return;
      inner.style.width = PREVIEW_WIDTH + "px";
      inner.style.height = (box.clientHeight / scale) + "px";
      inner.style.transform = `scale(${scale})`;
      // End-of-note previews: show the last lines when the note is longer than the card.
      const body = inner.classList.contains("is-from-end") && inner.querySelector(".foldnav-preview-body");
      if (body) body.scrollTop = body.scrollHeight;
    });
  }

  onClose() {
    this.isClosed = true;
    this.component?.unload();
    document.body.classList.remove("foldnav-grid-open");
    this.resizeObserver?.disconnect();
    this.contentEl.empty();
  }
}

class CommandListModal extends obsidian.Modal {
  constructor(app, commands) {
    super(app);
    this.commands = commands.slice().sort((a, b) => (a.id || "").localeCompare(b.id || ""));
  }

  onOpen() {
    this.modalEl.addClass("foldnav-commands-modal");
    this.titleEl.setText("Command IDs");
    const input = this.contentEl.createEl("input", {
      cls: "foldnav-command-filter",
      attr: { type: "search", placeholder: "Filter, e.g. search or tab" }
    });
    this.listEl = this.contentEl.createDiv({ cls: "foldnav-command-list" });
    input.addEventListener("input", () => this.renderList(input.value));
    this.renderList("");
  }

  renderList(filter) {
    const term = (filter || "").toLowerCase().trim();
    this.listEl.empty();
    const matches = this.commands.filter(c =>
      !term || (c.id || "").toLowerCase().includes(term) || (c.name || "").toLowerCase().includes(term));
    if (!matches.length) {
      this.listEl.createDiv({ cls: "foldnav-command-empty", text: "No matching commands." });
      return;
    }
    for (const command of matches.slice(0, 200)) {
      const row = makeTappable(this.listEl.createDiv({ cls: "foldnav-command-row" }));
      row.createSpan({ cls: "foldnav-command-name", text: command.name || "(unnamed)" });
      row.createSpan({ cls: "foldnav-command-id", text: command.id });
      row.addEventListener("click", async () => {
        try {
          await navigator.clipboard.writeText(command.id);
          new obsidian.Notice("Copied " + command.id);
        } catch (e) {
          new obsidian.Notice(command.id);
        }
      });
    }
  }

  onClose() {
    this.contentEl.empty();
  }
}
