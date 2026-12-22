# CollabCode — Complete SDE Intern Interview Prep Guide

> **How to use this guide:** Every explanation, file path, symbol name, endpoint, and trade-off below is derived directly from the actual `CollabCode` repository. Read **Part 1** and **Part 7** first to nail your pitch and high-level story, then drill **Parts 2–5** for deep-dive technical rounds, and practice **Part 6** out loud.

---

## PART 1: PROJECT OVERVIEW

### 1. Problem It Solves (2–3 Lines to Say Out Loud)
When developers pair-program or interview remotely and their code breaks, they usually copy-paste errors into an external AI chatbot, paste the answer back, and hope it compiles—because the chatbot never sees the real compiler output or tests its own fix. **CollabCode** combines real-time collaborative editing (CRDT-based), sandboxed code execution across 14 languages, and an **autonomous AI debugging agent** that runs your code, reads the real error, proposes a fix with Google Gemini, **verifies the fix by re-running it**, and waits for human approval before applying a minimal diff to the shared editor.

### 2. Who Is the User & Main User Flow
- **Target Users:** Software engineers pair-programming, technical interviewers & candidates (using host-only / room-lock controls), and students/hackathons collaborating on single-file code snippets.
- **End-to-End User Flow:**
  1. **Sign In / Register:** User lands on `/` (`LandingPage`), signs up or signs in (`/register` or `/login`) using CollabCode's **built-in email/password auth** (`POST /api/auth/register` or `/api/auth/login`, BCrypt + HS256 JWT stored in `localStorage`). While the page loads, `warmUpBackend()` pings `GET /api/health` to wake up the Render free-tier server.
  2. **Dashboard (`/dashboard`):** `AuthProvider` validates the stored JWT via `GET /api/users/me`. User creates a new room (`POST /api/rooms`, gets an 8-character code) or joins an existing one (`POST /api/rooms/join`).
  3. **Enter Room (`/room/:roomCode`):** `EditorPage` joins via REST, then opens **two** WebSocket connections:
     - **Raw Binary WebSocket** (`/ws/yjs/{roomCode}?token=...`) for **Yjs CRDT** document sync + live cursors/awareness.
     - **STOMP WebSocket** (`/ws/stomp`) for room events (language changes, read-only/lock toggles, chat, presence, room deletion).
  4. **Collaborate:** Users type simultaneously in **Monaco Editor** with conflict-free CRDT merging, colored remote cursors, and a **line authorship** gutter showing who wrote each line. They can chat, switch languages, or view/restore **Version History** snapshots.
  5. **Host Controls:** The room creator (host) can toggle **Host-only editing** (`PATCH /api/rooms/{code}/read-only`, enforced on the Yjs relay server), **Lock room** (`PATCH /api/rooms/{code}/lock`), or **Delete room** (`DELETE /api/rooms/{code}`).
  6. **Run Code:** Any member clicks **Run**, sending code + stdin to `POST /api/rooms/execute`, which runs via **`CodeExecutor` → `OnlineCompilerExecutor`** (`api.onlinecompiler.io`) and displays stdout/stderr/compiler output plus execution time and memory. (`WandboxExecutor` is kept as an explicit local-only opt-in via `EXECUTION_PROVIDER=wandbox`.)
  7. **AI Debug Agent:** User opens the **Debug** tab and clicks **Debug with AI Agent** (`POST /api/agent/debug`). The backend runs the code, feeds the real error to **Google Gemini** (`gemini-3.1-flash-lite`), extracts the proposed fix, re-runs it in the sandbox (up to 3 rounds) until it passes (`statusId == 3`), and returns both runs + reasoning. The user reviews the diff and clicks **Approve & Apply**, which applies a **minimal diff** (`replaceSharedText`) to the shared Yjs document so everyone sees it without wiping concurrent edits elsewhere.

### 3. Pitches (First-Person, Conversational)

#### 30-Second Pitch
> "I built **CollabCode**, a real-time collaborative code editor with an autonomous AI debugging agent. Multiple users can join a room with a shareable 8-character code, edit together conflict-free using Yjs CRDTs in Monaco Editor, see each other's cursors and line-by-line authorship, and run code in 14 languages. The highlight is the AI Debug Agent: instead of guessing like a normal chatbot, my backend actually runs the broken code in a sandbox, feeds the real compiler or runtime error to Gemini, re-runs Gemini's proposed fix up to 3 times to verify it passes, and lets the user approve a minimal diff into the shared editor."

#### 2-Minute Explanation
> "CollabCode started from a frustration I had during pair programming and mock interviews: whenever code failed, someone had to copy the code and error into ChatGPT, paste the suggestion back, and often it still wouldn't compile. I wanted to build one workspace where collaboration, execution, and verified AI debugging live together.
>
> On the frontend, I used React 19, TypeScript, and Monaco Editor, backed by **Yjs** for CRDT-based real-time sync. Every keystroke becomes a binary Yjs update sent over a raw WebSocket to my Spring Boot backend. Since there isn't a maintained Java Yjs library to merge CRDTs on the server, I designed a custom relay (`YjsRoom`) that stores an in-memory base snapshot plus an ordered update log. Clients periodically send full state snapshots with an `ack` sequence number so the server can safely compact the log without ever dropping an edit, and persist dirty snapshots to PostgreSQL (hosted on Neon) every 60 seconds, on last-user-leave, and on shutdown.
>
> Alongside the binary Yjs socket, I run a STOMP-over-WebSocket channel for chat, presence, language sync, and host controls like locking the room or enabling host-only editing—which is enforced server-side on the Yjs relay, not just in the UI. For authentication, I originally used Clerk, then replaced it with my own stateless **Spring Security + BCrypt + HS256 JWT** auth (`AuthController` + `JwtService`), removing external OAuth redirects, dev-key limits, and Turnstile CAPTCHA issues while making the codebase over 600 lines simpler.
>
> For code execution, I put execution behind a **`CodeExecutor` interface** with **OnlineCompiler.io** as the production provider (after discovering Wandbox's Cloudflare protection blocks Render's shared outbound IPs with HTTP 403), while keeping Wandbox strictly as a local-only opt-in. And for the flagship **Debug Agent** (`AgentDebugService`), the backend runs a closed loop: execute original code → send code + real error to Gemini (`gemini-3.1-flash-lite`) → extract fix → re-execute to verify `Accepted` status → retry up to 3 times. Only after the user clicks Approve does the frontend apply a minimal prefix/suffix diff as a single atomic Yjs transaction, preserving everyone else's edits and line authorship."

