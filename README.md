# Zotero MinerU Parser

[中文说明](README.zh-CN.md)

A Zotero 8/9/10 plugin that sends PDF attachments to the MinerU API, saves parsed results back to Zotero as Markdown or HTML attachments, and supports AI summary and AI translation workflows.

## Features

- Parse selected PDF attachments with MinerU using `pipeline` or `vlm`.
- Enable Force OCR to recognize all text again when a PDF text layer causes garbled text or incorrect subscripts and superscripts.
- Use Chinese or English preferences and main workflow messages based on the Zotero UI language. Summary and translation languages include Vietnamese.
- Parsing always saves Markdown with an `images/` folder. Optional HTML (off by default) becomes the main attachment, keeping Markdown alongside it. HTML can share the images folder or embed images.
- Preserve extracted images under the parsed attachment's `images/` directory.
- Generate AI summaries from parsed Markdown or HTML attachments.
- Summarize the full source: documents over 60,000 characters are summarized in parts and then synthesized. This uses additional model requests and may increase cost; only a successful final summary is saved.
- Generate AI translations from parsed Markdown or HTML attachments.
- Translation protects formulas, code, recognizable numbers and citations, link destinations, table structure, and images locally. Each chunk batches text fragments with IDs. Missing or invalid fragments and protected placeholders trigger retries. Translated prose may contain digits, such as `3` for `three`.
- Optional semantic review checks each validated chunk against the source for omissions, mistranslations, and terminology. It adds a model request per chunk and may increase time and API costs.
- Translate long documents with chunking, bounded concurrency, automatic retry, and retry-failed-chunks confirmation.
- Translation retries use exponential backoff and consider Retry-After. Permanent errors such as invalid credentials are not automatically retried. Summary and translation reject responses explicitly reported as truncated or incomplete.
- Accept JSON or gateway SSE replies, including BOM and outer JSON code fences. Interrupted or malformed streams and native response truncation signals are rejected. Ambiguous translation replies containing multiple JSON values trigger retries.
- Save translations as Markdown (default, with an images folder) or standalone HTML (embedded images). The model only translates Markdown; HTML is rendered locally. HTML supports bilingual columns. Markdown contains only the translation, while the bilingual preference is retained.
- After failures, retry failed chunks, save a partial translation, or discard. Available failed drafts appear in quotes labeled “Unverified translation draft.” Sections without a readable draft keep the source text and an “Untranslated” label. Bilingual HTML shows the source on the left and the draft or label on the right. Partial attachments use `#MinerU-Translation-Partial` and can be translated again.
- Existing files remain unchanged; Markdown attachments from released v0.1.58 remain supported.
- HTML formulas render offline to MathML using bundled KaTeX, including inline, display and bilingual output. Regenerate existing HTML to apply this. Invalid formulas remain visible with an error indicator.
- Customize the AI summary Prompt in LLM settings; {{language}} uses the selected language. Clear and save to restore the default.
- The `MinerU` context submenu provides parsing, reparsing, note conversion, summary, and translation.
- Skip overlapping parse, note, summary and translation tasks across windows, including queued entries in a batch. Failed tasks and cancelled note conversions can be started again after the batch finishes.
- Validate all settings before saving; highlight invalid fields and stop connectivity tests until they are corrected.
- Filter unsafe links and active table content in the built-in HTML renderer; keep local image references within the attachment directory.

## Requirements

- Zotero `8.0` to `10.0.*`
- A valid MinerU API token
- Optional LLM API credentials for summary and translation features

## Install

1. Download the latest `.xpi` from GitHub Releases.
2. In Zotero, open `Tools -> Plugins`.
3. Click the gear icon and choose `Install Plugin From File...`.
4. Select the downloaded `.xpi`.
5. Restart Zotero if prompted.

## Configure

Open `Edit -> Preferences -> MinerU` and configure the following as needed:

Settings are grouped into PDF Parsing, LLM Service, AI Summary, and AI Translation, with dark mode and a single-column layout for narrow windows. Expand the advanced sections for request and note settings, custom summary prompts and JSON, or translation chunking and concurrency. Save and connection-test buttons remain visible at the bottom; saving invalid settings expands and focuses the affected field.

### MinerU

- `API Base URL`
- `API Token`
- `Model Version`
- `Force OCR` (off by default)
- `Poll Interval`
- `Timeout`
- `Note Title Prefix`

