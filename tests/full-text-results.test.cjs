const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

function fixture() {
	const files = new Map();
	const items = new Map();
	const library = { editable: true, filesEditable: true };
	const context = vm.createContext({
		Zotero: {
			Items: {
				get: id => items.get(id),
				getByLibraryAndKey: (id, key) => [...items.values()].find(item => item.libraryID === id && item.key === key)
			},
			Libraries: { get: () => library },
			Utilities: { randomString: () => 'test' },
			Notifier: { trigger: async () => {} },
			DB: { executeTransaction: async run => run() },
			logError() {}
		},
		PathUtils: { join: path.posix.join, parent: path.posix.dirname },
		IOUtils: {
			readUTF8: async name => {
				if (!files.has(name)) throw Error('Missing file');
				return files.get(name);
			},
			writeUTF8: async (name, text) => files.set(name, text),
			makeDirectory: async () => {},
			write: async (name, contents) => {
				assert(!files.has(name));
				files.set(name, contents);
			},
			remove: async name => files.delete(name)
		},
		TextDecoder
	});
	for (const name of ['mineru.js', 'full-text-results.js', 'full-text-editor.js']) {
		vm.runInContext(fs.readFileSync(path.join(__dirname, '..', name), 'utf8'), context);
	}
	const plugin = context.ZoteroMineru;
	const results = new context.ZoteroMineruFullTextResults(plugin, { conflict: 'Edit conflict', restoreError: 'Rollback failed' });
	const makeItem = (id, type, tags = []) => {
		let item = {
			id, key: `KEY${id}`, libraryID: 1, attachmentContentType: type === 'md' ? 'text/markdown' : '',
			isRegularItem: () => type === 'article',
			isAttachment: () => type === 'md' || type === 'pdf',
			isPDFAttachment: () => type === 'pdf',
			isNote: () => type === 'note',
			getTags: () => tags.map(tag => ({ tag })),
			getFilePath: () => `/files/${id}.${type}`,
			getNote() { return this.note; },
			setNote(value) { this.note = value; },
			save: async () => {},
			reload: async () => {}
		};
		items.set(id, item);
		return item;
	};
	return { files, library, plugin, results, makeItem, context };
}

test('the full-text page follows the exact PDF and labels legacy parent-level results', () => {
	const { results, makeItem } = fixture();
	const parent = makeItem(1, 'article');
	const pdfA = makeItem(2, 'pdf');
	const pdfB = makeItem(3, 'pdf');
	const parseA = makeItem(4, 'md', ['#MinerU-Parse', '#MinerU-SourcePDF:KEY2']);
	const parseB = makeItem(5, 'md', ['#MinerU-Parse', '#MinerU-SourcePDF:KEY3']);
	const summary = makeItem(6, 'note', ['#MinerU-Summary', '#MinerU-DerivedFrom:KEY4']);
	const translation = makeItem(7, 'md', ['#MinerU-Translation']);
	const trashed = makeItem(8, 'md', ['#MinerU-Parse', '#MinerU-SourcePDF:KEY2']);
	trashed.deleted = true;
	for (const child of [pdfA, pdfB, parseA, parseB, summary, translation, trashed]) child.parentItemID = parent.id;
	parent.getAttachments = () => [2, 3, 4, 5, 7, 8];
	parent.getNotes = () => [6];
	assert.equal(results.getResults(pdfA).parse.item, parseA);
	assert.equal(results.getResults(pdfA).summary.item, summary);
	assert.equal(results.getResults(pdfB).parse.item, parseB);
	assert.equal(results.getResults(parent, pdfA.id).parse.item, parseA);
	assert.equal(results.getResults(pdfB).summary.item, undefined);
	assert.equal(results.getResults(pdfB).translate.item, translation);
	assert.equal(results.getResults(pdfB).translate.parentOnly, true);
});

test('HTML save rolls back its companion if the main write fails and detects stale edits', async () => {
	const { files, library, results, makeItem, context } = fixture();
	const item = makeItem(2, 'md');
	const main = '/files/main.html';
	const companion = '/files/mineru-source.md';
	item.getFilePath = () => main;
	files.set(main, 'before html');
	files.set(companion, 'before markdown');
	const state = { dom: {}, path: main, stored: 'before html', title: 'Example', markdownPath: companion, markdown: 'before markdown' };
	const write = context.IOUtils.writeUTF8;
	context.IOUtils.writeUTF8 = async (name, text) => {
		if (name === main) throw Error('Disk full');
		await write(name, text);
	};
	await assert.rejects(results.saveDocument(item, 'parse', state, 'my draft'), /Disk full/);
	assert.equal(files.get(companion), state.markdown);
	assert.equal(files.get(main), state.stored);

	context.IOUtils.writeUTF8 = write;
	files.set(main, 'another window');
	await assert.rejects(results.saveDocument(item, 'parse', state, 'my draft'), /Edit conflict/);
	assert.equal(files.get(companion), state.markdown);
	assert.equal(files.get(main), 'another window');

	files.set(main, state.stored);
	library.filesEditable = false;
	await assert.rejects(results.saveDocument(item, 'parse', state, 'my draft'), /Edit conflict/);
	library.filesEditable = true;
	await results.saveDocument(item, 'parse', state, 'my draft');
	assert.equal(files.get(companion), 'my draft');
	assert.match(files.get(main), /<p>my draft<\/p>/);
});