---

## PART 2: TECH STACK AND WHY

### 1. Complete Inventory (Verified from `pom.xml`, `package.json`, `application.yml`, `DockerFile`, `vercel.json`)

| Layer | Technology / Library | Version / Detail | Where Used |
|---|---|---|---|
| **Backend Language** | Java | 21 (Eclipse Temurin JDK/JRE) | `backend/pom.xml`, `backend/DockerFile` |
| **Backend Framework** | Spring Boot | 3.3.5 (`web`, `websocket`, `security`, `data-jpa`, `validation`, `oauth2-resource-server`) | `backend/pom.xml` |
| **Build & Boilerplate** | Maven + Lombok | Maven 3.9, Lombok 1.18.42 | `backend/pom.xml` |
| **Database** | PostgreSQL (hosted on **Neon**) | JDBC + Hibernate (`ddl-auto: validate`) + `schema.sql` | `application.yml`, `schema.sql` |
| **Auth (Backend)** | Spring Security + `BCryptPasswordEncoder` + Nimbus HS256 JWT | `JWT_SECRET`, default 7-day expiry (`604800` s) | `SecurityConfig.java`, `JwtService.java`, `AuthService.java`, `AuthController.java` |
| **AI SDK** | Google Gen AI SDK (`com.google.genai:google-genai`) | v1.68.0, default model `gemini-3.1-flash-lite` | `GeminiService.java`, `application.yml` |
| **Code Execution** | **OnlineCompiler.io API** (default) + **Wandbox** (local-only opt-in) | Java 21 `java.net.http.HttpClient`, 14 languages behind `CodeExecutor` | `CodeExecutor.java`, `OnlineCompilerExecutor.java`, `WandboxExecutor.java`, `CodeExecutionService.java` |
| **Frontend Framework** | React + TypeScript + Vite | React 19.2.6, TS ~6.0.2, Vite 8.0.12 | `frontend/package.json` |
| **Styling & Motion** | Tailwind CSS v4 + `motion` | `@tailwindcss/vite` 4.3.0, `motion` 14.0.0 | `frontend/package.json` |
| **Editor & CRDT** | Monaco Editor + Yjs | `monaco-editor` 0.55.1, `yjs` 13.6.31, `y-monaco` 0.1.6, `y-protocols` 1.0.7, `lib0` 0.2.117 | `frontend/package.json` |
| **STOMP & HTTP Client** | `@stomp/stompjs` + `axios` + `react-router-dom` | `@stomp/stompjs` 7.3.0, `axios` 1.17.0, `react-router-dom` 7.17.0 | `frontend/package.json` |
| **Testing** | JUnit 5, Mockito, Spring MockMvc, Vitest | `93` backend unit/smoke tests, `9` cross-stack E2E tests, `10` frontend unit tests | `pom.xml`, `package.json` |
| **Hosting / Deploy** | **Vercel** (Frontend), **Render** via Docker (Backend), **Neon** (Postgres) | `vercel.json`, `backend/DockerFile` | Root config |

### 2. Why Each Major Choice Fits & Alternatives Considered

- **Spring Boot (Java 21) vs. Node.js/Express:** Strong typing, Spring Security JWT integration, built-in STOMP message broker + raw `BinaryWebSocketHandler` in one process, `@Scheduled` background jobs, and clean JPA transactions.
- **Yjs (CRDT) vs. OT or Full-Text Broadcast:** CRDTs guarantee eventual consistency without a central transformation server, handle offline edits cleanly, and store author `clientID`s inside `Y.Item`s—giving us **line authorship** for free.
- **Dual WebSockets (Raw Binary `/ws/yjs/*` + STOMP `/ws/stomp`):** Keeps binary keystroke frames compact while using STOMP's pub/sub topics for chat, presence, language, and room events.
- **Built-in BCrypt + HS256 JWT vs. Clerk / Auth0:** Earlier I used Clerk, which caused dev-key warnings, `accounts.dev` bounce-tracking notices, and Cloudflare Turnstile/CSP errors on custom sign-up flows. Replacing Clerk with Spring Security's built-in Nimbus JWT encoder/decoder and `BCryptPasswordEncoder` required **zero new Maven dependencies**, dropped 600+ lines of code, and gave us full control over auth and 7-day token lifetimes.
- **OnlineCompiler.io behind `CodeExecutor` vs. Wandbox / Self-hosted Judge0:** Wandbox is behind Cloudflare, which returns HTTP `403` to Render's shared outbound IPs, and Render's 512 MB free tier can't host Docker-in-Docker sandboxes. Putting execution behind `CodeExecutor` with OnlineCompiler.io (API-key authenticated, all 14 languages verified against live `/api/compilers/`) solves cloud reliability while keeping `WandboxExecutor` as an opt-in local provider.
- **PostgreSQL (Neon) vs. MongoDB / Redis:** Relational foreign keys (`owner_id`, `room_id`, `ON DELETE CASCADE`, unique `(room_id, user_id)`) plus `BYTEA` binary snapshots fit PostgreSQL cleanly.

