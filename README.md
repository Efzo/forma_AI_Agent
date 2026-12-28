# Forma — multi-agent research and study workspace

Forma is a multi-agent AI workspace for textbooks, documentation and PDFs. Ask questions and get answers cited to the exact page, practice with quizzes generated from the source, research the live web, or give a goal to an orchestrator agent that plans the work, delegates focused parts to researcher, analyst and reviewer agents, and checks its own output before finishing.

Live: https://forma-ai-agent.vercel.app · A product of Efosa Ojomo Consultancy

## Architecture

- **Task agent (orchestrator).** Plans with `update_plan`, acts through tools and verifies results. Each model turn runs as a durable Vercel Workflow step, within 2–20 turns, 40 tool actions and a 10-minute deadline.
- **Specialist agents.** The orchestrator delegates subtasks to researcher, analyst and reviewer agents through `consult_specialist` (up to three per task). Specialists receive the goal, the subtask, retrieved passages and attachments, and return analysis without running tools.
- **Study tutor agent.** Searches and reads pages within the topic's PDF page range and cites them as [p. N]. Citations to pages it did not retrieve are replaced, and uncited answers are labeled as unverified.
- **Research chat agent.** Uses hosted web search and a page reader, and forces a search when a question asks about current facts.
- **Completion check.** A task can't finish until every plan step is reconciled, every generated file has been read back and citations resolve to real sources.
- **Guardrails.** Uploaded content and tool output are treated as untrusted input, tool arguments are validated against strict schemas, the page reader blocks private networks and checks redirects, and paid model calls are never retried automatically.

**Stack:** Next.js 16, React 19, TypeScript, OpenAI Responses API, Vercel Workflow, Postgres, private Vercel Blob, unpdf.

Forma runs on **Next.js** with React and TypeScript. Deploy the project root to Vercel.

## What is included

- **Book workspaces:** each PDF has a preserved General discussion plus named chapter/topic conversations. Set a PDF page range for each topic, search the topic list, rename conversations, and switch without mixing their histories. Chapter names and ranges are entered by you; Forma does not assume an automatically detected table of contents is correct.
- **Learning continuity:** each conversation has an editable recap, open questions, and a self-assessed “understood” marker. Generate a recap from the previous recap and the latest 30 messages, then review it. Saved notes accompany future tutor questions. The selected conversation and PDF page persist on the server so you can resume from another signed-in browser.
- **Practice and revision:** generate 1, 3, or 5 multiple-choice questions from sampled passages in the selected topic’s page range. Answers remain hidden until a choice is submitted; scoring is deterministic against the generated answer key. Attempts persist, first mistakes remain recorded, and the book-wide revision queue includes missed questions until answered correctly. Questions and explanations are model-generated and still need source inspection.
- **Source inspection:** citations open the exact PDF position in a side reader, with extracted text available alongside the original. Retrieval and page-reading tools enforce the conversation’s page range. Citations to pages not actually retrieved are replaced, and replies without a valid page citation are explicitly marked as unverified explanation. Page citation validation checks source identity, not whether every claim or quiz answer is semantically correct.
- **Live internet access:** Quick chat and agent tasks enable web access by default. They can search for current information, read supplied public website URLs directly (including unindexed pages), and follow returned links. Explicitly current questions in Quick chat trigger web search. Each answer displays actual web usage and source links; a failed lookup is reported as an access failure rather than evidence that a site is nonexistent. You can turn web access off.
- **Quick chat:** use **New conversation** in the top bar or sidebar to start a separate topic with fresh message and attachment context. Previous chats stay in the conversation list, and the last selected saved chat is remembered in the current browser session. Attach documents, text/code files, spreadsheets, images, and screenshots; ask questions and follow up. File references remain available within that conversation, even when older text falls outside the recent model context.
- **Agent tasks:** attach the same file types, optionally select a textbook, and run a bounded plan/tool/result loop. The main agent can consult separate researcher, analyst, or reviewer model calls (up to three per task). Those specialists analyze the supplied subtask and attachments; they do not independently execute tools.
- **Study library:** every uploaded book PDF gets a workspace with a General discussion. Existing discussions retain their full saved history. The library and the **Upload a book** button in chat/tasks open that workspace automatically. The regular **Attach files** control treats a PDF as a document in the current prompt; use **Upload a book** for an organized, searchable study session.
- **Model selection** in chat, study, and agent tasks. The list comes from your OpenAI API project; you can enter an exact API model ID. GPT-6, GPT-5, and GPT-4 variants depend on project access and the model's Responses, vision, file, function-calling, and web-search capabilities. A model listing is not a guarantee of support for every tool. The server reports capability/access errors without exposing provider details. Optionally restrict selection with `OPENAI_ALLOWED_MODELS`.
- **Persistent history:** Postgres stores conversations, book metadata/page text, task progress, and artifact metadata. Private Vercel Blob stores originals and generated files. Vercel Workflow runs indexing and tasks independently of the browser.
- **Workspace access:** a five-minute guest trial and email and password sign-in. Each account has a separate workspace and uses a signed, HttpOnly session cookie.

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

Open http://127.0.0.1:3000. With no Postgres or Blob settings, local development saves records and originals under `.data/` (ignored by Git). Set `SESSION_SECRET` to enable guest access and account sign-in locally. Set `APP_EMAIL` alongside `APP_PASSWORD` to sign in to the existing private workspace. Local development can still run without authentication on loopback when these settings are absent.

Run all commands from the project root. UI components are under `components/`, and server API routes are under `app/api/`.

## Guest and account access

