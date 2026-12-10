var ZoteroMineruFullTextEditor = class {
	constructor(view, plugin, strings, render, clipboardFragment) {
		this.view = view;
		this.plugin = plugin;
		this.strings = strings;
		this.render = render;
		this.clipboardFragment = clipboardFragment;
		this.doc = view.body.ownerDocument;
	}

	mount(element, state, pairs, mode) {
		let { make } = this.view;
		let path = state.markdownPath || state.path;
		this.createToolbar();
		if (!pairs) {
			let entry = this.editable(state.markdown, path, this.strings[mode]);
			element.append(entry.element);
			this.entries = [entry];
			return;
		}
		let grid = make("div");
		grid.className = "bilingual";
		this.entries = pairs.map((pair, index) => {
			let row = make("section");
			row.className = "pair";
			let source = make("div");
			source.className = "mineru-source-column";
			source.append(this.render(pair.source, path, false));
			let entry = this.editable(pair.translated, path, `${this.strings.translationColumn} ${index + 1}`);
			for (let [label, content] of [[this.strings.sourceColumn, source], [this.strings.translationColumn, entry.element]]) {
				let column = make("div");
				let heading = make("div", label);
				heading.className = "mineru-pair-label";
				column.append(heading, content);
				row.append(column);
			}
			grid.append(row);
			return entry;
		});
		element.append(grid);
	}

	mountNote(element, html, renderNote) {
		this.createToolbar();
		let area = this.createEditable(this.strings.summary);
		let body = renderNote(html, true);
		let wrappers = [];
		while (body.childElementCount === 1 && body.firstElementChild.matches("div[data-schema-version], div.zotero-note") &&
			![...body.childNodes].some(node => node.nodeType === 3 && node.textContent.trim())) {
			body = body.firstElementChild;
			wrappers.push(body.cloneNode(false));
		}
		area.append(...body.childNodes);
		if (!area.firstChild) area.append(this.view.make("p"));
		this.note = { html, baseline: area.innerHTML, renderNote, area, wrappers };
		this.entries = [{ element: area }];
		element.append(area);
	}

	noteHTML() {
		let { html, baseline, renderNote, area, wrappers } = this.note;
		if (area.innerHTML === baseline) return html;
		let content = renderNote(area.innerHTML, false);
		if (!content.hasChildNodes()) content.append(this.view.make("p"));
		for (let outer of [...wrappers].reverse()) {
			let wrapper = outer.cloneNode(false);
			wrapper.append(content);
			content = wrapper;
		}
		let serialized = this.view.make("div");
		serialized.append(content);
		return serialized.innerHTML;
	}

	createToolbar() {
		let { make } = this.view;
		let toolbar = make("div");
		toolbar.className = "mineru-editor-tools";
		toolbar.setAttribute("role", "toolbar");
		toolbar.setAttribute("aria-label", this.strings.formatting);
		this.toolbar = toolbar;
		let blockType = make("select");
		blockType.className = "mineru-text-style";
		blockType.setAttribute("aria-label", this.strings.blockType);
		blockType.title = this.strings.blockType;
		let headingOptions = Array.from({ length: 6 }, (_, i) => [`h${i + 1}`, `H${i + 1} · ${this.strings.heading} ${i + 1}`]);
		for (let [tag, label] of [["p", this.strings.paragraph], ...headingOptions,
			["blockquote", this.strings.quote], ["pre", this.strings.codeBlock]]) {
			let option = make("option", label);
			option.value = tag;
			blockType.append(option);
		}
		blockType.onpointerdown = () => { if (this.active) this.rememberSelection(this.active); };
		blockType.onchange = () => this.apply("formatBlock", blockType.value);
		this.blockType = blockType;
		this.formatButtons = new Map();
		let shortcut = Zotero.isMac ? "⌘" : "Ctrl+";
		let tool = (command, symbol, { toggle = false, key, showLabel = false } = {}) => {
			let button = make("button");
			let icon = make("span", symbol);
			icon.className = "mineru-tool-icon";
			icon.setAttribute("aria-hidden", "true");
			button.append(icon);
			button.className = "mineru-format-" + command;
			button.title = this.strings[command] + (key ? ` (${shortcut}${key})` : "");
			button.setAttribute("aria-label", this.strings[command]);
			if (showLabel) button.append(make("span", this.strings[command]));
			button.onpointerdown = event => {
				if (this.active) this.rememberSelection(this.active);
				event.preventDefault();
			};
			button.onclick = () => this.runTool(command);
			if (toggle) {
				button.setAttribute("aria-pressed", "false");
				this.formatButtons.set(command, button);
			}
			return button;
		};
		let group = (...buttons) => {
			let element = make("div");
			element.className = "mineru-format-group";
			element.append(...buttons);
			return element;
		};
		toolbar.append(
			group(tool("undo", "↶", { key: "Z" }), tool("redo", "↷", { key: "Shift+Z" })),
			group(blockType),
			group(tool("bold", "B", { toggle: true, key: "B" }), tool("italic", "I", { toggle: true, key: "I" }),
				tool("underline", "U", { toggle: true, key: "U" }), tool("strikeThrough", "S", { toggle: true })),
			group(tool("insertUnorderedList", "•≡", { toggle: true }), tool("insertOrderedList", "1≡", { toggle: true }))
		);
		let insert = make("details");
		insert.className = "mineru-insert-tools";
		let summary = make("summary", this.strings.insert);
		summary.onpointerdown = () => { if (this.active) this.rememberSelection(this.active); };
		let commands = make("div");
		commands.className = "mineru-insert-menu";
		for (let [command, symbol] of [
			["link", "↗"], ["table", "▦"], ["quote", "❝"], ["inlineCode", "‹/›"],
			["codeBlock", "{ }"], ["insertHorizontalRule", "―"],
		]) {
			let button = tool(command, symbol, { showLabel: true });
			button.onclick = () => {
				insert.open = false;
				this.runTool(command);
			};
			commands.append(button);
		}
		insert.append(summary, commands);
		insert.onfocusout = event => {
			if (event.relatedTarget && !insert.contains(event.relatedTarget)) insert.open = false;
		};
		insert.onkeydown = event => {
			if (event.key === "Escape" && insert.open) {
				insert.open = false;
				summary.focus();
				event.stopPropagation();
			}
		};
		toolbar.append(insert);
	}

	createEditable(label) {
		let { make } = this.view;
		let area = make("div");
		area.className = "mineru-editor";
		area.contentEditable = "true";
		area.setAttribute("role", "textbox");
		area.setAttribute("aria-multiline", "true");
		area.setAttribute("aria-label", label);
		area.addEventListener("focus", () => this.rememberSelection(area));
		area.addEventListener("focusout", () => this.rememberSelection(area));
		area.addEventListener("input", () => this.rememberSelection(area));
		area.addEventListener("pointerup", () => this.rememberSelection(area));
		area.addEventListener("keyup", () => this.rememberSelection(area));
		let plainPasteUntil = 0;
		area.addEventListener("keydown", event => {
			if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "v") {
				plainPasteUntil = event.shiftKey ? Date.now() + 1000 : 0;
			}
		});
		area.addEventListener("paste", event => {
			this.paste(area, event, Date.now() < plainPasteUntil);
			plainPasteUntil = 0;
		});
		area.addEventListener("drop", event => event.preventDefault());
		area.addEventListener("click", event => {
			if (event.target.closest("a")) event.preventDefault();
		});
		return area;
	}

	editable(markdown, path, label) {
		let { make } = this.view;
		let area = this.createEditable(label);
		let normalized = markdown.replace(/\r\n?/g, "\n");
		let end = 0;
		let blocks = this.plugin.splitTranslationBlocks(normalized).map((text, index) => {
			let start = normalized.indexOf(text, end);
			if (start < end) throw new Error(this.strings.readError);
			let before = normalized.slice(end, start);
			end = start + text.length;
			let block = make("div");
			block.dataset.mineruBlock = String(index);
			block.append(this.render(text, path, true));
			area.append(block);
			return { text, before, html: block.innerHTML };
		});
		if (!blocks.length) area.append(make("p"));
		return { element: area, markdown, blocks, suffix: normalized.slice(end), html: area.innerHTML };
	}

	rememberSelection(area) {
		this.active = area;
		let selection = this.doc.defaultView.getSelection();
		if (selection.rangeCount && area.contains(selection.getRangeAt(0).commonAncestorContainer)) {
			this.range = selection.getRangeAt(0).cloneRange();
			if (this.doc.activeElement === area) {
				let node = selection.focusNode;
				let element = node?.nodeType === 1 ? node : node?.parentElement;
				let block = element?.closest("h1,h2,h3,h4,h5,h6,blockquote,pre");
				this.blockType.value = block && area.contains(block) ? block.localName : "p";
				for (let [key, button] of this.formatButtons) {
					button.setAttribute("aria-pressed", String(this.doc.queryCommandState(key)));
				}
			}
		}
	}

	focus() {
		this.focusEditor(this.active || this.entries[0].element);
	}

	focusEditor(area) {
		let selection = this.doc.defaultView.getSelection();
		let range = this.doc.activeElement === area && selection.rangeCount ? selection.getRangeAt(0) : this.range;
		if (!range || !area.contains(range.commonAncestorContainer)) range = this.range;
		if (!range || !area.contains(range.commonAncestorContainer)) {
			range = this.doc.createRange();
			range.selectNodeContents(area.querySelector("p,h1,h2,h3,h4,h5,h6") || area);
			range.collapse(true);
		}
		range = range.cloneRange();
		area.focus({ preventScroll: true });
		selection.removeAllRanges();
		selection.addRange(range);
		this.rememberSelection(area);
	}

	apply(command, value = null) {
		let area = this.active || this.entries[0].element;
		this.focusEditor(area);
		this.doc.execCommand("styleWithCSS", false, false);
		this.doc.execCommand(command, false, value);
		this.rememberSelection(area);
	}

	runTool(command) {
		let { make } = this.view;
		let area = this.active || this.entries[0].element;
		switch (command) {
			case "quote":
				this.apply("formatBlock", this.blockType.value === "blockquote" ? "p" : "blockquote");
				break;
			case "codeBlock":
				this.apply("formatBlock", this.blockType.value === "pre" ? "p" : "pre");
				break;
			case "inlineCode": {
				this.focusEditor(area);
				let selection = this.doc.defaultView.getSelection();
				let code = make("code", selection.toString() || this.strings.inlineCode);
				this.insertContent(area, code);
				break;
			}
			case "link":
				this.editLink(area);
				break;
			case "table":
				this.insertTable(area);
				break;
			default:
				this.apply(command);
		}
	}

	editLink(area) {
		this.focusEditor(area);
		let selection = this.doc.defaultView.getSelection();
		let node = selection.anchorNode;
		let link = (node.nodeType === 1 ? node : node.parentElement)?.closest("a");
		let entry = { value: link?.getAttribute("href") || "" };
		if (!Services.prompt.prompt(this.doc.defaultView, this.strings.link, this.strings.linkURL, entry, null, {})) return;
		let href = entry.value.trim();
		if (!/^(https?:\/\/|mailto:|zotero:\/\/)/i.test(href) || !this.plugin.isSafeDocumentURL(href)) {
			this.view.status.textContent = this.strings.invalidLink;
			return;
		}
		this.view.status.textContent = "";
		this.focusEditor(area);
		if (link && area.contains(link)) {
			let range = this.doc.createRange();
			range.selectNodeContents(link);
			selection.removeAllRanges();
			selection.addRange(range);
		}
		if (!selection.isCollapsed && this.doc.execCommand("createLink", false, href)) {
			this.rememberSelection(area);
			return;
		}
		let anchor = this.view.make("a", selection.toString() || href);
		anchor.setAttribute("href", href);
		this.insertContent(area, anchor);
	}

	insertTable(area) {
		this.focusEditor(area);
		let { make } = this.view;
		let existing = new Set(area.querySelectorAll("table"));
		let table = make("table");
		for (let [sectionTag, cellTag] of [["thead", "th"], ["tbody", "td"]]) {
			let section = make(sectionTag);
			let row = make("tr");
			for (let i = 0; i < 2; i++) {
				let cell = make(cellTag);
				cell.append(make("br"));
				row.append(cell);
			}
			section.append(row);
			table.append(section);
		}
		this.insertContent(area, table);
		let first = [...area.querySelectorAll("table")].find(candidate => !existing.has(candidate))?.querySelector("th");
		if (first) this.doc.defaultView.getSelection().collapse(first, 0);
		this.rememberSelection(area);
	}

	paste(area, event, plain) {
		if (!event.clipboardData) return;
		event.preventDefault();
		let markup = plain ? "" : event.clipboardData.getData("text/html");
		if (markup) {
			let fragment = this.clipboardFragment(markup);
			if (fragment.hasChildNodes() && this.insertContent(area, fragment)) return;
		}
		let text = event.clipboardData.getData("text/plain");
		if (!text || this.doc.execCommand("insertText", false, text)) return;
		let fragment = this.doc.createDocumentFragment();
		for (let [i, line] of text.replace(/\r\n?/g, "\n").split("\n").entries()) {
			if (i) fragment.append(this.view.make("br"));
			if (line) fragment.append(this.doc.createTextNode(line));
		}
		this.insertContent(area, fragment);
	}

	insertContent(area, content) {
		let selection = this.doc.defaultView.getSelection();
		let range = selection.rangeCount && selection.getRangeAt(0);
		if (!range || !area.contains(range.commonAncestorContainer)) return false;
		let box = this.view.make("div");
		box.append(content);
		if (!box.firstChild) return false;
		if (!this.doc.execCommand("insertHTML", false, box.innerHTML)) {
			let fragment = this.doc.createDocumentFragment();
			let last = box.lastChild;
			fragment.append(...box.childNodes);
			range.deleteContents();
			range.insertNode(fragment);
			range.setStartAfter(last);
			range.collapse(true);
			selection.removeAllRanges();
			selection.addRange(range);
			area.dispatchEvent(new this.doc.defaultView.Event("input", { bubbles: true }));
		}
		this.rememberSelection(area);
		return true;
	}

	value(state, pairs) {
		let translated = this.entries.map(entry => this.markdown(entry));
		if (!pairs) return { markdown: translated[0] };
		if (translated.every((text, index) => text === pairs[index].translated)) return { markdown: state.markdown, pairs };
		let newPairs = pairs.map((pair, index) => {
			if (translated[index] === pair.translated) return pair;
			let changed = { ...pair, translated: translated[index] };
			delete changed.output;
			return changed;
		});
		return { markdown: newPairs.map(pair => pair.output ?? pair.translated).join("\n\n"), pairs: newPairs };
	}

	markdown({ element, blocks, markdown, suffix, html }) {
		if (element.innerHTML === html) return markdown;
		let parts = [];
		let added = [];
		let seen = new Set();
		let flush = () => {
			let text = this.blocksToMarkdown(added);
			if (text) parts.push({ text });
			added = [];
		};
		for (let node of element.childNodes) {
			let index = node.dataset?.mineruBlock;
			let original = blocks[index];
			if (!original || seen.has(index)) {
				added.push(node);
				continue;
			}
			flush();
			seen.add(index);
			let text = node.localName === "div"
				? node.innerHTML === original.html ? original.text : this.blocksToMarkdown(node.childNodes)
				: this.blocksToMarkdown([node]);
			if (text) parts.push({ text, index: Number(index), before: original.before });
		}
		flush();
		let result = parts.map(({ text, index, before }, position) => {
			if (!position) return (index === 0 ? before : "") + text;
			let gap = index === parts[position - 1].index + 1 ? before : "";
			return (gap || "\n\n") + text;
		}).join("");
		if (parts.length && parts.at(-1).index === blocks.length - 1) result += suffix;
		return result;
	}

	blocksToMarkdown(nodes) {
		let parts = [];
		let line = "";
		let flush = () => {
			if (line.trim()) parts.push(this.paragraph(line.trim()));
			line = "";
		};
		for (let node of nodes) {
			let name = node.localName;
			let formula = node.dataset?.mineruMath;
			if (formula?.startsWith("$$")) {
				flush();
				parts.push(formula);
			} else if (name && this.blockTags.has(name)) {
				flush();
				let text = this.blockToMarkdown(node);
				if (text) parts.push(text);
			} else {
				line += this.inline(node);
			}
		}
		flush();
		return parts.join("\n\n");
	}

	blockTags = new Set(["div", "p", "blockquote", "pre", "ol", "ul", "hr", "table", "h1", "h2", "h3", "h4", "h5", "h6"]);

	blockToMarkdown(node) {
		let name = node.localName;
		if (name === "div") return this.blocksToMarkdown(node.childNodes);
		if (name === "hr") return "---";
		if (name === "table") return this.tableHTML(node);
		if (name === "pre") {
			let code = node.querySelector("code");
			let language = code?.className.match(/^language-([\w-]+)$/)?.[1] || "";
			let value = this.plainText(code || node);
			let fence = "~".repeat(Math.max(3, ...Array.from(value.matchAll(/~+/g), ([run]) => run.length + 1)));
			return fence + language + "\n" + value + "\n" + fence;
		}
		if (name === "blockquote") return this.blocksToMarkdown(node.childNodes).split("\n").map(line => "> " + line).join("\n");
		if (name === "p" && [...node.children || []].some(child => this.blockTags.has(child.localName))) {
			return this.blocksToMarkdown(node.childNodes);
		}
		if (name === "ol" || name === "ul") {
			return [...node.children].filter(child => child.localName === "li").map((li, index) => {
				let prefix = name === "ol" ? index + 1 + ". " : "- ";
				return prefix + this.inlineChildren(li).trim().replace(/\n/g, "<br>");
			}).join("\n");
		}
		let text = this.inlineChildren(node).trim();
		if (!text) return "";
		return /^h[1-6]$/.test(name) ? "#".repeat(Number(name[1])) + " " + text : this.paragraph(text);
	}

	paragraph(text) {
		return text.replace(/^(\s*)(#{1,6}|[+-]|-{3,}|~{3,}|\d+\.)(?=\s|$)/gm,
			(_match, space, marker) => space + marker.replace(/[#.+~-]/g, char => this.escapePunctuation(char)));
	}

	escapePunctuation(char) {
		return "&#" + char.charCodeAt(0) + ";";
	}

	inlineChildren(node) {
		return Array.from(node.childNodes, child => this.inline(child)).join("");
	}

	inline(node) {
		if (node.nodeType === 3) {
			return node.data.replaceAll("\u00a0", " ").replace(/[&\\`*_\[\]|><$]/g, char => this.escapePunctuation(char));
		}
		if (node.nodeType !== 1) return "";
		if (node.dataset?.mineruMath) return node.dataset.mineruMath;
		let tag = ["strike", "del"].includes(node.localName) ? "s" : node.localName;
		if (tag === "br") return "\n";
		if (tag === "img") {
			let src = node.dataset.mineruSrc;
			let alt = node.getAttribute("alt") || "";
			return src ? node.dataset.mineruImage || "![" + alt.replaceAll("]", "&#93;") + "](" + src + ")" : "";
		}
		let text = this.inlineChildren(node);
		if (tag === "a") {
			let href = node.getAttribute("href");
			return href && this.plugin.isSafeDocumentURL(href)
				? "[" + text + "](" + href.replaceAll("(", "%28").replaceAll(")", "%29") + ")" : text;
		}
		if (tag === "code") {
			let value = node.textContent;
			let fence = "`".repeat(Math.max(1, ...Array.from(value.matchAll(/`+/g), ([run]) => run.length + 1)));
			return fence + value + fence;
		}
		if (this.inlineTags.has(tag)) return "<" + tag + ">" + text + "</" + tag + ">";
		return text;
	}

	inlineTags = new Set(["b", "strong", "i", "em", "u", "s", "sub", "sup"]);
	tableTags = new Set(["table", "thead", "tbody", "tfoot", "tr", "td", "th", "col", "colgroup", "caption", "div", "p", "br", "code", "pre"]);

	tableHTML(node) {
		let escape = value => this.plugin.escapeHTML(value);
		if (node.nodeType === 3) return escape(node.data).replace(/\r?\n/g, "&#10;");
		if (node.nodeType !== 1) return "";
		if (node.dataset?.mineruMath) return escape(node.dataset.mineruMath).replace(/\r?\n/g, "&#10;");
		let tag = ["strike", "del"].includes(node.localName) ? "s" : node.localName;
		let attrs = "";
		if (tag === "img" && node.dataset.mineruSrc) return '<img src="' + escape(node.dataset.mineruSrc) + '" alt="' + escape(node.getAttribute("alt")) + '">';
		if (tag === "a" && this.plugin.isSafeDocumentURL(node.getAttribute("href"))) attrs += ' href="' + escape(node.getAttribute("href")) + '"';
		for (let name of ["colspan", "rowspan", "align", "scope"]) {
			let value = node.getAttribute(name);
			if (value) attrs += " " + name + '="' + escape(value) + '"';
		}
		let text = Array.from(node.childNodes, child => this.tableHTML(child)).join("");
		if (tag === "img") return "";
		if (tag === "br" || tag === "col") return "<" + tag + attrs + ">";
		return tag === "a" || this.tableTags.has(tag) || this.inlineTags.has(tag) ? "<" + tag + attrs + ">" + text + "</" + tag + ">" : text;
	}

	plainText(node) {
		if (node.nodeType === 3) return node.data;
		if (node.localName === "br") return "\n";
		return Array.from(node.childNodes, child => this.plainText(child)).join("");
	}
};