### 3. Choices an Interviewer Might Challenge & Strong Answers

1. **"Why Java/Spring Boot if Yjs is a JavaScript library?"**
   - *Answer:* "I chose Spring Boot for strong typing, Spring Security, JPA transactions, and unified REST + STOMP + Scheduled jobs. To bridge the missing Java Yjs merger, I built `YjsRoom` as an authoritative base snapshot + ordered update log with client-acked compaction so the server never drops an edit."
2. **"Why store the JWT in `localStorage` instead of an `HttpOnly` cookie?"**
   - *Answer:* "Because the frontend (Vercel) and backend (Render) live on different domains and both WebSockets read the token in JS (`CONNECT` header for STOMP, query param for `/ws/yjs`). `localStorage` is simple for cross-origin SPA + WS apps, though in production with a shared parent domain I'd move to `HttpOnly; Secure; SameSite` cookies with CSRF protection and short-lived access tokens + refresh tokens."
3. **"Why replace Clerk with custom JWT auth?"**
   - *Answer:* "Clerk's development instance added `accounts.dev` bounce-tracking warnings, strict dev limits, and Turnstile CAPTCHA issues on custom flows. Moving to Spring Security + BCrypt + Nimbus HS256 JWT reused dependencies already in `pom.xml`, eliminated external auth failures, and simplified the codebase by over 600 lines."
4. **"Why did you build a `CodeExecutor` interface instead of calling OnlineCompiler directly?"**
   - *Answer:* "I hit real vendor lock-in when Wandbox's Cloudflare protection blocked Render's IPs with HTTP 403 and stale compiler IDs caused HTTP 500s. Abstracting execution behind `CodeExecutor` let me switch production to OnlineCompiler.io via `EXECUTION_PROVIDER` while keeping Wandbox strictly as a local-only opt-in—with zero automatic fallback so misconfigurations fail loudly."

---

## PART 3: ARCHITECTURE AND STRUCTURE

### 1. Folder Structure

#### Backend (`backend/src/main/java/com/collabcode/`)
- `config/` — `SecurityConfig` (HS256 JWT decoder, `BCryptPasswordEncoder`, CORS, public `/api/auth/**` & `/api/health`), `RawWebSocketConfig` (`/ws/yjs/*`, 8 MB binary buffer), `StompWebSocketConfig` (`/ws/stomp`, `/topic` broker, `/app` prefix), `WebConfig` & `RateLimitInterceptor`.
- `security/` — `JwtService` (signs/verifies HS256 JWTs via Nimbus using SHA-256-derived HMAC key from `JWT_SECRET`, plus `extractUserId(Jwt)`).
- `controller/` — `AuthController` (`/api/auth/register`, `/api/auth/login`), `RoomController` (room CRUD, join, lock, read-only, snapshots, chat history, execute), `AgentController` (`/api/agent/test`, `/api/agent/debug`), `UserController` (`/api/users/me`, `/api/health`), `GlobalExceptionHandler`.
- `service/` — `AuthService` (registration/login + BCrypt), `RoomService` (lifecycle, 8-char code generation, membership/owner checks, TTL expiry), `DocumentService` (save/prune up to 30 snapshots, language persistence), `PresenceService`, `ChatHistoryService`, `CodeExecutor` (interface), `OnlineCompilerExecutor` (default), `WandboxExecutor` (local-only opt-in), `CodeExecutionService` (facade), `GeminiService` (lazy thread-safe Google Gen AI `Client`), `AgentDebugService` (3-round debug-verify loop), `RoomExpiryScheduler`.
- `websocket/` & `websocket/yjs/` — `YjsWebSocketHandler`, `YjsRoomManager`, `YjsRoom`, `YjsProtocol`, `StompAuthChannelInterceptor`, `StompPresenceController`, `StompPrincipal`.
- `model/`, `repository/`, `dto/`, `event/`, `exception/`.

#### Frontend (`frontend/src/`)
- `pages/` — `LandingPage`, `LoginPage`, `RegisterPage`, `DashboardPage`, `EditorPage`.
- `collab/` — `CollabSession`, `authorship.ts`, `textEdits.ts`, `monacoSetup.ts`.
- `services/` — `authService.ts` (`login`, `register`, `me`, `localStorage` token helpers), `api.ts` (Axios + Bearer JWT + 401 redirect + Render wakeup notice), `collaborationService.ts`, `roomService.ts`, `executionService.ts`, `agentService.ts`.
- `contexts/` — `AuthContext`, `WebSocketContext`, `ThemeContext`.
- `hooks/` — `useCollaboration`, `usePresence`, `useDismiss`.
- `components/` — `CollaborativeEditor`, `AgentDebugPanel`, `AgentPanel`, `OutputPanel`, `ChatPanel`, `ActiveUsersPanel`, `HistoryModal`, `EditorToolbar`, `Navbar`, `ProtectedRoute`, `auth/AuthPageLayout.tsx`, `ui/`.

### 2. High-Level Architecture Diagram

```mermaid
flowchart LR
    Browser["Browser (React 19 + Monaco + Yjs)<br/>Hosted on Vercel"]
    Backend["Spring Boot 3.3 (Java 21)<br/>Hosted on Render (Docker)"]
    DB[("PostgreSQL<br/>(Neon)")]
    OnlineCompiler["OnlineCompiler.io API<br/>(Default Runner)"]
    Wandbox["Wandbox API<br/>(Local-Only Opt-In)"]
    Gemini["Google Gemini API<br/>(gemini-3.1-flash-lite)"]

    Browser -- "REST /api/auth/* & /api/* (HS256 JWT)" --> Backend
    Browser <-- "Binary WS /ws/yjs/{room} (Yjs + Awareness)" --> Backend
    Browser <-- "STOMP WS /ws/stomp (Chat, Presence, Events)" --> Backend

    Backend -- "JPA / JDBC (Users, Rooms, Snapshots)" --> DB
    Backend -- "POST /api/run-code-sync/" --> OnlineCompiler
    Backend -. "EXECUTION_PROVIDER=wandbox" .-> Wandbox
    Backend -- "GenAI SDK generateContent" --> Gemini
```