Force OCR applies to future parses with either model and may take longer. After changing settings, select the source PDF and choose **Reparse PDF with MinerU** to create a new attachment alongside the previous result.

### LLM

- `LLM API Base URL`
- `LLM API Key`
- `LLM Model`
- `Summary Language`
- `Summary Extra JSON Params`
- `Translate Language`
- `Translate Chunk Size` accepts 0 to translate each Markdown paragraph or block separately. Positive values group short paragraphs within a character budget. Long blocks stay whole.
- `Translate Concurrency`
- `Translate Retry Count`
- `Review translation for accuracy` (off by default)
- `Translate Extra JSON Params`

`Summary Extra JSON Params` is merged directly into the summary request body as a JSON object. Use it for model-specific flags such as `{"enable_thinking": true}`. `model` and `messages` are reserved and cannot be overridden there.

`Translate Extra JSON Params` is merged directly into the translation request body as a JSON object. Use it for model-specific flags such as `{"enable_thinking": true}`. `model` and `messages` are reserved and cannot be overridden there.

`LLM API Base URL` accepts a base address or a complete `/chat/completions` URL. Query parameters are preserved in both production requests and connection tests.

## Usage

In the library or PDF reader, click the **MinerU Full Text** icon in Zotero's right sidebar. The dedicated tab fills the right pane and follows the selected item or open PDF. Click an existing sidebar tab, or click MinerU again, to switch back. The PDF toolbar also opens the embedded page. Use the PDF selector when a library item has multiple PDFs.

Select and copy text in the preview or editor. **Edit** opens the same built-in visual Markdown editor for parses, translations, and summaries. Headings, text formatting, and lists stay available in the toolbar while you scroll. The **Insert** menu offers links, tables, quotes, code, and horizontal rules. Paste formatted text normally or use **Ctrl/⌘+Shift+V** for plain text. In a narrow pane, bilingual translations stack the source above the editable translation.

**Save** updates the existing attachment or Zotero note. In the Markdown editor, **Ctrl/⌘+S** also saves. The refresh button for translation or summary uses the current saved parse and asks before replacing a result. A legacy bilingual translation that cannot be edited while preserving its layout can be regenerated in the same attachment.

1. Select a PDF attachment, a parent item containing PDFs, or a parsed item depending on the action you want.
2. Right-click the item in Zotero.
3. Open the `MinerU` submenu.
4. Choose one of the following:
   - `Parse PDF with MinerU and Save as Attachment`
   - `Reparse PDF with MinerU`
   - `Convert MinerU Document to Note`
   - `Summarize with AI`
   - `Translate with AI`

## Behavior Notes

- Saved parse attachments/notes and their literature parent receive `#MinerU-Parse`; the parent also retains `#MinerU-Parsed`.
- AI summaries are stored as child notes; both the note and its literature parent receive `#MinerU-Summary`.
- AI translations use the selected Markdown or HTML format; both the attachment and its literature parent receive `#MinerU-Translation` for complete results or `#MinerU-Translation-Partial` for partial results.
- Standard parsing skips PDFs that already have a result. With multiple PDFs under one item, Parse and Reparse each process the eligible PDFs. Existing results can be recognized by Zotero relationships or an unambiguous generated filename.
- Parsed HTML keeps its original Markdown as `mineru-source.md` in the attachment folder. Summaries and translations still work after renaming the HTML file, including existing attachments that saved the Markdown under its original filename.
- Parent tags are added after the result is saved. Summary, translation, and note conversion still check their respective child results.
- Markdown translations have their own images folder; HTML translations embed images. Neither depends on the source attachment's image files.
- The MinerU timeout covers each request, including its response body, and the total polling period. Summary and translation requests use 120 and 180 seconds respectively. Timeouts abort the local request; a task already accepted remotely may still run or incur charges.
- Result downloads only send the API token to the configured API's HTTPS origin, and authenticated downloads reject redirects. Third-party result URLs are downloaded anonymously.

## Development

Build the plugin package:

```bash
bash build-xpi.sh
```

Output file:

```text
zotero-mineru-<version>.xpi
```

## License

MIT. See [LICENSE](LICENSE).

### Source PDF relationships

Parsing creates bidirectional Related Item links between each source PDF and its generated Markdown or HTML main attachment by default, including after upgrades. Disable this in parsing settings to stop new links. Existing links remain; historical results are not matched. Renaming and reparenting within the same library preserve links. Summaries, translations and converted notes are excluded; cross-library copies and deleted/recreated items are not covered.
