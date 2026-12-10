var ZoteroMineruFullText = class {
	constructor(plugin) {
		this.plugin = plugin;
		this.views = new Map();
		this.toolbarButtons = new Set();
		this.htmlNS = "http://www.w3.org/1999/xhtml";
		this.strings = plugin.isEnglishLocale() ? {
			title: "MinerU Full Text", parse: "Full Parse", translate: "Translation", summary: "Summary", pdf: "Source PDF",
			shortModes: { parse: "Parse", translate: "Translation", summary: "Summary" },
			parseAction: "Parse PDF", translateAction: "Translate", summaryAction: "Summarize",
			translateAgain: "Translate Again", summaryAgain: "Summarize Again",
			noPDF: "This item has no PDF attachment.", noParse: "There is no saved parse for this PDF.",
			parseFirst: "Parse the PDF to generate this result.", noParent: "Attach the PDF to a literature item to translate or summarize it.",
			noTranslation: "There is no saved translation.", noSummary: "There is no saved summary.",
			partial: "Partial translation.", parentResult: "Saved for the literature item. The source PDF is unknown.",
			loading: "Loading…", working: "Generating…", saved: "Saved.", saving: "Saving…",
			missingFile: "The attachment is unavailable. Check that it is downloaded locally.",
			readError: "The saved result could not be opened.", empty: "The saved result is empty.",
			legacyLayout: "This legacy bilingual file cannot be edited without risking its layout. You can regenerate it as an editable bilingual result.",
			conflict: "The result changed or became unavailable while you were working. Your draft is still here.",
			restoreError: "The save was interrupted and some files could not be restored. Your draft is still here.",
			overwrite: "Replace the saved result with a new result from the current parsed text? Manual edits will be replaced if generation succeeds.",
			discard: "Discard unsaved changes?", readonly: "This result is read-only.",
			edit: "Edit", save: "Save", cancel: "Cancel", sourceColumn: "Source", translationColumn: "Translation",
			formatting: "Formatting", insert: "Insert", undo: "Undo", redo: "Redo", bold: "Bold", italic: "Italic", underline: "Underline",
			strikeThrough: "Strikethrough", insertHorizontalRule: "Horizontal rule", inlineCode: "Inline code", codeBlock: "Code block",
			link: "Link", linkURL: "Link URL", invalidLink: "Enter a valid web, email, or Zotero link.", table: "Insert table",
			insertUnorderedList: "Bulleted list", insertOrderedList: "Numbered list", blockType: "Text style",
			paragraph: "Paragraph", heading: "Heading", quote: "Quote", image: "Image",
			selectItem: "Select an item or PDF to view its full text.",
		} : {
			title: "MinerU 全文", parse: "全文解析", translate: "全文翻译", summary: "全文总结", pdf: "源 PDF",
			shortModes: { parse: "解析", translate: "译文", summary: "总结" },
			parseAction: "解析 PDF", translateAction: "翻译全文", summaryAction: "总结全文",
			translateAgain: "重新翻译", summaryAgain: "重新总结",
			noPDF: "此条目没有 PDF 附件。", noParse: "此 PDF 暂无解析结果。",
			parseFirst: "请先解析 PDF，再生成此结果。", noParent: "将 PDF 归入文献条目后，即可翻译或总结。",
			noTranslation: "暂无翻译结果。", noSummary: "暂无总结结果。",
			partial: "部分译文。", parentResult: "这是文献条目结果，来源 PDF 未知。",
			loading: "正在读取…", working: "正在生成…", saved: "已保存。", saving: "正在保存…",
			missingFile: "附件不可用，请检查是否已下载到本机。",
			readError: "无法打开已保存的结果。", empty: "已保存的结果没有内容。",
			legacyLayout: "无法保真编辑此旧版双栏译文。可以重新翻译，生成可编辑的双栏结果。",
			conflict: "操作期间结果已更改或变得不可用。草稿仍保留在这里。",
			restoreError: "保存中断，部分文件无法恢复。草稿仍保留在这里。",
			overwrite: "用当前解析正文重新生成并覆盖已有结果？生成成功后会替换其中的手动修改。",
			discard: "放弃未保存的修改？", readonly: "此结果为只读。",
			edit: "编辑", save: "保存", cancel: "取消", sourceColumn: "原文", translationColumn: "译文",
			formatting: "格式", insert: "插入", undo: "撤销", redo: "重做", bold: "加粗", italic: "斜体", underline: "下划线",
			strikeThrough: "删除线", insertHorizontalRule: "分割线", inlineCode: "行内代码", codeBlock: "代码块",
			link: "链接", linkURL: "链接地址", invalidLink: "请输入有效的网址、邮箱链接或 Zotero 链接。", table: "插入表格",
			insertUnorderedList: "项目列表", insertOrderedList: "编号列表", blockType: "段落样式",
			paragraph: "正文", heading: "标题", quote: "引用", image: "图片",
			selectItem: "请选择一个条目或 PDF 查看全文。",
		};
		this.results = new ZoteroMineruFullTextResults(plugin, this.strings);
		this.dock = new ZoteroMineruFullTextDock(this);
	}

	start() {
		this.dock.start();
		this.readerMenuID = Zotero.MenuManager?.registerMenu({
			menuID: "mineru-full-text-1", pluginID: this.plugin.id, target: "reader/menubar/view",
			menus: [{
				menuType: "menuitem", l10nID: "zotero-mineru-full-text-menu",
				icon: this.plugin.getMenuIconURL(),
				onShowing: (_event, context) => {
					let menu = context.menuElem;
					menu?.ownerDocument.defaultView.MozXULElement?.insertFTLIfNeeded?.("zotero-mineru.ftl");
					menu?.setAttribute("label", this.strings.title);
					context.setEnabled(!!this.getReaderMenuItem(context));
				},
				onCommand: (_event, context) => {
					this.dock.open(context.menuElem?.ownerDocument.defaultView, this.getReaderMenuItem(context));
				},
			}],
		});
		this.onReaderToolbar = ({ reader, doc, append }) => {
			if (reader.type !== "pdf" || !reader.itemID || doc.getElementById("mineru-full-text-button")) return;
			if (reader._window?.document.getElementById("zotero-reader")) this.dock.addToWindow(reader._window);
			let button = doc.createElement("button");
			button.id = "mineru-full-text-button";
			button.className = "toolbar-button";
			button.type = "button";
			button.textContent = "MinerU";
			button.style.width = "auto";
			button.style.paddingInline = "8px";
			button.title = this.strings.title;
			button.setAttribute("aria-label", this.strings.title);
			button.addEventListener("click", () => this.dock.open(reader._window, Zotero.Items.get(reader.itemID)));
			for (let previous of this.toolbarButtons) {
				if (!previous.isConnected) this.toolbarButtons.delete(previous);
			}
			this.toolbarButtons.add(button);
			append(button);
		};
		Zotero.Reader?.registerEventListener("renderToolbar", this.onReaderToolbar, this.plugin.id);
		this.observerID = Zotero.Notifier.registerObserver({
			notify: (_event, _type, ids, extraData) => this.refreshVisible(view => ids.some(id => {
				let parentID = extraData?.[id]?.parentID ?? Zotero.Items.get(id)?.parentItemID;
				return view.relatedIDs?.has(id) || (parentID && parentID === view.parentID);
			})),
		}, ["item"], "mineru-full-text");
	}

	stop() {
		if (this.observerID) Zotero.Notifier.unregisterObserver(this.observerID);
		if (this.readerMenuID) Zotero.MenuManager.unregisterMenu(this.readerMenuID);
		Zotero.Reader?.unregisterEventListener("renderToolbar", this.onReaderToolbar);
		for (let button of this.toolbarButtons) button.remove();
		this.toolbarButtons.clear();
		this.dock.stop();
	}

	getReaderMenuItem({ items }) {
		let item = items?.length === 1 ? this.resolveItem(items[0]) : null;
		return item?.isPDFAttachment() ? item : null;
	}

	resolveItem(item) {
		if (!item || item.deleted) return null;
		if (item.isRegularItem() || item.isPDFAttachment() || this.plugin.isMineruParseMarkdownAttachment(item)) return item;
		let parent = item.parentItemID && Zotero.Items.get(item.parentItemID);
		return parent?.isRegularItem() && !parent.deleted ? parent : null;
	}

	showItem(body, item) {
		if (!this.views.has(body)) this.mount(body);
		let view = this.views.get(body);
		if (view.item?.id !== item?.id) {
			view.item = item;
			view.pdfID = null;
			view.relatedIDs = null;
			view.parentID = null;
			this.setDraftVisibility(view, null);
		}
		view.title.textContent = item?.getField("title") || this.strings.title;
		view.title.title = view.title.textContent;
		view.nav.hidden = !item;
		void this.refresh(view);
	}

	unmount(body) {
		let view = this.views.get(body);
		if (view) {
			view.request++;
		}
		this.views.delete(body);
	}

	mount(body) {
		let doc = body.ownerDocument;
		let make = (tag, text = "") => {
			let el = doc.createElementNS(this.htmlNS, tag);
			el.textContent = text;
			if (tag === "button") el.type = "button";
			return el;
		};
		let container = make("div");
		container.className = "mineru-full-text";
		let view = { body, make, mode: "parse", request: 0, drafts: new Map() };
		let header = make("header");
		let title = make("h1");
		header.append(title);
		let nav = make("nav");
		nav.setAttribute("aria-label", this.strings.title);
		for (let mode of ["parse", "translate", "summary"]) {
			let button = make("button", this.strings.shortModes[mode]);
			button.title = this.strings[mode];
			button.setAttribute("aria-label", button.title);
			button.setAttribute("aria-pressed", String(mode === view.mode));
			button.onclick = () => {
				if (mode === view.mode) return;
				nav.querySelector('[aria-pressed="true"]').setAttribute("aria-pressed", "false");
				button.setAttribute("aria-pressed", "true");
				view.mode = mode;
				this.setDraftVisibility(view, null);
				void this.refresh(view);
			};
			nav.append(button);
		}
		let pdf = make("select");
		pdf.setAttribute("aria-label", this.strings.pdf);
		pdf.hidden = true;
		pdf.onchange = () => {
			view.pdfID = Number(pdf.value);
			this.setDraftVisibility(view, null);
			void this.refresh(view);
		};
		let status = make("p");
		status.setAttribute("role", "status");
		let actions = make("div");
		actions.className = "mineru-actions";
		let controls = make("div");
		controls.className = "mineru-controls";
		controls.append(nav, actions);
		let formatting = make("div");
		formatting.className = "mineru-formatting";
		formatting.hidden = true;
		let preview = make("div");
		preview.className = "mineru-preview";
		preview.tabIndex = 0;
		preview.hidden = true;
		let drafts = make("div");
		drafts.className = "mineru-drafts";
		header.append(controls, pdf, status, formatting);
		let content = make("div");
		content.className = "mineru-document";
		content.append(drafts, preview);
		container.append(header, content);
		container.addEventListener("keydown", event => {
			if (view.draft?.rich && view.saveAction?.isConnected && !event.altKey && !event.shiftKey &&
				(event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
				event.preventDefault();
				event.stopPropagation();
				view.saveAction.click();
			}
		});
		body.replaceChildren(container);
		Object.assign(view, { title, nav, pdf, status, actions, formatting, preview, draftContainer: drafts, documentBody: content });
		this.views.set(body, view);
		return view;
	}

	onTaskChange(keys) {
		let ids = keys.map(key => Number(key.split(":")[1]));
		this.refreshVisible(view => ids.some(id => view.relatedIDs?.has(id)));
	}

	refreshVisible(matches) {
		for (let view of this.views.values()) {
			if (!view.draft && view.body.isConnected && view.body.getClientRects().length && matches(view)) void this.refresh(view);
		}
	}

	setDraftVisibility(view, draft) {
		view.draft = draft;
		for (let entry of view.drafts.values()) entry.element.hidden = entry !== draft;
		let toolbar = draft?.rich?.toolbar || null;
		if (view.formatting.firstElementChild !== toolbar) {
			view.formatting.replaceChildren(...(toolbar ? [toolbar] : []));
		}
		view.formatting.hidden = !toolbar;
	}

	addAction(view, label, run, { icon, primary } = {}) {
		let button = view.make("button", icon ? "" : label);
		if (icon) {
			button.className = "mineru-icon-action";
			button.title = label;
			button.setAttribute("aria-label", label);
			let image = view.make("img");
			image.src = icon;
			image.alt = "";
			button.append(image);
		}
		if (primary) button.classList.add("mineru-primary-action");
		button.onclick = run;
		view.actions.append(button);
		return button;
	}

	async refresh(view, message = "") {
		if (!view) return;
		let request = ++view.request;
		let { item, mode, status, preview, pdf, make } = view;
		let win = view.body.ownerDocument.defaultView;
		let strings = this.strings;
		view.actions.replaceChildren();
		preview.hidden = true;
		preview.replaceChildren();
		preview.setAttribute("aria-label", strings[mode]);
		if (!item || item.deleted) {
			pdf.hidden = true;
			this.setDraftVisibility(view, null);
			status.textContent = strings.selectItem;
			return;
		}
		try {
			let results = this.results.getResults(item, view.pdfID);
			let { parent, parse, pdfs } = results;
			let sourcePDF = results.pdf;
			view.relatedIDs = results.relatedIDs;
			view.parentID = parent?.id;
			pdf.hidden = !item.isRegularItem() || pdfs.length < 2;
			if (!pdf.hidden) {
				pdf.replaceChildren(...pdfs.map(attachment => {
					let option = make("option", attachment.getField("title") || this.plugin.getItemFileStem(attachment));
					option.value = String(attachment.id);
					return option;
				}));
				pdf.value = String(sourcePDF?.id);
				// Bind the selection once so a job finishing cannot switch the selected PDF.
				view.pdfID = sourcePDF?.id;
			}
			let { item: result, parentOnly } = results[mode];
			let draft = result && view.drafts.get(result.id);
			if (!draft && view.drafts.size) {
				draft = [...view.drafts.values()].find(entry => entry.selectedID === item.id &&
					entry.pdfID === sourcePDF?.id && entry.mode === mode);
			}
			this.setDraftVisibility(view, draft);
			if (draft) {
				this.showDraftActions(view, draft);
				return;
			}
			let pending = this.plugin.activeTaskKeys.has(mode === "parse" ? `parse:${sourcePDF?.id}` : `${mode}:${parent?.id}`);
			let run = (label, handler, options) => {
				let button = this.addAction(view, label, async () => {
					button.disabled = true;
					try { await handler(); }
					catch (error) {
						Zotero.logError(error);
						if (view.request === request) status.textContent = error.message || strings.readError;
					} finally {
						if (view.request === request) button.disabled = false;
					}
				}, options);
			};
			let canGenerate = !pending && (mode === "parse" ? sourcePDF && this.results.canEdit(sourcePDF)
				: parent && parse.item && (mode === "summary" ? Zotero.Libraries.get(parent.libraryID)?.editable : this.results.canEdit(parse.item)));
			if (!result) {
				status.textContent = pending ? strings.working : mode === "parse" ? (sourcePDF ? strings.noParse : strings.noPDF)
					: !parent ? strings.noParent : !parse.item ? strings.parseFirst : mode === "translate" ? strings.noTranslation : strings.noSummary;
				if (canGenerate) run(strings[mode + "Action"], () => this.generate(win, mode, results));
				return;
			}
			status.textContent = pending ? strings.working : strings.loading;
			let state = await this.results.read(result, mode, win);
			let html = await this.results.preview(state);
			if (request !== view.request) return;
			this.display(view, html, state.path, mode === "summary" ? result : null);
			status.textContent = [message, pending && strings.working, parentOnly && strings.parentResult,
				mode === "translate" && results.partial && strings.partial, preview.hidden && strings.empty,
				!this.results.canEdit(result) && strings.readonly].filter(Boolean).join(" ");
			if (this.results.canEdit(result) && !pending) {
				run(strings.edit, () => this.beginEdit(view, result, state, parse.item, sourcePDF, request));
				if (mode !== "parse" && canGenerate) {
					run(strings[mode + "Again"], () => this.generate(win, mode, results, state),
						{ icon: "chrome://zotero/skin/16/universal/refresh.svg" });
				}
			}
		} catch (error) {
			if (request !== view.request) return;
			Zotero.logError(error);
			status.textContent = `${strings.readError} ${error.message || ""}`.trim();
		}
	}

	async generate(win, mode, results, state) {
		if (mode === "parse") return this.plugin.handleParseCommand({ window: win, selectedItems: [results.pdf] });
		let result = results[mode].item;
		let task = { parentItem: results.parent, mineruSource: results.parse.item };
		if (result && !this.plugin.showConfirm(win, this.strings.title, this.strings.overwrite)) return;
		if (result && mode === "summary") {
			task.saveResult = ({ summaryText, sourceAttachment }) => {
				let title = result.getNoteTitle() || result.getField("title");
				let html = this.plugin.ensureNoteTitleInHTML(this.plugin.convertMarkdownToBasicHTML(summaryText), title);
				return this.results.saveNote(result, state.html, html, sourceAttachment);
			};
		}
		if (result && mode === "translate") {
			task.outputSettings = {
				outputFormat: state.dom ? "html" : "md",
				translationMode: state.bilingual ? "bilingual" : "translation",
			};
			task.saveResult = data => this.results.replaceTranslation(result, state, data);
		}
		let handler = mode === "summary" ? "handleSummaryCommand" : "handleTranslateCommand";
		return this.plugin[handler]({ window: win, task });
	}

	makeDraft(view, result, state, sourcePDF) {
		return {
			item: result, state, selectedID: view.item.id, pdfID: sourcePDF?.id,
			mode: view.mode, dirty: false, element: view.make("div"),
		};
	}

	mountMarkdownEditor(view, draft) {
		let doc = view.body.ownerDocument;
		let strings = this.strings;
		let element = draft.element;
		let render = (markdown, path, editing) => {
			let html;
			try {
				html = this.plugin.renderDocumentBody(markdown, { editable: editing });
			} catch (error) {
				this.plugin.log(`Using basic markup in the full-text editor: ${error}`);
				html = this.plugin.renderHTMLMath(this.plugin.convertMarkdownToBasicHTML(markdown), { preserveMathSource: editing });
			}
			return this.documentFragment(doc, html, path, { editing });
		};
		draft.rich = new ZoteroMineruFullTextEditor(view, this.plugin, strings, render,
			html => this.documentFragment(doc, html, null, { clipboard: true }));
		element.className = "mineru-rich-draft";
		element.addEventListener("input", () => { draft.dirty = true; });
		if (draft.mode === "summary") {
			draft.rich.mountNote(element, draft.state.html, (html, editing) =>
				this.noteFragment(doc, html, draft.item, { editing, saving: !editing }));
		} else {
			draft.rich.mount(element, draft.state, draft.pairs, draft.mode);
		}
		view.draftContainer.append(element);
	}

	async beginEdit(view, result, state, sourceItem, sourcePDF, request) {
		let doc = view.body.ownerDocument;
		let draft = this.makeDraft(view, result, state, sourcePDF);
		draft.pairs = state.bilingual ? await this.results.editablePairs(state, sourceItem, doc.defaultView) : null;
		if (request !== view.request) return;
		if (view.mode !== "summary" && typeof state.markdown !== "string") throw new Error(this.strings.readError);
		this.mountMarkdownEditor(view, draft);
		view.documentBody.scrollTop = 0;
		view.drafts.set(result.id, draft);
		this.setDraftVisibility(view, draft);
		this.showDraftActions(view, draft);
		draft.rich.focus();
	}

	showDraftActions(view, draft) {
		let strings = this.strings;
		let win = view.body.ownerDocument.defaultView;
		let { state, item, mode } = draft;
		view.actions.replaceChildren();
		view.preview.hidden = true;
		draft.element.hidden = false;
		view.status.textContent = draft.error || "";
		this.addAction(view, strings.cancel, () => {
			if (draft.dirty && !this.plugin.showConfirm(win, strings.title, strings.discard)) return;
			this.closeDraft(view, draft);
		});
		view.saveAction = this.addAction(view, strings.save, async () => {
			draft.saving = true;
			draft.element.inert = true;
			view.status.textContent = strings.saving;
			for (let button of view.actions.children) button.disabled = true;
			try {
				if (mode === "summary") {
					let html = draft.rich.noteHTML();
					if (html !== state.html) await this.results.saveNote(item, state.html, html);
				} else {
					let { markdown, pairs } = await draft.rich.value(state, draft.pairs);
					if (markdown !== state.markdown || pairs !== (draft.pairs ?? undefined)) {
						await this.results.saveDocument(item, mode, state, markdown, pairs);
					}
				}
				this.closeDraft(view, draft, strings.saved);
			} catch (error) {
				draft.error = error.message || String(error);
				Zotero.logError(error);
				if (view.draft === draft) view.status.textContent = draft.error;
			} finally {
				draft.saving = false;
				draft.element.inert = false;
				if (view.draft === draft) for (let button of view.actions.children) button.disabled = false;
			}
		}, { primary: true });
		if (draft.rich) view.saveAction.title = `${strings.save} (${Zotero.isMac ? "⌘" : "Ctrl+"}S)`;
		if (draft.saving) for (let button of view.actions.children) button.disabled = true;
	}

	closeDraft(view, draft, message) {
		view.drafts.delete(draft.item.id);
		draft.element.remove();
		if (view.draft !== draft) return;
		this.setDraftVisibility(view, null);
		void this.refresh(view, message);
	}

	display(view, html, path, note) {
		let doc = view.body.ownerDocument;
		let fragment = note ? this.noteFragment(doc, html, note) : this.documentFragment(doc, html, path);
		for (let pair of fragment.querySelectorAll(".bilingual > .pair")) {
			if (pair.children.length !== 2) continue;
			let labels = [this.strings.sourceColumn, this.strings.translationColumn];
			for (let [index, column] of [...pair.children].entries()) {
				let label = view.make("div", labels[index]);
				label.className = "mineru-pair-label";
				column.prepend(label);
			}
		}
		view.preview.replaceChildren(fragment);
		view.preview.hidden = !view.preview.firstElementChild && !view.preview.textContent.trim();
		view.documentBody.scrollTo(0, 0);
	}

	noteFragment(doc, html, note, { editing = false, saving = false } = {}) {
		if (!saving) html = this.plugin.renderHTMLMath(html, { preserveMathSource: editing });
		return this.documentFragment(doc, html, null, { editing, note, saving });
	}

	documentFragment(doc, html, path, { editing = false, clipboard = false, note = null, saving = false } = {}) {
		let template = doc.implementation.createHTMLDocument("").createElement("template");
		template.innerHTML = html;
		let elements = new Set("article aside blockquote br caption code col colgroup dd div dl dt em figcaption figure h1 h2 h3 h4 h5 h6 hr i img li ol p pre s section small span strong sub sup table tbody td th thead tfoot tr u ul b a".split(" "));
		let unsafeElements = new Set(["head", "script", "style", "object", "embed", "iframe", "template", "form",
			"input", "textarea", "button", "select", "audio", "video"]);
		let mathNS = "http://www.w3.org/1998/Math/MathML";
		let mathElements = new Set("math mrow mi mn mo mtext ms mspace mfrac msqrt mroot mstyle mphantom mpadded munder mover munderover msub msup msubsup mmultiscripts mprescripts none mtable mtr mtd menclose".split(" "));
		let mathAttributes = new Set("accent accentunder columnalign columnlines columnspacing display displaystyle fence form height lspace mathsize mathvariant maxsize minsize movablelimits notation rowalign rowlines rowspacing rspace scriptlevel separator stretchy symmetric voffset width".split(" "));
		let copy = (node, parent) => {
			if (node.nodeType === 3) {
				parent.append(doc.createTextNode(node.data));
				return;
			}
			let name = node.localName;
			let math = node.namespaceURI === mathNS;
			if ((clipboard && node.namespaceURI !== this.htmlNS) || ((clipboard || note) && unsafeElements.has(name))) return;
			if (name === "strike" || name === "del") name = "s";
			if (clipboard && name === "font") name = "span";
			if (math && name === "semantics") {
				for (let child of node.childNodes) copy(child, parent);
				return;
			}
			if (math ? !mathElements.has(name) : node.namespaceURI !== this.htmlNS ||
				(!elements.has(name) && !(note && name === "mark"))) {
				if ((clipboard || note) && node.namespaceURI === this.htmlNS) {
					for (let child of node.childNodes) copy(child, parent);
				}
				return;
			}
			if (note && saving && node.hasAttribute("data-mineru-math")) {
				let source = node.getAttribute("data-mineru-math");
				let formula = doc.createElementNS(this.htmlNS, source.startsWith("$$") ? "pre" : "span");
				formula.className = "math";
				formula.textContent = source;
				parent.append(formula);
				return;
			}
			let element = doc.createElementNS(node.namespaceURI, name);
			if (editing && (name === "div" || name === "span") && node.hasAttribute("data-mineru-math")) {
				element.dataset.mineruMath = node.getAttribute("data-mineru-math");
				element.contentEditable = "false";
			}
			if (name === "img") {
				let src = (note && saving && node.getAttribute("data-mineru-src")) || node.getAttribute("src") || "";
				let alt = node.getAttribute("alt") || "";
				let safe = this.plugin.isSafeDocumentURL(src, true);
				let key = note && node.getAttribute("data-attachment-key");
				let imageURL = "";
				if (safe && path && /^images\/[^:/?#]+\.(?:png|jpe?g|gif|webp|bmp|tiff?|svg)$/i.test(src)) {
					let localImage = this.plugin.resolveStoredAttachmentImagePath(path, src);
					if (localImage) imageURL = Services.io.newFileURI(Zotero.File.pathToFile(localImage)).spec;
				} else if (safe && (clipboard ? /^data:image\/(?:png|jpe?g|gif|webp|bmp);base64,/i : /^data:image\//i).test(src)) {
					imageURL = src;
				}
				if (key && /^[A-Z0-9]{8}$/.test(key)) {
					element.setAttribute("data-attachment-key", key);
					if (!saving) {
						let attachment = Zotero.Items.getByLibraryAndKey(note.libraryID, key);
						let file = attachment?.isAttachment() && attachment.parentItemID === note.id && attachment.getFilePath();
						if (file) imageURL = Services.io.newFileURI(Zotero.File.pathToFile(file)).spec;
					} else {
						imageURL = "";
					}
				} else if (note && saving && safe && /^https?:\/\//i.test(src)) {
					imageURL = src;
				}
				if (editing && (safe || key) && !src.startsWith("zotero-mineru-image:")) {
					element.dataset.mineruSrc = src;
					if (node.hasAttribute("data-mineru-image")) element.dataset.mineruImage = node.getAttribute("data-mineru-image");
					element.contentEditable = "false";
					element.draggable = false;
				} else if (!imageURL && !element.hasAttribute("data-attachment-key")) {
					if (alt) parent.append(doc.createTextNode(alt));
					return;
				}
				if (imageURL) element.setAttribute("src", imageURL);
				if (clipboard && imageURL) element.dataset.mineruSrc = imageURL;
				element.setAttribute("alt", alt || (imageURL ? "" : this.strings.image));
				if (!saving) element.loading = "lazy";
			}
			if (name === "a") {
				let href = node.getAttribute("href") || "";
				let external = /^(https?:\/\/|mailto:|zotero:\/\/)/i.test(href);
				if (this.plugin.isSafeDocumentURL(href) && (editing || external)) {
					element.setAttribute("href", href);
					if (!clipboard) {
						element.onclick = event => {
							event.preventDefault();
							if (!editing) Zotero.launchURL(href);
						};
					}
				}
			}
			for (let { name: attr, value } of node.attributes) {
				if ((math && mathAttributes.has(attr)) ||
					((name === "td" || name === "th") && (
						(/^(colspan|rowspan)$/.test(attr) && /^\d{1,3}$/.test(value)) ||
						(attr === "align" && /^(left|center|right)$/i.test(value)) ||
						(attr === "scope" && /^(row|col|rowgroup|colgroup)$/.test(value)))) ||
					(name === "code" && attr === "class" && /^language-[\w-]+$/.test(value))) {
					element.setAttribute(attr, value);
				}
			}
			if (!clipboard) {
				for (let className of ["bilingual", "pair", "column-label"]) {
					if (node.classList.contains(className)) element.classList.add(className);
				}
			}
			if (note) this.copyNoteAttributes(node, element);
			let content = element;
			if (clipboard && (name === "span" || name === "p" || name === "div")) {
				let style = node.style;
				let decoration = style.textDecorationLine;
				let marks = [
					[/^(?:bold|[6-9]00)$/.test(style.fontWeight), "strong"],
					[/^(?:italic|oblique)/.test(style.fontStyle), "em"],
					[/\bunderline\b/.test(decoration), "u"],
					[/\bline-through\b/.test(decoration), "s"],
				];
				for (let [active, tag] of marks) {
					if (!active) continue;
					let mark = doc.createElementNS(this.htmlNS, tag);
					content.append(mark);
					content = mark;
				}
			}
			for (let child of node.childNodes) copy(child, content);
			parent.append(element);
		};
		let fragment = doc.createDocumentFragment();
		for (let child of template.content.childNodes) copy(child, fragment);
		return fragment;
	}

	copyNoteAttributes(node, element) {
		let name = element.localName;
		if (name === "div" && node.classList.contains("zotero-note")) {
			let version = [...node.classList].find(label => /^znv\d+$/.test(label));
			if (version) element.classList.add("zotero-note", version);
		}
		for (let classname of ["citation", "citation-item", "highlight", "underline", "math"]) {
			if (node.classList.contains(classname)) element.classList.add(classname);
		}
		let attributes = ({
			div: ["data-schema-version", "data-citation-items", "data-annotation"],
			span: ["data-citation", "data-annotation", "data-latex"],
			img: ["data-annotation", "width", "height"],
			ol: ["start"],
		})[name] || [];
		for (let attr of attributes) {
			let value = node.getAttribute(attr);
			if (value !== null && (!/^(width|height|start)$/.test(attr) || /^\d{1,5}$/.test(value))) {
				element.setAttribute(attr, value);
			}
		}
		if (!node.style || !element.style) return;
		for (let attr of ["color", "backgroundColor", "textAlign", "textDecorationLine", "fontStyle", "fontWeight"]) {
			let value = node.style[attr];
			if (value && !/\b(?:url|var|env|attr)\(/i.test(value)) element.style[attr] = value;
		}
	}
};