### 3. Core Feature Traces (End-to-End)

#### Trace A: Sign Up / Sign In → Authenticated Room Join
1. User submits **Create Account** in `AuthPageLayout.tsx` (with `username`, `email`, `password`, `confirmPassword`).
2. `AuthContext.register()` calls `authService.register()` → `POST /api/auth/register`.
3. `AuthController` → `AuthService.register()` normalizes email, checks uniqueness (`409` if duplicate), hashes password via `BCryptPasswordEncoder`, saves `User`, signs HS256 JWT (`sub = user.id`, 7-day expiry) via `JwtService`, returns `{ token, user }`.
4. `authService` stores the token in `localStorage` (`collabcode-auth-token`); Axios interceptor attaches `Authorization: Bearer <token>` on all subsequent calls.
5. `EditorPage` calls `POST /api/rooms/join`, then opens `/ws/yjs/{roomCode}?token=...` and `/ws/stomp` (`Authorization: Bearer ...` in `CONNECT` frame).

#### Trace B: Collaborative Keystroke & Line Authorship
1. User types in Monaco → `y-monaco`'s `MonacoBinding` updates `yText`.
2. `CollabSession.registerAuthorOnFirstEdit` records `String(doc.clientID) -> { username, name, color }` in `authors` (`Y.Map`) on first local edit.
3. `CollaborationProvider.handleDocUpdate` sends `[0][update]` (`MSG_UPDATE`) over `/ws/yjs/{roomCode}`.
4. `YjsWebSocketHandler` → `YjsRoom.applyUpdate()` enforces `readOnly && !owner`, appends `Entry(seq, peerId, update)`, broadcasts to peers, and records `seq` in each peer's `sentSeqs`.
5. Remote clients apply with `Y.applyUpdate(doc, payload, this)` (origin prevents echo loop), and debounced `computeLineAuthors(yText)` (120 ms) updates Monaco gutter decorations.

#### Trace C: AI Debug Agent + Code Execution
1. User clicks **Debug with AI Agent** (`AgentDebugPanel.tsx`) → `POST /api/agent/debug` (rate-limited 6/min/user).
2. `AgentDebugService.debug()` checks `isExecutable(language)`, runs original code via `CodeExecutionService` → active `CodeExecutor` (`OnlineCompilerExecutor` by default).
3. If already `Accepted` (`3`) with no hint, or `STATUS_NOT_RUN` (`0`, e.g., `429` or missing key), returns early.
4. Loops up to `MAX_ITERATIONS = 3`: builds prompt (code ≤ 12k chars, error ≤ 2k chars, non-public Java `class Main` hint) → calls `GeminiService` (`gemini-3.1-flash-lite`) → extracts `REASONING:` + first fenced code block → re-runs fix via `CodeExecutionService` until `statusId == 3`.
5. On **Approve & Apply**, `replaceSharedText(yText, proposedFix, 'ai-fix')` applies a single minimal prefix/suffix diff inside one Yjs transaction.

### 4. Complete REST & WebSocket API Reference

#### REST Endpoints
| Method & Path | Auth | Purpose | Request / Response |
|---|---|---|---|
| `GET /api/health` | Public | Liveness check (wakes Render) | `{"status": "ok"}` |
| `POST /api/auth/register` | Public | Create user (BCrypt) | `{username, email, password}` → `201 {token, user}` / `409` |
| `POST /api/auth/login` | Public | Sign in | `{email, password}` → `200 {token, user}` / `401` |
| `GET /api/users/me` | JWT | Signed-in user profile | `{"id", "username", "email"}` |
| `POST /api/rooms` | JWT | Create room | `{"name"}` → `RoomResponse` |
| `POST /api/rooms/join` | JWT | Join room by code | `{"roomCode"}` → `RoomResponse` |
| `GET /api/rooms` | JWT | User's non-expired rooms | `List<RoomResponse>` |
| `GET /api/rooms/{roomCode}` | JWT + Member | Room details | `RoomResponse` |
| `DELETE /api/rooms/{roomCode}` | JWT + Host | Delete room | `204` (+ STOMP broadcast) |
| `PATCH /api/rooms/{roomCode}/lock` | JWT + Host | Lock/unlock room | `{"locked"}` → `{"locked"}` |
| `PATCH /api/rooms/{roomCode}/read-only` | JWT + Host | Host-only editing | `{"readOnly"}` → `{"readOnly"}` |
| `GET /api/rooms/{roomCode}/snapshots` | JWT + Member | Snapshot metadata | `List<SnapshotDTO>` |
| `GET /api/rooms/{roomCode}/snapshots/{id}` | JWT + Member | Base64 snapshot bytes | `{"data", "language"}` |
| `GET /api/rooms/{roomCode}/chat` | JWT + Member | Recent chat (≤ 100) | `List<ChatMessageDTO>` |
| `POST /api/rooms/execute` | JWT (20/min) | Run code (`CodeExecutor`) | `{code (<=64k), language, stdin (<=64k)}` → `ExecuteCodeResponse` |
| `POST /api/agent/test` | JWT (6/min) | Ask AI (Gemini) | `{"prompt"}` → `{"response"}` |
| `POST /api/agent/debug` | JWT (6/min) | AI debug-verify loop | `{code (<=16k), language, errorContext (<=1k)}` → `AgentDebugResponse` |

