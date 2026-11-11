# Forma — study, chat, and agent workspace

Forma runs on **Next.js** with React and TypeScript. Deploy the project root to Vercel.

## What is included

- **Live internet access:** Quick chat and agent tasks enable web access by default. They can search for current information, read supplied public website URLs directly (including unindexed pages), and follow returned links. Explicitly current questions in Quick chat trigger web search. Each answer displays actual web usage and source links; a failed lookup is reported as an access failure rather than evidence that a site is nonexistent. You can turn web access off.
- **Quick chat:** attach documents, text/code files, spreadsheets, images, and screenshots; ask questions and follow up. File references remain available within the conversation, even when older text falls outside the recent model context.
- **Agent tasks:** attach the same file types, optionally select a textbook, and run a bounded plan/tool/result loop. The main agent can consult separate researcher, analyst, or reviewer model calls (up to three per task). Those specialists analyze the supplied subtask and attachments; they do not independently execute tools.
- **Study library:** every uploaded book PDF gets a separate discussion named after the file. The library and the **Upload a book** button in chat/tasks open that discussion automatically. The regular **Attach files** control treats a PDF as a document in the current prompt; use **Upload a book** for an organized, searchable study session.
- **Model selection** in chat, study, and agent tasks. The list comes from your OpenAI API project; you can enter an exact API model ID. GPT-6, GPT-5, and GPT-4 variants depend on project access and the model's Responses, vision, file, function-calling, and web-search capabilities. A model listing is not a guarantee of support for every tool. The server reports capability/access errors without exposing provider details. Optionally restrict selection with `OPENAI_ALLOWED_MODELS`.
- **Persistent history:** Postgres stores conversations, book metadata/page text, task progress, and artifact metadata. Private Vercel Blob stores originals and generated files. Vercel Workflow runs indexing and tasks independently of the browser.
- **Personal authentication:** a password-protected, single-owner workspace with a signed, HttpOnly session cookie. Production APIs fail closed when authentication is not configured. This is not a multi-user application; everyone with the workspace password shares its data.

## Run locally

Requires Node.js 22 LTS or newer.

```sh
npm ci
cp .env.example .env.local
```

Set `OPENAI_API_KEY` privately in `.env.local`; optionally set `OPENAI_MODEL`. Start from the project root:

```sh
npm run dev
```

Open http://127.0.0.1:3000. With no Postgres or Blob settings, local development saves records and originals under `.data/` (ignored by Git). Set `APP_PASSWORD` and a long `SESSION_SECRET` to test sign-in locally. Local development can run without authentication on loopback; production requires it.

Run all commands from the project root. UI components are under `components/`, and server API routes are under `app/api/`.

## Deploy to Vercel

1. Import this repository with **Root Directory set to the project root**, framework **Next.js**, build command `npm run build`.
2. Connect a Postgres database through Vercel Marketplace (for example Neon). Set `DATABASE_URL` to the provider's pooled connection URL, retaining its recommended TLS parameters. Vercel's former Postgres product is now accessed through database integrations.
3. Create/connect a **private** Vercel Blob store. Confirm `BLOB_READ_WRITE_TOKEN` is available to the app. Use a private store for the documents; public Blob URLs are unsuitable here.
4. Add these server-only environment variables to the intended deployment environment:

   | Variable | Purpose |
   | --- | --- |
   | `OPENAI_API_KEY` | Your paid API project key |
   | `OPENAI_MODEL` | Default exact model ID; defaults to `gpt-5.4-mini` |
   | `DATABASE_URL` | Postgres connection URL |
   | `BLOB_READ_WRITE_TOKEN` | Private Blob store token |
   | `APP_PASSWORD` | Strong password for your personal workspace |
   | `SESSION_SECRET` | Random secret of at least 32 characters |
   | `OPENAI_ALLOWED_MODELS` | Optional comma-separated model allowlist |

   Generate a session secret locally with `openssl rand -hex 32`. Never use `NEXT_PUBLIC_` for these variables. Changing the password or session secret invalidates existing sessions.

5. With the **intended database URL** configured locally in `.env.local`, run the additive schema migration:

   ```sh
   npm run db:migrate
   ```

   This creates the `forma_records` table if missing; requests do not run schema changes. It does not reset an existing database.
6. Deploy. `withWorkflow()` configures durable Workflow routes during the Next.js build. Check that Workflow is enabled/available for the Vercel project and inspect its dashboard for failed runs. Local development uses Workflow's local runtime.
7. Verify the deployed app: sign in, upload a small document and image, ask a question, reload, open the same chat in another signed-in browser, upload a book, wait for **Ready**, request a page explanation, and run an agent task that creates/inspects a file. Confirm the resulting Postgres records and **private** Blob objects. A successful local build does not prove these live integrations.

Uploads on Vercel go directly from the browser to Blob using a server-authorized upload token. Large files do not travel through the function request body. Tokens are limited to a stored, authenticated upload intent's path, type, size, and expiry. Completion verifies the stored object before making it available to models.

Keep preview deployments on a separate database/Blob store if you do not want previews to share production history. Vercel plan quotas, function memory/duration limits, Workflow availability and storage/provider charges still apply. No deployment or cloud resource provisioning occurs just by running the local checks.

## Books, file limits, and costs