A new browser gets five minutes of guest access starting at its first visit. Reloading keeps the original deadline. At expiry the server requires sign-in. This trial is tied to the browser cookie, so clearing site data or using a different browser starts a separate trial.

Visitors can create an account with an email and password, then sign in again when the seven-day session expires. Each account has its own workspace. Guest work stays separate from account history. Signing in opens the account workspace. Email addresses serve as sign-in identifiers. This flow does not verify email ownership or include password recovery.

## Studying a long textbook

1. Open your book, choose **New conversation**, and name the topic (for example “Chapter 4 — Worked examples”). Add its chapter label and PDF page range.
2. Use **Discuss** for explanations and attachments. **Expand discussion** opens a full-screen reading view for long replies; choose **Back to workspace** or press Escape to return. New answers open at their beginning. Source-page buttons open the PDF or extracted text so you can inspect the evidence.
3. In **Learning notes**, save a recap and unresolved questions. **Generate recap** uses your selected model; notes remain editable. Save edits before changing conversations.
4. In **Practice & review**, generate a quiz for that topic’s page range, choose answers, and revisit missed concepts through **Mistakes across this book**.
5. Return later: the last conversation and PDF page resume automatically. The “understood” marker is your own assessment, not proof of mastery.

Conversation text remains saved, while the tutor receives a bounded recent window plus your saved learning notes and attachments. A generated recap does not read an unlimited history. Quiz generation samples at most ten source pages in a range; it is not an exhaustive assessment of a whole chapter. Recap and quiz generation are explicit paid model operations, not background calls. These records use the existing `forma_records` storage table; no additional database migration is required for this update.

See [PILOT_CHECKLIST.md](PILOT_CHECKLIST.md) for a small learner pilot to evaluate return visits, source accuracy, and usability. Automated checks do not establish learning outcomes or willingness to pay.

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
   | `APP_EMAIL` | Email address for the existing private workspace, if used |
   | `APP_PASSWORD` | Password for the existing private workspace, if used |
   | `SESSION_SECRET` | Random secret of at least 32 characters |
   | `OPENAI_ALLOWED_MODELS` | Optional comma-separated model allowlist |
   | `ADMIN_EMAILS` | Optional comma-separated emails that may open the `/admin` usage page |

   Generate a session secret locally with `openssl rand -hex 32`. Never use `NEXT_PUBLIC_` for these variables. Changing the session secret invalidates all sessions. Changing the owner password invalidates the owner session.

5. With the **intended database URL** configured locally in `.env.local`, run the additive schema migration:

   ```sh
   npm run db:migrate
   ```

   This creates the `forma_records` and `forma_events` tables if missing; requests do not run schema changes. It does not reset an existing database.
6. Deploy. `withWorkflow()` configures durable Workflow routes during the Next.js build. Check that Workflow is enabled/available for the Vercel project and inspect its dashboard for failed runs. Local development uses Workflow's local runtime.
7. Verify the deployed app: sign in, upload a small document and image, ask a question, reload, open the same chat in another signed-in browser, upload a book, wait for **Ready**, request a page explanation, and run an agent task that creates/inspects a file. Confirm the resulting Postgres records and **private** Blob objects. A successful local build does not prove these live integrations.

Uploads on Vercel go directly from the browser to Blob using a server-authorized upload token. Large files do not travel through the function request body. Tokens are limited to a stored, authenticated upload intent's path, type, size, and expiry. Completion verifies the stored object before making it available to models.

Keep preview deployments on a separate database/Blob store if you do not want previews to share production history. Vercel plan quotas, function memory/duration limits, Workflow availability and storage/provider charges still apply. No deployment or cloud resource provisioning occurs just by running the local checks.

## Admin usage page

`/admin` shows how the app is used over the last 7, 30 or 90 days: visits, active workspaces (owner, accounts and guests), guest trials, sign-ins, new accounts, Quick chat, tutor, recap, quiz and upload counts, agent tasks by result, specialist agents consulted by role, web calls, tokens, models used and server errors. It also shows all-time totals from saved data. The same data is available as JSON at `/api/admin/usage?days=30`.

- **Access.** Set `ADMIN_EMAILS` to the email you sign in with. The owner workspace counts when `APP_EMAIL` is listed; a registered account counts when its email is listed. Account emails are not verified, so list only an address you have already registered or that is `APP_EMAIL`. Everyone else, including guests, gets a 404 from both the page and its API. With `ADMIN_EMAILS` unset, nobody can open it in production. Local development without authentication settings opens it on loopback.
- **Recording.** Usage events are stored in the app's own Postgres database (`forma_events`), created by `npm run db:migrate`. Until that table exists, events are skipped silently and the page says so. Events hold only the event type, the anonymous workspace namespace, and counts or labels such as the model ID: no message text, task goals, file names or email addresses. No third-party analytics service is used. Locally without Postgres, events go to `.data/usage-events.jsonl`.
- **Coverage.** Counts start when events start recording. Saved-data totals include earlier activity but not items that were deleted.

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
- `lib/study.ts`: chapter conversations, learning notes, resume positions, recap generation, and quiz/attempt persistence.
- `workflows/`: resumable book indexing and bounded agent execution.
- `scripts/`: additive database schema setup.

References: [OpenAI web search](https://developers.openai.com/api/docs/guides/tools-web-search), [OpenAI file inputs](https://developers.openai.com/api/docs/guides/file-inputs), [model list](https://developers.openai.com/api/reference/resources/models/methods/list), [Vercel storage](https://vercel.com/docs/storage), [private Blob](https://vercel.com/docs/vercel-blob/private-storage), [Workflow for Next.js](https://workflow-sdk.dev/docs/getting-started/next).