test('the existing note is updated only if its saved content still matches the draft snapshot', async () => {
	const { results, makeItem } = fixture();
	const note = makeItem(3, 'note');
	note.note = 'current';
	await assert.rejects(results.saveNote(note, 'old snapshot', 'edited'), /Edit conflict/);
	assert.equal(note.note, 'current');
	await results.saveNote(note, 'current', 'edited');
	assert.equal(note.note, 'edited');
});

test('bilingual exports keep editable pairs and the stored text for an unfinished section', () => {
	const { plugin } = fixture();
	const pairs = [
		{ id: 'block-1', source: 'Source A', translated: 'Translation A' },
		{ id: 'block-2', source: 'Source B', translated: '**Untranslated**', output: '> Untranslated\n\nSource B' }
	];
	const markdown = pairs.map(pair => pair.output ?? pair.translated).join('\n\n');
	const { content } = plugin.prepareDocumentAttachment({ format: 'html', imageMode: 'inline', title: 'Example', markdown, pairs });
	const data = JSON.parse(content.match(/id="mineru-source">([^<]*)<\/script>/)[1]);
	assert.deepEqual(data, { markdown, pairs });
	assert.match(content, /<p>Source B<\/p><\/div><div><p><strong>Untranslated<\/strong><\/p>/);
});

test('manual regeneration reads current parsed text and never replaces a complete result with a partial run', async () => {
	const { context, plugin, makeItem } = fixture();
	context.Zotero.ProgressWindow = class {
		changeHeadline() {}
		show() {}
		addDescription() {}
		startCloseTimer() {}
		ItemProgress = class {
			setProgress() {}
			setError() {}
		};
	};
	const source = makeItem(2, 'md');
	const parent = makeItem(1, 'article');
	parent.getField = () => 'Example';
	plugin.readSourceMarkdown = async () => ({ filePath: source.getFilePath(), markdown: 'Manually corrected source' });
	plugin.inlineStoredImagesInMarkdownAttachment = async ({ markdownText }) => ({ markdownText, embeddedImages: [] });
	plugin.showAlert = () => {};
	let completed = false;
	plugin.translateChunksWithConcurrency = async ({ chunks }) => {
		assert.equal(chunks[0], 'Manually corrected source');
		return completed
			? { successes: new Map([[0, 'New validated translation']]), failures: [] }
			: { successes: new Map(), failures: [{ chunkIndex: 0, error: Error('Invalid translation') }] };
	};
	plugin.confirmRetryFailedChunks = (_window, options) => {
		assert.equal(options.allowPartial, false);
		return 'save';
	};
	const writes = [];
	const tasks = [{
		parentItem: parent, mineruSource: source,
		saveResult: async result => writes.push(result.translatedText)
	}];
	await plugin.runTranslateTasks({ window: null, tasks, llmSettings: {} });
	assert.deepEqual(writes, []);
	completed = true;
	await plugin.runTranslateTasks({ window: null, tasks, llmSettings: {} });
	assert.deepEqual(writes, ['New validated translation']);
});

test('a visual edit writes Markdown while preserving the raw syntax of untouched blocks', () => {
	const { context, plugin } = fixture();
	const editor = new context.ZoteroMineruFullTextEditor({ body: {} }, plugin, {}, () => {});
	const text = data => ({ nodeType: 3, data });
	const tag = (name, children, dataset = {}) => ({ localName: name, nodeType: 1, childNodes: children, dataset });
	const bold = tag('b', [text('Revised [example]')]);
	const formula = tag('span', [], { mineruMath: '$x^2$' });
	const changed = tag('div', [tag('p', [bold, text(' with '), formula])], { mineruBlock: '0' });
	changed.innerHTML = 'changed';
	const untouched = tag('div', [], { mineruBlock: '1' });
	untouched.innerHTML = 'rendered code';
	const markdown = editor.markdown({
		element: { childNodes: [changed, untouched], innerHTML: 'updated' },
		blocks: [
			{ before: '', text: 'Original', html: 'original' },
			{ before: '\n\n\n', text: '~~~text\nOriginal **literal**\n~~~', html: 'rendered code' }
		],
		markdown: 'Original\n\n\n~~~text\nOriginal **literal**\n~~~\n',
		suffix: '\n',
		html: 'initial'
	});
	assert.equal(markdown, '<b>Revised &#91;example&#93;</b> with $x^2$\n\n\n~~~text\nOriginal **literal**\n~~~\n');
	assert.match(plugin.renderInlineMarkdown('&#91;example&#93;'), /^&#91;example&#93;$/);
});

test('a heading applied to a tracked editor block survives serialization', () => {
	const { context, plugin } = fixture();
	const editor = new context.ZoteroMineruFullTextEditor({ body: {} }, plugin, {}, () => {});
	const heading = {
		nodeType: 1, localName: 'h2', dataset: { mineruBlock: '0' }, innerHTML: 'Revised',
		childNodes: [{ nodeType: 3, data: 'Revised' }]
	};
	assert.equal(editor.markdown({
		element: { childNodes: [heading], innerHTML: '<h2>Revised</h2>' },
		blocks: [{ text: 'Revised', before: '', html: 'Revised' }],
		markdown: 'Revised', suffix: '', html: '<div>Revised</div>'
	}), '## Revised');
});
