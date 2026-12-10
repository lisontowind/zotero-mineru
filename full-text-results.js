var ZoteroMineruFullTextResults = class {
	constructor(plugin, strings) {
		this.plugin = plugin;
		this.strings = strings;
		this.writes = new Set();
	}

	getResults(item, pdfID) {
		let parent = item.isRegularItem() ? item : item.parentItemID && Zotero.Items.get(item.parentItemID);
		let children = ids => ids.map(id => Zotero.Items.get(id)).filter(child => child && !child.deleted);
		let attachments = parent ? children(parent.getAttachments()) : [];
		let notes = parent ? children(parent.getNotes()) : [];
		let newest = (a, b) => String(b.dateAdded || "").localeCompare(String(a.dateAdded || "")) || b.id - a.id;
		let pdfs = attachments.filter(child => child.isPDFAttachment());
		let parses = attachments.filter(child => this.plugin.isMineruParseMarkdownAttachment(child)).sort(newest);
		let explicitParse = this.plugin.isMineruParseMarkdownAttachment(item) ? item : null;
		let pdf = item.isPDFAttachment() ? item : pdfs.find(source => source.id === pdfID);
		let findParses = source => this.plugin.findParseResults(source, attachments).sort(newest);
		if (!pdf && pdfs.length) {
			let preferred = explicitParse || parses[0];
			pdf = pdfs.find(source => preferred && findParses(source).some(parse => parse.id === preferred.id)) || pdfs[0];
		}
		let matching = pdf ? findParses(pdf) : parses;
		let parse = explicitParse || matching[0] || (!pdfID && item.isRegularItem() && pdfs.length <= 1 ? parses[0] : null);
		let keys = new Set([parse?.key, ...(explicitParse ? [] : matching.map(result => result.key))].filter(Boolean));
		let tag = (child, name) => child.getTags().some(entry => entry.tag === name);
		let findDerived = (items, tags) => {
			let typed = items.filter(item => tags.some(name => tag(item, name))).sort((a, b) =>
				Number(tag(b, tags[0])) - Number(tag(a, tags[0])) || newest(a, b));
			let linked = typed.find(child => [...keys].some(key => tag(child, this.plugin.DERIVED_SOURCE_TAG_PREFIX + key)));
			if (linked) return { item: linked, parentOnly: false };
			let legacy = typed.find(child => !child.getTags().some(({ tag }) => tag.startsWith(this.plugin.DERIVED_SOURCE_TAG_PREFIX)));
			return { item: legacy, parentOnly: !!legacy && pdfs.length > 1 };
		};
		let translate = findDerived(attachments, ["#MinerU-Translation", "#MinerU-Translation-Partial"]);
		let summary = findDerived(notes, ["#MinerU-Summary"]);
		return { parent, pdf, pdfs, parse: { item: parse }, translate, summary,
			partial: !!translate.item && tag(translate.item, "#MinerU-Translation-Partial"),
			relatedIDs: new Set([item.id, parent?.id, ...attachments.map(child => child.id),
				...notes.map(child => child.id), ...matching.map(child => child.id)]) };
	}

	canEdit(item) {
		if (!item || item.deleted || item.parentItem?.deleted) return false;
		let library = Zotero.Libraries.get(item.libraryID);
		return !!library?.editable && (item.isNote() || !!library.filesEditable);
	}

	async read(item, mode, win) {
		if (mode === "summary") return { html: item.getNote() };
		let path = await item.getFilePath();
		if (!/\.(md|markdown|html?)$/i.test(path || "")) throw new Error(this.strings.missingFile);
		let stored = await IOUtils.readUTF8(path);
		if (!/\.html?$/i.test(path)) return { path, stored, markdown: stored };
		let template = win.document.implementation.createHTMLDocument("").createElement("template");
		template.innerHTML = stored;
		let dom = template.content;
		let data = this.plugin.readDocumentMetadata(stored) || {};
		let state = {
			path, stored, dom, html: stored,
			title: dom.querySelector("title")?.textContent || item.getField("title"),
			notice: dom.querySelector('p[role="status"]')?.textContent || "",
			markdown: data.markdown,
			pairs: Array.isArray(data.pairs) && data.pairs.length ? data.pairs : null,
			bilingual: !!dom.querySelector("div.bilingual")
		};
		if (mode === "parse") {
			let source = await this.plugin.readSourceMarkdown(item);
			state.markdownPath = source.filePath;
			state.markdown = source.markdown;
			state.inline = /data:image\//i.test(data.markdown || "");
		}
		return state;
	}

	async embedImages(markdown, filePath) {
		let { markdownText, embeddedImages } = await this.plugin.inlineStoredImagesInMarkdownAttachment({ markdownText: markdown, markdownPath: filePath });
		let images = new Map(embeddedImages.map(({ marker, dataURI }) => [marker, dataURI]));
		return this.plugin.replaceOutsideMarkdownLiterals(markdownText, /zotero-mineru-image:\/\/img-\d+/g,
			match => images.get(match[0]) || match[0]);
	}

	async preview(state) {
		if (typeof state.html === "string") return state.html;
		let source = state.markdown;
		try {
			return this.plugin.renderDocumentBody(await this.embedImages(source, state.markdownPath || state.path));
		} catch (error) {
			this.plugin.log(`Rendering MinerU preview without local figures: ${error}`);
			return this.plugin.renderHTMLMath(this.plugin.convertMarkdownToBasicHTML(source));
		}
	}

	async editablePairs(state, sourceItem, win) {
		if (!state.bilingual) return null;
		if (state.pairs?.every(pair => typeof pair?.id === "string" && typeof pair.source === "string" &&
			typeof pair.translated === "string" && (pair.output === undefined || typeof pair.output === "string"))) {
			return state.pairs;
		}
		// Old bilingual exports have HTML cells and one flat Markdown payload. Recover only when
		// each joined Markdown range renders identically to the corresponding stored cell.
		if (!sourceItem || typeof state.markdown !== "string") throw new Error(this.strings.legacyLayout);
		let sections = [...state.dom.querySelectorAll(".bilingual > section.pair")];
		if (!sections.length || sections.some(section => section.children.length !== 2)) throw new Error(this.strings.legacyLayout);
		let { filePath, markdown } = await this.plugin.readSourceMarkdown(sourceItem);
		let rendered = text => new win.DOMParser().parseFromString(this.plugin.renderDocumentBody(text), "text/html").body;
		let recover = (text, column) => {
			let blocks = this.plugin.splitTranslationBlocks(text);
			let first = 0;
			let recovered = [];
			for (let [index, section] of sections.entries()) {
				let cell = section.children[column];
				let last = blocks.length - (sections.length - index - 1);
				let found = false;
				for (let end = first + 1; end <= last && end - first <= 160; end++) {
					if (index === sections.length - 1 && end !== last) continue;
					let candidate = blocks.slice(first, end).join("\n\n");
					let body = rendered(candidate);
					if (body.innerHTML === cell.innerHTML) {
						recovered.push(candidate);
						first = end;
						found = true;
						break;
					}
					if (body.childElementCount > cell.childElementCount) break;
				}
				if (!found) throw new Error(this.strings.legacyLayout);
			}
			return recovered;
		};
		let embedded = await this.embedImages(this.plugin.splitTranslationBlocks(markdown).join("\n\n"), filePath);
		let originals = recover(embedded, 0);
		let translations = recover(state.markdown, 1);
		return sections.map((section, i) => ({ id: section.dataset.block || `block-${i + 1}`, source: originals[i], translated: translations[i] }));
	}

	async writeFiles(item, files, { newImages = null, finish } = {}) {
		if (!this.canEdit(item) || this.writes.has(item.id)) throw new Error(this.strings.conflict);
		this.writes.add(item.id);
		let touched = [];
		let addedImages = [];
		let write = (path, data) => IOUtils.writeUTF8(path, data, { tmpPath: path + ".mineru-" + Zotero.Utilities.randomString() + ".tmp" });
		try {
			if (await item.getFilePath() !== files.at(-1).path) throw new Error(this.strings.conflict);
			for (let { path, before } of files) {
				if (await IOUtils.readUTF8(path) !== before) throw new Error(this.strings.conflict);
			}
			if (newImages?.size) {
				let dir = PathUtils.join(PathUtils.parent(files.at(-1).path), "images");
				await IOUtils.makeDirectory(dir, { createAncestors: true });
				for (let [name, bytes] of newImages) {
					let path = PathUtils.join(dir, name);
					await IOUtils.write(path, bytes, { mode: "create" });
					addedImages.push(path);
				}
			}
			// Write the main attachment last so it only points to files already installed.
			for (let file of files) {
				if (!this.canEdit(item) || await IOUtils.readUTF8(file.path) !== file.before) throw new Error(this.strings.conflict);
				if (file.before === file.after) continue;
				await write(file.path, file.after);
				touched.push(file);
			}
			await finish?.();
		} catch (error) {
			let rollbackFailed = false;
			for (let { path, before, after } of touched.reverse()) {
				try {
					if (await IOUtils.readUTF8(path) !== after) throw new Error(this.strings.conflict);
					await write(path, before);
				} catch (rollbackError) {
					rollbackFailed = true;
					Zotero.logError(rollbackError);
				}
			}
			if (rollbackFailed) throw new Error(this.strings.restoreError, { cause: error });
			for (let path of addedImages) await IOUtils.remove(path).catch(error => Zotero.logError(error));
			throw error;
		} finally {
			this.writes.delete(item.id);
		}
		await Zotero.Notifier.trigger("refresh", "item", [item.id], {}).catch(error => Zotero.logError(error));
	}

	async saveDocument(item, mode, state, markdown, pairs) {
		let files = [];
		let content = markdown;
		if (state.dom) {
			if (mode === "parse") files.push({ path: state.markdownPath, before: state.markdown, after: markdown });
			let body = state.inline ? await this.embedImages(markdown, state.markdownPath) : markdown;
			content = this.plugin.buildDocumentHTML({ title: state.title, markdown: body, pairs, notice: state.notice });
		}
		files.push({ path: state.path, before: state.stored, after: content });
		await this.writeFiles(item, files);
	}

	async saveNote(item, expected, html, sourceItem) {
		if (!this.canEdit(item) || this.writes.has(item.id)) throw new Error(this.strings.conflict);
		this.writes.add(item.id);
		let changed = false;
		try {
			await Zotero.DB.executeTransaction(async () => {
				if (!this.canEdit(item) || item.getNote() !== expected) throw new Error(this.strings.conflict);
				changed = true;
				item.setNote(html);
				if (sourceItem) this.setSourceTag(item, sourceItem);
				await item.save();
			});
		} catch (error) {
			if (changed) await item.reload(["note", "tags"], true).catch(error => Zotero.logError(error));
			throw error;
		} finally {
			this.writes.delete(item.id);
		}
	}

	setSourceTag(item, sourceItem) {
		let prefix = this.plugin.DERIVED_SOURCE_TAG_PREFIX;
		for (let { tag } of item.getTags()) {
			if (tag.startsWith(prefix) && tag !== prefix + sourceItem.key) item.removeTag(tag);
		}
		item.addTag(prefix + sourceItem.key, 1);
	}

	async replaceTranslation(item, state, { parentItem, sourceAttachment, translatedText, images, settings, pairs }) {
		let { content, fileMap } = this.plugin.prepareDocumentAttachment({
			title: state.title || item.getField("title"), markdown: translatedText, images, pairs,
			format: settings.outputFormat, imageMode: settings.outputFormat === "html" ? "inline" : "folder",
			firstImageIndex: Date.now()
		});
		await this.writeFiles(item, [{ path: state.path, before: state.stored, after: content }], {
			newImages: fileMap,
			finish: async () => {
				try {
					await Zotero.DB.executeTransaction(async () => {
						this.setSourceTag(item, sourceAttachment);
						// Leave the existing attachment name intact when upgrading a partial result.
						item.removeTag("#MinerU-Translation-Partial");
						item.addTag("#MinerU-Translation", 0);
						parentItem.addTag("#MinerU-Translation", 0);
						await item.save();
						await parentItem.save();
					});
				} catch (error) {
					await Promise.allSettled([item.reload(["tags"], true), parentItem.reload(["tags"], true)]);
					throw error;
				}
			}
		});
	}
};