#### WebSocket Endpoints
- **Binary Yjs Socket:** `/ws/yjs/{roomCode}?token=<JWT>&name=...&imageUrl=...` (`0 UPDATE`, `1 AWARENESS`, `2 SNAPSHOT`, `3 BASE`; close codes `4401`, `4403`, `4404`).
- **STOMP Socket:** `/ws/stomp` (`Authorization: Bearer <JWT>` on `CONNECT`; `/app/room/{code}/{join|language|chat}`; `/topic/room/{code}/{presence|room-state|user-joined|language|chat|lock|readonly|room-deleted}`).

### 5. Database Schema (`schema.sql`)
- `users` (`id PK`, `username UK`, `email UK`, `password_hash`, `clerk_user_id UK nullable (legacy)`, `created_at`)
- `rooms` (`id PK`, `room_code UK`, `name`, `owner_id FK`, `is_locked`, `is_read_only`, `created_at`, `last_active_at`, `expires_at +48h`)
- `room_participants` (`id PK`, `room_id FK`, `user_id FK`, `UNIQUE(room_id, user_id)`, `joined_at`)
- `document_snapshots` (`id PK`, `room_id FK`, `document_data BYTEA`, `language`, `snapshot_label`, `updated_at`) — composite index `(room_id, updated_at DESC)` and `MAX_SNAPSHOTS = 30`.

---

## PART 4: IMPORTANT CODE I MUST KNOW

1. **`YjsRoom.java`** — Authoritative base snapshot + ordered `ArrayDeque` update log, peer `sentSeqs` tracking, `ack`-based compaction (including solo-editor extension across consecutive self-authored entries), and server-side `readOnly` rejection.
2. **`AgentDebugService.java`** — Closed-loop debug-verify cycle (`MAX_ITERATIONS = 3`, 12k code cap, 2k error cap, early exit on `Accepted` without hint or `STATUS_NOT_RUN`, regex code-block extraction, non-public Java `class Main` hint).
3. **`JwtService.java` & `AuthService.java`** — SHA-256-derived HS256 key, Nimbus `JwtEncoder`/`JwtDecoder` shared across REST + both WebSockets, BCrypt password hashing, `409` duplicate checks, `401` invalid credentials.
4. **`CodeExecutor.java` & `OnlineCompilerExecutor.java`** — Strategy pattern selected via `@ConditionalOnProperty(app.execution.provider)`. Sends `Authorization: <key>` + `{ compiler, code, input }` to `/api/run-code-sync/`, maps all 14 verified compiler IDs, handles `429` (`Retry-After`), `404` invalid key, `124` TLE, `137` memory limit, `153` output flood, `-1` sandbox failure.
5. **`CollaborationProvider` (`collaborationService.ts`)** — Binary WS client with exponential backoff reconnect, `pushFullState()` on reconnect (offline/restart recovery), periodic 20s snapshots with `ack`, `origin = this` echo suppression.
6. **`diffText` & `replaceSharedText` (`textEdits.ts`)** — $O(N)$ prefix/suffix trim preserving UTF-16 surrogate pairs; applies AI fixes & snapshot restores as one minimal atomic Yjs transaction.
7. **`computeLineAuthors` (`authorship.ts`)** — Walks `ytext._start` `Y.Item` linked list, counts non-whitespace chars per `(line, clientID)`, groups multi-tab sessions by `username`.

### Key Data Structures, Concurrency & Scheduled Jobs
- **Concurrency:** `synchronized` methods on `YjsRoom` & `PresenceService`; `ConcurrentWebSocketSessionDecorator` (10s send timeout, 16 MB buffer); double-checked lazy init on `GeminiService`, `OnlineCompilerExecutor`, and `WandboxExecutor`.
- **Sliding-window rate limiter (`RateLimitInterceptor`):** `ConcurrentHashMap<String, Deque<Long>>`, $O(1)$ amortized (20 runs/min, 6 AI calls/min).
- **Scheduled jobs:** `YjsRoomManager.flushAll()` (every 60s + last leave + `@PreDestroy`) and `RoomExpiryScheduler.cleanupExpiredRooms()` (hourly cron, 48h inactivity TTL).
- **Caching:** **Not implemented** (no Redis; `StompAuthChannelInterceptor` only caches allowed room codes per WS session).

---

## PART 5: WEAKNESSES AND IMPROVEMENTS

| Issue | Current Code | Production Answer ("In production I would...") |
|---|---|---|
| **1. JWT in `localStorage` & Yjs WS URL** | Token stored in `localStorage`, passed as `?token=` on `/ws/yjs/*`. | "Switch to `HttpOnly; Secure; SameSite` cookies on a shared parent domain with short-lived access tokens + refresh tokens, and exchange a one-time WS ticket over REST instead of putting JWTs in query strings." |
| **2. Single-Instance In-Memory State** | `YjsRoomManager`, `PresenceService`, `ChatHistoryService`, `RateLimitInterceptor`, and STOMP `SimpleBroker` live in JVM memory. | "Use sticky sessions hashed by `roomCode` for Yjs, externalize STOMP to RabbitMQ/Redis, and move presence, chat, and rate limits to Redis." |
| **3. Blocking `AgentDebugService` Thread** | Up to 4 sandbox + 3 Gemini sync HTTP calls block a Tomcat thread. | "Enable Java 21 virtual threads or make `/api/agent/debug` async (`202` + `jobId`), streaming step progress over STOMP/SSE." |
| **4. Unbounded `YjsRoom` Log / In-Memory Maps** | `updates` relies on client snapshots; `RateLimitInterceptor.hits` & `PresenceService.userInfo` don't evict stale entries. | "Enforce max update/log caps per room, WebSocket rate limits, and TTL-bounded Caffeine/Redis maps." |
| **5. No Room Membership Check on `/execute` or `/agent/debug`** | Authenticated & rate-limited per user, not tied to a room. | "Require and validate `roomCode` membership and track per-room quotas." |
| **6. `RoomService.getUserRooms` N+1 Query** | Loops calling `findByRoomId` and `getLanguage` per room. | "Replace with a single JPQL/SQL join projection or batch `IN` query." |
| **7. No Password Reset / Email Verification** | Removed when migrating off Clerk. | "Add email verification and time-limited single-use password-reset tokens via an email provider (e.g., Resend/SES)." |
| **8. Stale Legacy Schema Column** | `users.clerk_user_id` remains nullable for backward compatibility. | "Drop it in a versioned Flyway migration once no legacy rows need referencing." |

