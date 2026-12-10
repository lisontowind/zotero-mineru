var ZoteroMineruFullTextDock = class {
	constructor(fullText) {
		this.fullText = fullText;
		this.windows = new Map();
	}

	start() {
		this.tabObserver = Zotero.Notifier.registerObserver({
			notify: (action, _type, ids) => {
				if (action === "close") {
					for (let state of this.windows.values()) {
						if (state.reader?.active) this.sync(state);
					}
				} else if (action === "select" || action === "load") {
					for (let state of this.windows.values()) {
						if (ids.includes(state.win.Zotero_Tabs?.selectedID)) this.sync(state);
					}
				}
			},
		}, ["tab"], "mineru-full-text-dock");
		for (let win of Zotero.getMainWindows()) this.addToWindow(win);
	}

	stop() {
		if (this.tabObserver) Zotero.Notifier.unregisterObserver(this.tabObserver);
		for (let win of this.windows.keys()) this.removeFromWindow(win);
	}

	addToWindow(win) {
		if (!win || this.windows.has(win)) return this.windows.get(win);
		let doc = win.document;
		let style = doc.createElementNS(this.fullText.htmlNS, "link");
		style.rel = "stylesheet";
		style.href = this.fullText.plugin.rootURI + "full-text.css";
		doc.documentElement.append(style);
		let state = { win, style };
		this.windows.set(win, state);
		state.onUnload = () => this.removeFromWindow(win);
		win.addEventListener("unload", state.onUnload, { once: true });
		if (doc.getElementById("zotero-reader")) {
			this.attachStandalone(state);
			return state;
		}
		let attach = () => {
			let library = doc.getElementById("zotero-item-pane-content");
			let libraryNav = doc.getElementById("zotero-view-item-sidenav");
			let reader = doc.getElementById("zotero-context-pane-deck");
			let readerNav = doc.getElementById("zotero-context-pane-sidenav");
			if (!library || !libraryNav || !reader || !readerNav) return false;
			state.library = this.attach(library, libraryNav, "library", state);
			state.reader = this.attach(reader, readerNav, "reader", state);
			let pane = win.ZoteroPane;
			let itemSelected = pane?.itemSelected;
			if (itemSelected) {
				let dock = this;
				let wrapped = function (...args) {
					let result = itemSelected.apply(this, args);
					try {
						if (dock.windows.has(win) && state.library.active) dock.sync(state);
					} catch (error) {
						Zotero.logError(error);
					}
					return result;
				};
				pane.itemSelected = wrapped;
				state.restoreSelection = () => {
					if (pane.itemSelected === wrapped) pane.itemSelected = itemSelected;
				};
			}
			this.sync(state);
			return true;
		};
		if (!attach()) {
			state.observer = new win.MutationObserver(() => {
				if (attach()) state.observer.disconnect();
			});
			state.observer.observe(doc.documentElement, { childList: true, subtree: true });
		}
		return state;
	}

	removeFromWindow(win) {
		let state = this.windows.get(win);
		if (!state) return;
		this.windows.delete(win);
		state.observer?.disconnect();
		state.restoreSelection?.();
		win.removeEventListener("unload", state.onUnload);
		for (let dock of [state.library, state.reader, state.standalone].filter(Boolean)) {
			this.setActive(dock, false);
			dock.nav.removeEventListener("click", dock.onNativeTab, true);
			dock.nav.removeEventListener("keydown", dock.onNativeTab, true);
			this.fullText.unmount(dock.page);
			dock.page.remove();
			dock.wrapper.remove();
		}
		state.standalone?.host.remove();
		state.style.remove();
	}

	attachStandalone(state) {
		let doc = state.win.document;
		let reader = doc.getElementById("zotero-reader");
		let host = doc.createXULElement("hbox");
		host.className = "mineru-reader-dock";
		let nav = doc.createElementNS(this.fullText.htmlNS, "div");
		nav.className = "mineru-reader-sidenav";
		nav.setAttribute("role", "tablist");
		nav.setAttribute("aria-label", this.fullText.strings.title);
		host.append(nav);
		reader.after(host);
		state.standalone = this.attach(null, nav, "standalone", state);
		this.sync(state);
	}

	attach(deck, nav, kind, state) {
		let doc = state.win.document;
		let host = deck?.parentElement || nav.parentElement;
		let make = name => doc.createElementNS(this.fullText.htmlNS, name);
		let page = make("div");
		page.className = "mineru-full-text-page";
		page.id = "mineru-full-text-page-" + kind;
		page.hidden = true;
		page.setAttribute("role", "tabpanel");
		page.setAttribute("aria-label", this.fullText.strings.title);
		(deck || nav).before(page);
		let wrapper = make("div");
		wrapper.className = "pin-wrapper mineru-full-text-tab-wrapper";
		let button = make("button");
		button.type = "button";
		button.className = "btn mineru-full-text-tab";
		button.title = this.fullText.strings.title;
		button.setAttribute("role", "tab");
		button.setAttribute("aria-label", button.title);
		button.setAttribute("aria-selected", "false");
		button.setAttribute("aria-controls", page.id);
		let image = make("img");
		image.src = this.fullText.plugin.getMenuIconURL();
		image.alt = "";
		button.append(image);
		wrapper.append(button);
		let locate = nav.querySelector('[data-action="locate"]')?.parentElement;
		nav.insertBefore(wrapper, locate?.parentElement === nav ? locate : null);
		let dock = { state, kind, host, nav, page, wrapper, button, active: false };
		button.onclick = () => {
			if (dock.active) this.setActive(dock, false);
			else this.show(dock, this.selectedItem(dock));
		};
		dock.onNativeTab = event => {
			if (!dock.active || (event.type === "click" ? event.button !== 0 : !["Enter", " "].includes(event.key))) return;
			if (event.target.closest?.("[data-pane], .inherit-flex")) this.setActive(dock, false);
		};
		nav.addEventListener("click", dock.onNativeTab, true);
		nav.addEventListener("keydown", dock.onNativeTab, true);
		return dock;
	}

	selectedItem(dock) {
		let win = dock.state.win;
		if (dock.kind === "library") {
			let items = win.ZoteroPane?.getSelectedItems?.() || [];
			return items.length === 1 ? this.fullText.resolveItem(items[0]) : null;
		}
		let tabID = win.Zotero_Tabs?.selectedID;
		let id = dock.kind === "standalone" ? win.reader?.itemID
			: Zotero.Reader?.getByTabID(tabID)?.itemID ?? win.Zotero_Tabs?.getTabInfo?.(tabID)?.data?.itemID;
		let item = id && Zotero.Items.get(id);
		return item?.isPDFAttachment() && !item.deleted ? item : null;
	}

	sync(state) {
		for (let dock of [state.library, state.reader, state.standalone].filter(Boolean)) {
			let item = this.selectedItem(dock);
			if (dock.kind === "reader" && state.win.Zotero_Tabs?.selectedType === "library") continue;
			dock.wrapper.hidden = dock.kind !== "library" && !item;
			if (!dock.active) continue;
			if (dock.kind !== "library" && !item) this.setActive(dock, false);
			else {
				this.setActive(dock, true);
				let view = this.fullText.views.get(dock.page);
				if (view?.item?.id !== item?.id) this.fullText.showItem(dock.page, item);
			}
		}
	}

	open(win, item) {
		if (!win || !item) return;
		let state = this.addToWindow(win);
		let dock = state?.standalone || (win.Zotero_Tabs?.selectedType === "library" ? state?.library : state?.reader);
		if (dock) this.show(dock, item);
	}

	show(dock, item) {
		if (dock.kind !== "library" && !item) return;
		let win = dock.state.win;
		if (dock.kind === "library" && win.ZoteroPane.itemPane?.collapsed) win.ZoteroPane.toggleItemPane();
		if (dock.kind === "reader" && win.ZoteroContextPane?.collapsed) win.ZoteroContextPane.collapsed = false;
		this.setActive(dock, true);
		this.fullText.showItem(dock.page, item);
	}

	setActive(dock, active) {
		let wasActive = dock.active;
		dock.active = active;
		dock.host.toggleAttribute("data-mineru-full-text", active);
		dock.page.hidden = !active;
		dock.button.setAttribute("aria-selected", String(active));
		if (active) {
			for (let tab of dock.nav.querySelectorAll('[role="tab"][aria-selected="true"]:not(.mineru-full-text-tab)')) {
				tab.setAttribute("aria-selected", "false");
			}
		} else if (wasActive && dock.nav.isConnected) {
			dock.nav.render?.();
		}
	}
};