- Book PDFs: up to **100 MB**, **2,000 pages**, **20 million extracted characters**, and **100,000 characters per page**. Indexing runs in resumable batches of 40 pages. Complex PDFs may exceed platform resource limits even within these caps; split them into volumes if needed.
- Other attachments: **20 MB per file**, **eight different files / 40 MB** total model attachment context per conversation or task. Screenshots accept PNG, JPEG, WebP, and GIF; animated or unsupported images may be rejected by the provider. Drop files anywhere in Quick chat, a new Agent task, or an open Study conversation, or paste a screenshot into the message box. The attachment buttons remain available. A single PDF dropped on the Study library adds a textbook (up to 100 MB); other library attachments wait for you to open a book. In an open book, dropped PDFs are question attachments. Attachments remain saved with your question and available to later follow-ups, including after older messages leave the model's recent text window.
- Workspace uploads: up to **500 file records / 2 GB**, including pending uploads. You can permanently remove documents through the attachment manager and remove books from the library. Removing a referenced file makes it unavailable to future follow-ups. Deleting a chat does not silently delete originals shared by saved tasks.
- Model input types include PDF, text/Markdown/code, Word/RTF/ODT, PowerPoint, CSV/TSV/Excel, and supported images. Office files provide extracted text; embedded diagrams may need a separate screenshot or a PDF copy. Spreadsheet inputs may be summarized by the provider and are not a guarantee of exhaustive row analysis.
- Study retrieval uses page text, not whole-book visual analysis. Scanned books require OCR before upload. Page citations refer to PDF positions. You can attach a separate screenshot of a diagram to a study question. Chat, tutor, and task attachments use direct file/image inputs; large files can consume substantial model context and incur higher cost.
- Long conversations remain saved on the server; only a bounded recent text window is sent to the model. Attachments remain available across follow-ups. Saved history is not unlimited model memory.
- Tasks: 2 concurrent runs, 2–20 model turns, at most 40 tool actions, 10-minute deadline checked between turns/actions, 12 generated files, 50,000 characters/file, 8,192 output tokens/model request. Up to three specialist calls also consume tokens and time. Cancellation stops subsequent actions; an in-flight model request may finish and be billed. Paid model calls are not automatically retried.
- Tutor: up to four model calls/question. PDF indexing itself does not call OpenAI. Relevant passages, chat inputs, attachments, and task tool results go to OpenAI when used. Requests set `store:false`; provider retention policies still apply. Workflow execution metadata and server records are also stored by the configured infrastructure.

Public page reading extracts HTML/text with a 20-second timeout, five-redirect limit, 2 MB response limit, and bounded excerpts. It does not render JavaScript, sign in, bypass bot protection, or submit forms. Redirects and DNS answers are checked, and connections are pinned to validated public addresses. Private/local networks and credential-bearing URLs are blocked. Some sites therefore cannot be read; this is disclosed. Quick chat allows up to four model rounds and six page reads within a 220-second answer deadline. Hosted search and model calls can incur API charges. Selected models must support the enabled tools; unsupported models return a clear error.

Web access improves access to current evidence; it does not guarantee correctness. Models can make mistakes. Inspect important evidence and generated code. The agent can research, calculate, create files, and inspect their text. It cannot run code, send messages, purchase, deploy, or change external accounts.

## History and local data

Local development stores saved tasks, conversations, uploaded files, and book indexes in `.data/`. Back up that directory to preserve your local workspace. Keep `.env.local` private; it contains your local server configuration.

Browser-only chats and study discussions import once when opening the new app on the **same browser origin**. A different hostname or port cannot read another origin's local storage. The library's **Transfer history** control exports/imports browser records explicitly when changing origin. If the original library book is absent, an imported book discussion appears in Quick chat so its text remains accessible; it cannot retrieve that PDF until the matching original library data is also moved. Do not assume the cloud has your old local history until it has been imported and verified.

## Checks

```sh
npm test
npm run typecheck
npm run build
```

Tests use temporary local storage and mocked model responses: no paid API calls. They cover file type/size/signature checks, multimodal request content, real PDF text extraction, dedicated book discussions, retrieval/citation identity, history merge/retry behavior, persistence serialization, authentication, model validation, artifact isolation, deterministic arithmetic, and the multi-turn agent loop.

## Main implementation

- `app/`: Next.js pages, authentication page, and API routes.
- `components/`: retained study/chat/task UI with shared uploads and model controls.
- `lib/store.ts`: Postgres records and local development storage adapter.
- `lib/files.ts`: private Blob/local files and model attachment parts.
- `lib/web.ts`, `lib/chat.ts`, `lib/web-evidence.ts`: public page reading, live chat tools, and source citations.
- `lib/books.ts`, `lib/tutor.ts`: page retrieval and grounded tutoring.
- `workflows/`: resumable book indexing and bounded agent execution.
- `scripts/`: additive database schema setup.

References: [OpenAI web search](https://developers.openai.com/api/docs/guides/tools-web-search), [OpenAI file inputs](https://developers.openai.com/api/docs/guides/file-inputs), [model list](https://developers.openai.com/api/reference/resources/models/methods/list), [Vercel storage](https://vercel.com/docs/storage), [private Blob](https://vercel.com/docs/vercel-blob/private-storage), [Workflow for Next.js](https://workflow-sdk.dev/docs/getting-started/next).