### What Exists in Tests
- **Backend (`mvn test`):** `93` tests passing (`ApplicationSmokeTest`, `AuthServiceTest`, `RoomControllerTest`, `RoomServiceTest`, `AgentDebugServiceTest`, `OnlineCompilerExecutorTest`, `CodeExecutionServiceTest`, `RateLimitInterceptorTest`, `StompAuthChannelInterceptorTest`, `YjsWebSocketHandlerTest`, `YjsRoomTest`, `YjsRoomManagerTest`).
- **Cross-stack WebSocket E2E (`-De2e=true`):** `YjsRelayE2ETest` + `frontend/e2e/collab.e2e.test.ts` — **9/9 passing** (concurrent edits, offline recovery, server restart, read-only enforcement, `4401` retry, large docs, persistence).
- **Frontend (`npm test`):** `10/10` passing (`authorship.test.ts`, `textEdits.test.ts`), ESLint 0 errors, `tsc -b && vite build` clean.
- **Missing:** React component tests, Testcontainers Postgres migration tests, and k6/Gatling load tests.

---

## PART 6: INTERVIEW QUESTIONS (40+ with First-Person Model Answers)

> `★` = Most likely to be asked in an SDE Intern onsite interview.

### a) Basic and Overview
1. **★ Tell me about CollabCode in 60 seconds.** — *"CollabCode is a real-time collaborative code editor built with React, Monaco, Yjs, and Spring Boot. Teams edit code together conflict-free with live cursors and line authorship, chat, and run code in 14 languages via OnlineCompiler.io. Its flagship feature is an AI Debug Agent that runs broken code, feeds the real error to Gemini, verifies its fix by re-running it up to 3 times, and waits for human approval before applying a minimal diff."*
2. **What problem does CollabCode solve vs. copy-pasting into ChatGPT?** — *"External chatbots never see the real compiler error and never test their own answer. CollabCode closes that loop inside the shared room while keeping a human in control."*
3. **Walk me through a first-time user's journey.** — *"On load, the app pings `/api/health` to wake Render. The user registers with username, email, and password (`POST /api/auth/register`), gets a 7-day HS256 JWT, creates/joins an 8-char room, and opens both `/ws/yjs/{code}` and `/ws/stomp`."*
4. **What host controls exist?** — *"Host-only editing (`readOnly`, enforced server-side in `YjsRoom`), room lock (blocks newcomers while letting existing members reconnect), and delete room (cascades DB rows and notifies clients via STOMP)."*
5. **What happens to inactive rooms?** — *"Rooms expire 48 hours after `last_active_at`; every snapshot save extends `expires_at` by 48 hours, and an hourly `@Scheduled` job (`RoomExpiryScheduler`) deletes expired rooms and broadcasts `room-deleted`."*

### b) Tech Stack and Design Decisions
6. **★ Why Yjs (CRDT) over OT or broadcasting full text?** — *"Full-text broadcasting loses concurrent edits. Yjs merges deterministically without a central transform server, survives offline edits, and stores the author `clientID` per character so line authorship comes straight out of the document."*
7. **★ Why Spring Boot (Java) if Yjs is a JavaScript library?** — *"Spring Boot gave me strong typing, Spring Security JWT handling, JPA transactions, and built-in STOMP + raw binary WebSockets. I bridged the missing Java Yjs merger with `YjsRoom`'s base snapshot + update log + `ack` compaction."*
8. **★ Why two WebSockets (`/ws/yjs` and `/ws/stomp`)?** — *"Yjs emits frequent compact binary frames; keeping them on a raw WebSocket avoids JSON/Base64 overhead while STOMP gives us built-in pub/sub topics for chat, presence, and room events."*
9. **★ Why did you replace Clerk with your own JWT auth?** — *"Clerk's dev instance produced `accounts.dev` bounce-tracking warnings, strict limits, and Turnstile CAPTCHA issues on custom sign-up flows. Spring Security + BCrypt + Nimbus HS256 JWT reused existing Maven deps, deleted 600+ lines, and eliminated third-party auth friction."*
10. **★ Why OnlineCompiler.io behind `CodeExecutor` instead of Wandbox?** — *"In production, Cloudflare in front of Wandbox blocked Render's shared outbound IPs with HTTP 403, and stale Wandbox compiler IDs broke Python/Go with HTTP 500. Abstracting behind `CodeExecutor` let me run OnlineCompiler.io in production (all 14 languages supported) while keeping Wandbox strictly as a local-only opt-in."*
11. **Why PostgreSQL (Neon) instead of MongoDB?** — *"Relational constraints (`owner_id`, `UNIQUE(room_id, user_id)`, `ON DELETE CASCADE`) and `BYTEA` snapshots fit PostgreSQL naturally."*

