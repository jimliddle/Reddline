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

Dismiss applies to the selected occurrence. Fix all skips dismissed passages in both modes, even when fixes elsewhere move them in the document. AI autofixes preserve dismissed wording inside the same passage; a response that removes or changes its protected placeholder is rejected. The review counts show only active findings. If you change your dismissals while a proposal is being prepared or reviewed, run Fix all again to use the new choices.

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

Documents are saved individually. Saving in one tab cannot replace documents created in another. If two tabs edit the same document, Reddline keeps the newer saved draft and saves the competing edit as a separate document named “(conflict copy)”, including its chat and version history. A notice points you to both drafts in Docs. Changes from other tabs never replace text under your cursor.

Existing documents migrate automatically on first use of this version. Reload older Reddline tabs before continuing to edit so they use the updated save system.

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

The application still runs without a build step or installed packages. To run the development regression tests with Node.js 18 or later:

```bash
npm ci
npm test
```

After editing JavaScript, run `npm run update-script-hashes` to update the Content Security Policy and the integrity hash for `document-store.js`, then run the tests. The document tests cover separate tabs, conflicting edits, in-flight saves, deletion, backup restore, migration, and failed transactions.

Please do not put API keys, private documents, voice samples or sensitive provider responses in an issue or test fixture.

## Licence

Reddline is released under the [GNU Affero General Public License v3.0 or later](https://www.gnu.org/licenses/agpl-3.0.html).
