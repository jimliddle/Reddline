# Reddline

![Reddline social preview](reddline-social.png)

Reddline is a free, open source writing editor that finds patterns often associated with AI written text, explains each flag and helps writers revise their writing.

[Use Reddline](https://reddline.ai/) · [Report a bug](https://github.com/jimliddle/Reddline/issues)

Reddline is a writing aid, not an authorship test. A match means that a configured rule found a pattern, it does not prove that AI wrote the text.

## What Reddline does

- Scans for punctuation, wording, rhetorical scaffolding, stock phrasing, sentence rhythm and other common AI writing tells.
- Explains every flag and shows the exact passage that triggered it.
- Supports focused Autofix, Review and Dismiss workflows.
- Runs its deterministic scanner entirely in the browser.
- Optionally uses Claude, ChatGPT or Gemini for context dependent fixes, rewrites and Editor chat.
- Optionally samples AI continuations to highlight reproducible wording with **Analyse text predictability**.
- Builds separate voice profiles for different registers from your own samples.
- Compares sentence rhythm and other style signals with the selected voice profile.
- Imports DOCX, PDF, Markdown and plain text.
- Exports plain text, a clean Word document, or a Word document with tracked changes and review comments.
- Stores a document library, version snapshots, chat and settings in browser storage.
- Exports and restores a complete local backup, excluding API keys.
- Supports large documents with bounded extraction, background DOCX parsing, progressive PDF parsing and cancellable imports.

The scanner currently covers 21 configurable rule groups, including em dashes, semicolon and colon splices, label-colon openers, throat clearing, summary closers, rhetorical question-and-answer scaffolding, clipped openers, AI vocabulary and collocations, stock phrases, antithesis, staccato runs, punchy essay tics and stealth adverbs. Your own custom banned words and phrases can be added in Settings.

## Use it without AI

Choose **Rules only** in the header.

1. Paste text, import a supported file, or open a document from Docs.
2. Review the flags in the right-hand sidebar or select a marked passage in the document.
3. Use Autofix where a deterministic change is available, Review to inspect the passage, or Dismiss when the wording is intentional.
4. Use Fix all to apply the fixes that can be made safely without provider context. Context-dependent flags remain available for individual review.
5. Copy the result or export it as text or Word.

In Rules only mode, document analysis and voice comparison stay in the browser. No document or voice text is sent to an AI provider.

## Use it with AI

Choose **Rules + AI**, then open Settings and select a provider:

- Claude by Anthropic
- ChatGPT by OpenAI
- Gemini by Google

Enter your own API key and, if required, change the model identifier. The app calls the selected provider directly from the browser. There is no Reddline application server or proxy.

AI features include:

- context aware Autofix and Fix all;
- rewriting a selection or the whole document;
- optional rewriting towards a selected voice profile;
- Editor chat for explanations and focused edits;
- applying suitable chat suggestions directly to the document.

When an AI feature is invoked, the relevant document passage is sent to the selected provider. If a ready voice profile is selected, Reddline may also send derived style statistics and short excerpts from the selected samples. Provider terms, retention policies, charges and API limits apply.

AI rewrites are source anchored. Reddline asks the model for edits against identified source units rather than accepting an unconstrained replacement document. It rejects malformed edits and checks for lost headings, document markers, paragraph structure, unsupported numbers, excessive word loss and overly broad replacements. Every accepted proposal is shown as a diff before it changes the document.

These checks reduce risk; they do not make model output infallible. Review proposed changes before accepting them.

## Analyse text predictability (experimental)

In **Rules + AI**, open **Flags → Analyse text predictability**. Choose an analysis provider and model independently of the rewriting model. The provider uses its existing key from Settings; analysis does not require a server or additional JavaScript dependencies.

1. Analyse the document or select at least 160 words before opening the dialog.
2. Choose one or up to three passages and five or ten continuations per passage. The default is one passage and five continuations. Review the request count and output-token ceiling before starting; provider charges apply.
3. Reddline samples non-overlapping windows of up to 400 words, using the first half of each as context and keeping its original continuation out of that request. One window is centred; multiple windows are spread across the selected scope. Only these windows are checked, not every sentence in the document.
4. Each independent API request receives the same neutral continuation prompt for that passage. Voice samples, editor instructions, the withheld continuation and chat history are excluded. Requests run sequentially, with a 90-second timeout and a ceiling of 1,024 output tokens per request. There are no automatic retries.
5. Browser JavaScript compares the original continuation with each generated continuation. Results highlight shared phrases and report how many continuations contained each phrase. Generated comparisons never replace the article automatically. **Review a rewrite of this passage** opens the existing selection rewrite workflow using the writing provider; its proposal still requires acceptance.

Cancel or close the dialog to stop further requests. Already submitted requests may still incur charges. Incomplete, empty, too-short and prefix-echo responses are not scored; earlier successful comparisons remain visible as partial results. Editing or switching documents invalidates the result and cancels a running analysis. The analysis preferences are saved locally and included in complete backups. Results and comparison text stay in memory for the current session; **Export analysis** saves an optional JSON report containing the sampled text, prompts, responses, settings, usage reported by the provider and overlap measurements. It excludes credentials and the full source document.

### What the measurement means

This is an adaptation of [DNA-GPT's black-box regeneration method](https://arxiv.org/abs/2305.17359). The weighted overlap index is the mean, across continuations, of `n × ln(n) × shared_unique_ngrams / (continuation_word_count × original_unique_ngrams)` summed over n-gram lengths 4 through 25. Words are Unicode-normalised and case-insensitive; punctuation is ignored and apostrophes are normalised. Generated samples are capped to the original continuation's word count. Longer matching sequences carry greater weight. Repeating a phrase many times within one sample still counts as one sample containing it.

Windowing, word normalisation and modern provider prompts differ from the original research, so published detector thresholds do not apply. There is no calibrated high/low threshold or authorship percentage. Scores depend on the passage, model, sampling settings and output length; scores from different configurations are not directly comparable. The UI also reports duplicated continuations because they limit sampling diversity. Temperature defaults to 1.0; models that reject this setting can be used with the explicit **Provider default** option, recorded as unspecified sampling. Other generation settings follow the existing provider adapter (including its reasoning settings).

Common terminology, quotations and predictable human explanations can overlap legitimately. Formulaic sentence structures using different words may show no overlap. A lower score does not prove better writing, human authorship, absence of watermarking or success against an AI detector. Model compliance with the continuation prompt is imperfect; inspect the generated comparisons when interpreting a result.

### Watermark status

The analysis dialog supports excluding models with **confirmed API text watermarking**, enabled by default. Its dated evidence registry distinguishes confirmed support from unknown coverage and links to provider documentation. Unknown is not a claim of unwatermarked output. Anthropic coverage is model-specific and evolving; Gemini app coverage is not treated as proof of coverage for every API model. OpenAI identifiers are also marked unknown unless verified evidence is added. No provider is advertised as watermark-free. If a response resolves an unknown alias to a documented watermarked model, an exclusion-enabled run stops without scoring that response. Returned model identifiers are recorded with the comparisons.

Watermarking can affect sampling, so results describe the selected service as it is served. This feature does not detect or remove watermarks. Using a provider for analysis leaves the source text untouched; accepting newly generated rewrite text can introduce that provider's watermark.

### Validation before relying on the signal

Use matched, held-out examples of human writing, current-model drafts and edited drafts in similar topics and registers. Keep the analysis model, passage settings and sampling fixed. Inspect false positives, repeated-run variability, useful editing opportunities missed by the existing scanner, and facts/readability after revisions. Keep model and watermark configurations separate. The feature is experimental until that evaluation is performed; automated tests verify mechanics, not detector effectiveness.

Run the dependency-free scoring checks with `node --test tests/predictability.test.cjs`. DOM integration checks use jsdom and fake-indexeddb: `node tests/predictability-dom.cjs`. Browser integration checks use Playwright and an installed Chromium: `node tests/predictability-browser.cjs`. These are development-only test dependencies; the app remains a single HTML file with no build step. All integration tests mock provider responses and never require real API keys.

## Export Word redlines and regex comments

Open **Export** and choose **Word with markup (.docx)**.

Reddline converts the current regex scan into Word native review markup:

- A deterministic replacement that the app classifies as safe becomes a tracked deletion and insertion. Word displays it as a conventional redline that can be accepted or rejected.
- A context dependent flag leaves the original wording untouched and adds an anchored Word comment to the matched text. The comment contains the rule name, category and explanation.

This deliberately avoids turning every regex match into an automatic rewrite. At present, sentence splice conjunction fixes are the narrowly defined safe autofix class. Other matches are exported as review comments unless they have already been resolved in the editor.

The clean Word export contains the current document without scanner comments or pending tracked changes. Plain text export is also available.

## Voice profiles

Voice profiles are intended for register specific samples. For example, formal reports and casual messages normally belong in different profiles.

A profile needs at least three qualifying samples of 300 words or more before comparison starts. The profile measures sentence length and variation, punctuation, contractions, pronouns, modal usage, sentence openings, function words and character pattern distances. The sentence rhythm chart shows the document against the selected profile's typical range.

Voice similarity is a style comparison, not proof of authorship. Samples stay local in Rules only mode. In Rules + AI mode, voice data is sent only when an invoked feature uses the selected profile.

## Documents, undo and backups

Documents, versions, chat, voice samples and settings are kept in IndexedDB (in the browser) where the browser permits it. There is no server, any state is stored in the client browser. The header reports whether changes are saved, still saving, not saved, or available for the current session only.

- Recent full version snapshots are kept for important operations such as imports, Fix all, AI rewrites and restores.
- Ordinary editing uses bounded, compact undo entries rather than retaining unlimited full document copies.
- **Settings → Export complete backup** creates a JSON backup of the document library, versions, chat, scanner settings and voice profiles.
- **Settings → Restore backup** validates and restores a compatible backup after confirmation.
- API keys are never included in backups.

Browser storage can be cleared by the browser, operating system or user. Export backups for work that matters.

## Large-file handling

Imports are bounded to protect the tab from decompression bombs and runaway parsing:

| Format | Input limit | Additional controls |
| --- | ---: | --- |
| DOCX | 50 MiB | 200 MiB expanded limit, entry-count and compression ratio checks, worker parsing |
| PDF | 200 MiB | 2,500-page limit, progressive page parsing and bounded text fragments |
| Text/Markdown | 5 MiB | Direct text limit |

Extracted text is capped at 1.5 million characters. Parsing can be cancelled, and the interface reports progress. Files beyond the limits should be split before import.

## Security and privacy

Reddline is a static, client side application with no first party backend and no analytics.

Implemented controls include:

- a restrictive Content Security Policy;
- pinned third party script versions with Subresource Integrity;
- SHA-384 verification before PDF.js and JSZip worker code is started;
- direct provider requests only to the configured Claude, OpenAI or Gemini endpoints;
- local API key encryption with a non extractable AES-GCM key when Web Crypto and persistent storage are available;
- explicit warnings when keys can only be kept in memory or plaintext storage;
- size, structure and decompression checks on imported files and restored backups;
- defensive treatment of document and voice text as untrusted content in AI prompts;
- source anchored rewrite validation and user review before changes are accepted.

Client side encryption is not a secure vault. JavaScript running in the page, a compromised browser or device, or a privileged extension could access a key while the app uses it. GitHub Pages also cannot set every recommended HTTP security header.

For a self-hosted deployment, serve only over HTTPS and deliver the CSP as an HTTP response header. Add `frame-ancestors 'none'`, HSTS, `X-Content-Type-Options: nosniff` and a restrictive Permissions Policy. A meta-delivered CSP cannot enforce `frame-ancestors`.

## Run locally

No build step or package installation is required.

```bash
git clone https://github.com/jimliddle/Reddline.git
cd Reddline
python3 -m http.server 8000
```

Open `http://localhost:8000`.

Serving the folder over HTTP(S) is recommended because browsers apply additional restrictions to `file:` pages. Provider APIs may also enforce their own browser and origin policies.

## Contributing

Contributions are welcome. Changes to scanner rules should include positive and negative cases. Every deterministic automatic replacement also needs a grammatical output test. Context dependent transformations should remain Review actions rather than being labelled safe.

Please do not put API keys, private documents, voice samples or sensitive provider responses in an issue or test fixture.

## Licence

Reddline is released under the [GNU Affero General Public License v3.0 or later](https://www.gnu.org/licenses/agpl-3.0.html).