### c) Deep Dive Code & Logic
12. **★ Explain `YjsRoom` compaction and why it never drops an edit.** — *"Every peer tracks `sentSeqs` of every `BASE`/`UPDATE` frame sent to it. On `MSG_SNAPSHOT(ack, state)`, the server maps `ack` to `coveredSeq`, extends through consecutive self-authored entries, and only replaces `base` and deletes log entries `<= coveredSeq` when `coveredSeq > baseSeq`."*
13. **★ How does a solo editor's log compact if the server doesn't echo a peer's own updates back?** — *"`applySnapshot` walks forward in `updates` after `coveredSeq` and advances it for every contiguous entry authored by `peerId`, since the sender's own `Y.Doc` already contains those updates."*
14. **★ Explain the `AgentDebugService` loop.** — *"Checks `isExecutable`, runs original code, exits early if `Accepted` with no hint or `STATUS_NOT_RUN`, then loops up to 3 times: prompt Gemini (`gemini-3.1-flash-lite`) with truncated code/error → extract `REASONING:` + first code block → verify via `CodeExecutionService` until `statusId == 3`."*
15. **★ How do you apply an approved AI fix without wiping concurrent edits?** — *"`replaceSharedText` computes the minimal prefix/suffix `diffText` (preserving UTF-16 surrogate pairs) and applies delete+insert inside one atomic Yjs transaction. `AgentDebugPanel` also warns if the document changed while the agent was running."*
16. **How does `JwtService` work?** — *"Derives a 256-bit HMAC key from `JWT_SECRET` via SHA-256, signs HS256 JWTs with Nimbus `JwtEncoder` (`sub` = local `user.id`, `username`, `email`, 7-day expiry), and shares the same `JwtDecoder` bean across REST, Yjs WS, and STOMP WS."*
17. **How does `OnlineCompilerExecutor` distinguish invalid keys, rate limits, and timeouts?** — *"Per the official OpenAPI spec: HTTP `429` returns `Rate Limited` (including `Retry-After`), HTTP `404` logs an invalid-key configuration error, `exit_code == 124` maps to `Time Limit Exceeded`, `137` to memory/kill, `153` to output flood, and `-1` to sandbox `Internal Error`."*
18. **How does line authorship work without extra DB tables?** — *"`computeLineAuthors` walks `ytext._start` `Y.Item`s and tallies non-whitespace chars per `(line, clientID)`. Each editor registers `clientID -> user` in a shared `Y.Map`, so authorship syncs live and persists inside snapshots."*
19. **How do you prevent echo loops on remote Yjs updates?** — *"Applying remote frames passes `this` as transaction origin; `handleDocUpdate` returns early without sending `MSG_UPDATE` when `origin === this`."*
20. **How does `PresenceService` handle multiple tabs?** — *"Tracks `roomCode -> (username -> openConnectionCount)` and broadcasts only on `0 → 1` and `1 → 0` transitions."*
21. **Why force LF line endings in Monaco?** — *"CRLF vs. LF would shift character offsets by 1 per line between Windows and Unix users, causing remote edits and cursors to drift."*

### d) System Design & Scaling
22. **★ What breaks first at 100K users and how would you scale?** — *"Single 512 MB Render instance (in-memory rooms + blocking agent threads), Neon connection pool limits, and OnlineCompiler concurrency limits. I'd add sticky sessions hashed by `roomCode` for Yjs, RabbitMQ/Redis STOMP relay, Redis for presence/chat/rate-limits, async job queue for `AgentDebugService`, PgBouncer + read replicas, and autoscaling execution workers."*
23. **How do multiple backend instances share STOMP & Yjs state?** — *"Consistent-hashing load balancer routes all peers of the same `roomCode` to one Yjs node; STOMP switches from `SimpleBroker` to `StompBrokerRelay` over RabbitMQ."*
24. **How would you make `/api/agent/debug` non-blocking?** — *"Return `202 Accepted` with a `jobId`, run the loop on worker threads/queue, and stream each iteration's status over STOMP or SSE."*
25. **How would you prevent huge documents from exhausting RAM?** — *"Currently capped at 8 MB binary WS frames; in production I'd add per-room log-byte limits, gzip snapshots, and move large `BYTEA` blobs to object storage (S3)."*

### e) Database & API
26. **★ Walk through your schema and snapshot pruning.** — *"`users`, `rooms`, `room_participants`, `document_snapshots` with `ON DELETE CASCADE`. Dirty bases flush every 60s, on last leave, and shutdown; `DocumentService.pruneSnapshots` retains at most 30 snapshots per room."*
27. **What is the N+1 query in `RoomService.getUserRooms`?** — *"`toRoomResponse` queries participants and latest language per room inside a stream; I'd replace it with a single join projection."*
28. **Why `open-in-view: false`?** — *"Prevents lazy-loading outside transactions and avoids holding DB connections open during response serialization."*
29. **Why did you keep `clerk_user_id` nullable in `schema.sql`?** — *"So existing Neon databases stayed compatible with Hibernate `ddl-auto: validate` after switching to built-in JWT auth, without requiring a risky destructive migration."*

### f) Security
30. **★ How is host-only mode enforced?** — *"Server-side inside `YjsRoom.applyUpdate` and `applySnapshot` (`if (readOnly && !sender.owner) return false`), and in `StompPresenceController` for language changes—not just in the React UI."*
31. **★ How do you authenticate WebSockets without custom HTTP headers?** — *"STOMP sends `Authorization: Bearer <JWT>` inside the `CONNECT` frame (`StompAuthChannelInterceptor`). Raw Yjs WS sends `?token=<JWT>` (`YjsWebSocketHandler`). Both use the same `JwtService.decoder()`."*
32. **How do you stop cross-room data leaks?** — *"`RoomService.requireMember` guards room/snapshot/chat REST endpoints; `getSnapshotForRoom` checks `snapshot.room.id == room.id`; `StompAuthChannelInterceptor` checks `RoomAccess.canAccess()` on every `SUBSCRIBE`/`SEND`."*
33. **How are passwords and API keys protected?** — *"BCrypt hashing via `BCryptPasswordEncoder`; `JWT_SECRET`, `GEMINI_API_KEY`, and `ONLINECOMPILER_API_KEY` are backend-only env vars (`backend/.env` is git-ignored). Execution (20/min) and AI (6/min) endpoints are rate-limited per user."*
34. **What about XSS in remote cursor names or chat?** — *"Cursor colors are validated against `^#[0-9a-fA-F]{6}$`, names are CSS-escaped into `content:` (never `innerHTML`), and React auto-escapes chat text."*

### g) Tricky Follow-Ups & Debugging Stories
35. **★ How did you debug Wandbox working locally but returning HTTP 403 on Render?** — *"I logged the truncated error response body on HTTP ≥ 400. Render logs showed Cloudflare's HTML 403 block page—proving it was an outbound IP block on Render, not my auth or env vars. Meanwhile checking Wandbox's `list.json` also caught two removed compiler IDs (`cpython-3.13.8`, `go-1.23.2`). That led me to introduce `CodeExecutor` and move production to OnlineCompiler.io."*
36. **★ Why did your Gemini model timeout, and how did you pick `gemini-3.1-flash-lite`?** — *"I benchmarked the models listed for my API key: `gemini-3.6-flash` timed out (>20s), `3.5-flash` returned `503`, `2.5-flash` returned `404`, while `gemini-3.1-flash-lite` answered cleanly in ~1.8s. I made it the default and kept `GEMINI_MODEL` configurable."*
37. **★ What happens if the backend restarts while users are editing?** — *"`@PreDestroy` flushes dirty rooms on graceful shutdown. Even on a sudden crash, `CollaborationProvider` reconnects with exponential backoff and calls `pushFullState()`, recovering un-flushed edits from clients."*
38. **Why does `CodeExecutor` NOT automatically fall back to Wandbox on Render?** — *"Automatic fallback hides misconfigurations (like a missing API key) and wastes up to 45s per request hitting a Cloudflare 403. Explicit config selection (`EXECUTION_PROVIDER`) makes failures immediately obvious."*
39. **How did you test your custom Yjs relay?** — *"With `YjsRelayE2ETest`: it boots the real Java server and drives it using the real TypeScript `CollaborationProvider` in Node 22 across 9 scenarios (concurrent edits, offline recovery, restart, read-only, `4401` retry, >8 KB docs, persistence)."*

### h) Behavioural Questions
40. **★ Biggest technical challenge you solved?** — *"Late joiners seeing missing/misplaced lines because they only got a 30s-old DB snapshot. I redesigned `YjsRoom` with a base state + ordered update log and client-acked compaction so every joiner gets 100% of edits."*
41. **A production bug that surprised you?** — *"Three real ones: Wandbox's Cloudflare 403 specifically on Render IPs, stale Wandbox compiler IDs causing 500s, and `gemini-3.6-flash` timing out while `gemini-3.1-flash-lite` responded in <2s."*
42. **A deliberate trade-off you made?** — *"Replacing Clerk with built-in BCrypt + JWT simplified the app by 600+ lines and removed third-party auth failures, at the cost of deferring OAuth and email-based password reset."*
43. **What would you build next?** — *"Async streaming AI debug progress over STOMP, Redis-backed presence/chat/rate-limits for horizontal scaling, and refresh tokens with `HttpOnly` cookies."*

---

## PART 7: QUICK REVISION SHEET (One-Page Cheat Sheet)

### Key Numbers
- **14** runnable languages (all 14 mapped on OnlineCompiler.io), **20** editor languages.
- **3** max AI debug iterations; **12,000** code chars & **2,000** error chars sent to Gemini (`gemini-3.1-flash-lite`).
- **8-char** room codes (`ABCDEFGHJKLMNPQRSTUVWXYZ23456789`); **48h** inactivity TTL.
- **7 days** (`604800` s) default HS256 JWT lifetime.
- **20s** client snapshot interval, **60s** server DB flush interval, **30** max snapshots/room, **100** max chat messages/room.
- **20/min** execute rate limit; **6/min** AI rate limit per user.
- **8 MB** max binary WS frame; **512 MB** Render container (`-XX:MaxRAMPercentage=75`).
- **Tests:** **93** backend unit/smoke, **9** cross-stack E2E, **10** frontend unit.

### Key Files
- **Auth:** `SecurityConfig.java`, `JwtService.java`, `AuthService.java`, `AuthController.java`, `authService.ts`, `AuthContext.tsx`, `AuthPageLayout.tsx`
- **Sync:** `YjsRoom.java`, `YjsRoomManager.java`, `YjsWebSocketHandler.java`, `YjsProtocol.java`, `collaborationService.ts`, `collabSession.ts`, `authorship.ts`, `textEdits.ts`
- **Execution & AI:** `CodeExecutor.java`, `OnlineCompilerExecutor.java`, `WandboxExecutor.java`, `CodeExecutionService.java`, `AgentDebugService.java`, `GeminiService.java`, `AgentDebugPanel.tsx`

### 5 Lines to Remember Before Walking In
1. *"CollabCode doesn't just generate code—it runs it, feeds the real error to Gemini, verifies the fix by re-running it, and applies a minimal diff only after human approval."*
2. *"Because there's no maintained Java Yjs library, `YjsRoom` keeps a base snapshot plus an ordered update log, compacted safely using client `ack` frame counts."*
3. *"I replaced Clerk with Spring Security + BCrypt + Nimbus HS256 JWT—reusing existing dependencies, removing 600+ lines, and eliminating third-party auth/CAPTCHA warnings."*
4. *"When Cloudflare blocked Wandbox on Render with HTTP 403, I introduced a `CodeExecutor` interface and switched production to OnlineCompiler.io (all 14 languages), keeping Wandbox strictly as a local-only opt-in."*
5. *"To scale past one instance, I'd add sticky sessions by `roomCode` for Yjs, move STOMP/presence/chat/rate-limits to Redis, and make the AI debug loop async via a queue."*
