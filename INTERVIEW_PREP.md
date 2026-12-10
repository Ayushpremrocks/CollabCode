# CollabCode — Complete SDE Intern Interview Prep Guide

> **How to use this guide:** Every explanation, file path, symbol name, endpoint, and trade-off below is derived directly from the actual `CollabCode` repository. Read **Part 1** and **Part 7** first to nail your pitch and high-level story, then drill **Parts 2–5** for deep-dive technical rounds, and practice **Part 6** out loud.

---

## PART 1: PROJECT OVERVIEW

### 1. Problem It Solves (2–3 Lines to Say Out Loud)
When developers pair-program or interview remotely and their code breaks, they usually copy-paste errors into an external AI chatbot, paste the answer back, and hope it compiles—because the chatbot never sees the real compiler output or tests its own fix. **CollabCode** combines real-time collaborative editing (CRDT-based), sandboxed code execution across 14 languages, and an **autonomous AI debugging agent** that runs your code, reads the real error, proposes a fix with Google Gemini, **verifies the fix by re-running it**, and waits for human approval before applying a minimal diff to the shared editor.

### 2. Who Is the User & Main User Flow
- **Target Users:** Software engineers pair-programming, technical interviewers & candidates (using host-only / room-lock controls), and students/hackathons collaborating on single-file code snippets.
- **End-to-End User Flow:**
  1. **Sign In:** User lands on `/` (`LandingPage`), clicks Sign In (`/login` or `/register`) handled by **Clerk** (Google OAuth / email). While the page loads, `warmUpBackend()` pings `GET /api/health` to wake up the Render free-tier server.
  2. **Dashboard (`/dashboard`):** `AuthProvider` calls `GET /api/users/me` to auto-provision/fetch the local PostgreSQL `User` record. User creates a new room (`POST /api/rooms`, gets an 8-character code) or joins an existing one (`POST /api/rooms/join`).
  3. **Enter Room (`/room/:roomCode`):** `EditorPage` joins via REST, then opens **two** WebSocket connections:
     - **Raw Binary WebSocket** (`/ws/yjs/{roomCode}?token=...`) for **Yjs CRDT** document sync + live cursors/awareness.
     - **STOMP WebSocket** (`/ws/stomp`) for room events (language changes, read-only/lock toggles, chat, presence, room deletion).
  4. **Collaborate:** Users type simultaneously in **Monaco Editor** with conflict-free CRDT merging, colored remote cursors, and a **line authorship** gutter showing who wrote each line. They can chat, switch languages, or view/restore **Version History** snapshots.
  5. **Host Controls:** The room creator (host) can toggle **Host-only editing** (`PATCH /api/rooms/{code}/read-only`, enforced on the Yjs relay server), **Lock room** (`PATCH /api/rooms/{code}/lock`), or **Delete room** (`DELETE /api/rooms/{code}`).
  6. **Run Code:** Any member clicks **Run**, sending code + stdin to `POST /api/rooms/execute`, which compiles/runs via **Wandbox** and displays stdout/stderr/compiler output.
  7. **AI Debug Agent:** User opens the **Debug** tab and clicks **Debug with AI Agent** (`POST /api/agent/debug`). The backend runs the code, feeds the real error to **Google Gemini**, extracts the proposed fix, re-runs it in Wandbox (up to 3 rounds) until it passes (`statusId == 3`), and returns both runs + reasoning. The user reviews the diff and clicks **Approve & Apply**, which applies a **minimal diff** (`replaceSharedText`) to the shared Yjs document so everyone sees it without wiping concurrent edits elsewhere.

### 3. Pitches (First-Person, Conversational)

#### 30-Second Pitch
> "I built **CollabCode**, a real-time collaborative code editor with an autonomous AI debugging agent. Multiple users can join a room with a shareable 8-character code, edit together conflict-free using Yjs CRDTs in Monaco Editor, see each other's cursors and line-by-line authorship, and run code in 14 languages. The highlight is the AI Debug Agent: instead of just guessing like a normal chatbot, my backend actually runs the broken code in a sandbox, feeds the real compiler or runtime error to Gemini, re-runs Gemini's proposed fix up to 3 times to verify it compiles and passes, and then lets the user approve a minimal diff into the shared editor."

#### 2-Minute Explanation
> "CollabCode started from a frustration I had during pair programming and mock interviews: whenever code failed, someone had to copy the code and error into ChatGPT, paste the suggestion back, and often it still wouldn't compile. I wanted to build a single workspace where collaboration, execution, and verified AI debugging live together.
>
> On the frontend, I used React 19, TypeScript, and Monaco Editor, backed by **Yjs** for CRDT-based real-time sync. Every keystroke becomes a binary Yjs update sent over a raw WebSocket to my Spring Boot backend. Since there isn't a maintained Java Yjs library to merge CRDTs on the server, I designed a custom relay (`YjsRoom`) that stores an in-memory base snapshot plus an ordered update log. Clients periodically send full state snapshots with an `ack` sequence number so the server can safely compact the log without ever dropping an edit, and persist dirty snapshots to PostgreSQL (hosted on Neon) every 60 seconds, on last-user-leave, and on shutdown.
>
> Alongside the binary Yjs socket, I run a STOMP-over-WebSocket channel for chat, presence, language sync, and host controls like locking the room or enabling host-only editing—which is enforced server-side on the Yjs relay, not just in the UI. Authentication uses Clerk JWTs validated on both REST and WebSockets via Clerk's JWKS endpoint.
>
> Finally, for code execution I integrate with Wandbox's sandboxed compilers, and for the flagship **Debug Agent** (`AgentDebugService`), the backend runs a closed loop: execute original code → send code + actual error to Gemini → extract the fix → re-execute to verify `Accepted` status → retry up to 3 iterations if it still fails. Only after the user clicks Approve does the frontend compute a minimal prefix/suffix diff and apply it as a single atomic Yjs transaction, preserving everyone else's edits and line authorship."

---

## PART 2: TECH STACK AND WHY

### 1. Complete Inventory (Verified from `pom.xml`, `package.json`, `application.yml`, `DockerFile`, `vercel.json`)

| Layer | Technology / Library | Version / Detail | Where Used |
|---|---|---|---|
| **Backend Language** | Java | 21 (Eclipse Temurin JDK/JRE) | `backend/pom.xml`, `backend/DockerFile` |
| **Backend Framework** | Spring Boot | 3.3.5 (`web`, `websocket`, `security`, `data-jpa`, `validation`, `oauth2-resource-server`) | `backend/pom.xml` |
| **Build & Boilerplate** | Maven + Lombok | Maven 3.9, Lombok 1.18.42 | `backend/pom.xml` |
| **Database** | PostgreSQL (hosted on **Neon**) | JDBC + Hibernate (`ddl-auto: validate`) + `schema.sql` | `application.yml`, `schema.sql` |
| **Auth (Backend)** | Clerk JWT via `NimbusJwtDecoder` (OAuth2 Resource Server) | JWKS URI validation (`CLERK_JWKS_URI`) | `SecurityConfig.java`, `ClerkJwtValidator.java` |
| **AI SDK** | Google Gen AI SDK (`com.google.genai:google-genai`) | v1.68.0, default model `gemini-3.6-flash` | `GeminiService.java`, `application.yml` |
| **Code Execution** | Wandbox Public API (`https://wandbox.org/api/compile.json`) | Java 21 `java.net.http.HttpClient`, 14 languages | `CodeExecutionService.java` |
| **Frontend Framework** | React + TypeScript + Vite | React 19.2.6, TS ~6.0.2, Vite 8.0.12 | `frontend/package.json` |
| **Styling & Motion** | Tailwind CSS v4 + `motion` | `@tailwindcss/vite` 4.3.0, `motion` 14.0.0 | `frontend/package.json` |
| **Editor & CRDT** | Monaco Editor + Yjs | `monaco-editor` 0.55.1, `yjs` 13.6.31, `y-monaco` 0.1.6, `y-protocols` 1.0.7, `lib0` 0.2.117 | `frontend/package.json` |
| **STOMP & HTTP Client** | `@stomp/stompjs` + `axios` + `react-router-dom` | `@stomp/stompjs` 7.3.0, `axios` 1.17.0, `react-router-dom` 7.17.0 | `frontend/package.json` |
| **Auth (Frontend)** | `@clerk/clerk-react` | v5.61.9 | `frontend/package.json` |
| **Testing** | JUnit 5, Mockito, Spring MockMvc, Vitest | Vitest 5.1.1 (unit + cross-stack E2E) | `pom.xml`, `package.json` |
| **Hosting / Deploy** | **Vercel** (Frontend), **Render** via Docker (Backend), **Neon** (Postgres) | `vercel.json`, `backend/DockerFile` | Root config |

### 2. Why Each Major Choice Fits & Alternatives Considered

- **Spring Boot (Java 21) vs. Node.js/Express:**
  - *Why it fits:* Strong type safety, mature Spring Security OAuth2/JWKS integration, built-in STOMP message broker + raw `BinaryWebSocketHandler` in one process, `@Scheduled` background jobs, and clean JPA transactions for room/ownership checks.
  - *Alternative:* Node.js (which has native `yjs` and `y-websocket` libraries). Using Node would have allowed server-side Yjs merging, whereas in Java we solved this with `YjsRoom`'s base + update log + client-acked compaction.
- **Yjs (CRDT) vs. Operational Transformation (OT) or Last-Write-Wins:**
  - *Why it fits:* CRDTs guarantee eventual consistency without a central transformation server. Even if users go offline or edit the same line concurrently, Yjs merges deterministically. Plus, every character in `Y.Text` stores the author's `clientID`, giving us **line authorship** for free inside the document!
  - *Alternative:* OT (used by Google Docs, requires complex central server transform logic) or naive full-text broadcast (overwrites concurrent edits).
- **Two WebSockets (Raw Binary `/ws/yjs/*` + STOMP `/ws/stomp`) vs. One:**
  - *Why it fits:* Yjs speaks compact binary frames (`lib0` encoding), which would be wasteful to Base64-encode inside JSON STOMP frames. STOMP gives us pub/sub topics (`/topic/room/{code}/chat`, `/presence`, `/language`, `/lock`, `/readonly`, `/room-deleted`) out of the box.
- **PostgreSQL (Neon) vs. MongoDB / Redis:**
  - *Why it fits:* Rooms, Users, and RoomParticipants are relational (foreign keys, `ON DELETE CASCADE`, unique `(room_id, user_id)` constraints). `BYTEA` column in `document_snapshots` stores binary Yjs states cleanly.
- **Clerk vs. Custom JWT Auth:**
  - *Why it fits:* Offloads OAuth (Google), password resets, and session management. Backend stays stateless by verifying Clerk's RS256 JWTs against Clerk's JWKS URL.
- **Wandbox vs. Self-hosted Docker Judge0:**
  - *Why it fits:* Running arbitrary untrusted code securely requires isolated sandboxes (cgroups/seccomp/containers). Render's free tier (512 MB RAM) cannot host Docker-in-Docker sandboxes. Wandbox provides a free, keyless sandboxed compiler API for 14 languages.

### 3. Choices an Interviewer Might Challenge & Strong Answers

1. **"Why Java/Spring Boot if Yjs is a JavaScript library and there's no Java Yjs?"**
   - *Answer:* "I chose Spring Boot for its strong typing, Spring Security JWKS validation, and unified REST + STOMP + Scheduled tasks architecture. To bridge the missing Java Yjs merger, I designed `YjsRoom` as an authoritative base-state + ordered update log with client-acknowledged compaction (`ack` = count of `BASE` + `UPDATE` frames applied). That way the server never needs to parse CRDT internals, yet late joiners get 100% of edits and log size stays bounded."
2. **"Why two separate WebSocket connections instead of multiplexing?"**
   - *Answer:* "Yjs uses raw `ArrayBuffer` binary frames for low-latency keystroke sync, while STOMP uses text frames with topic routing for chat, presence, and room-state events. Keeping them separate avoids Base64-encoding every keystroke and lets us use Spring's built-in `SimpleBroker` for pub/sub topics."
3. **"Why call Wandbox (an external public API) instead of running code yourself?"**
   - *Answer:* "Executing untrusted user code safely requires container/namespace isolation. Since the backend runs in a 512 MB Render container, running compilers locally would be both a security risk (RCE) and an OOM risk. Wandbox isolates execution externally, and I wrapped it behind `CodeExecutionService` with a 45s timeout and per-user rate limiting (20 req/min) so it's easy to swap for a self-hosted Judge0 cluster later."
4. **"Why store chat history and presence in memory instead of PostgreSQL or Redis?"**
   - *Answer:* "Rooms are ephemeral (48-hour TTL) and the app runs on a single backend instance, so `ConcurrentHashMap` + `ArrayDeque` (capped at 100 messages/room) avoids DB write overhead on every chat message. If we scaled horizontally to multiple instances, I would move `ChatHistoryService`, `PresenceService`, `RateLimitInterceptor`, and the STOMP broker to Redis."

---

## PART 3: ARCHITECTURE AND STRUCTURE

### 1. Folder Structure

#### Backend (`backend/src/main/java/com/collabcode/`)
- `config/` — `SecurityConfig` (Clerk JWKS + CORS + stateless REST), `RawWebSocketConfig` (`/ws/yjs/*`, 8 MB binary buffer), `StompWebSocketConfig` (`/ws/stomp`, `/topic` broker, `/app` prefix), `WebConfig` & `RateLimitInterceptor` (sliding-window per-user rate limits).
- `controller/` — `RoomController` (room CRUD, join, lock, read-only, snapshots, chat history, execute), `AgentController` (`/api/agent/test`, `/api/agent/debug`), `UserController` (`/api/users/me`, `/api/health`), `GlobalExceptionHandler` (maps exceptions to safe JSON `{"error": "..."}`).
- `service/` — `RoomService` (lifecycle, 8-char code generation, membership/owner checks, TTL expiry), `DocumentService` (save/prune up to 30 snapshots, language persistence), `UserProvisioningService` (race-safe auto-provisioning from Clerk JWT), `PresenceService` (connection-counted online users), `ChatHistoryService` (in-memory ring buffer of 100 msgs/room), `CodeExecutionService` (Wandbox HTTP client + status mapping), `GeminiService` (lazy thread-safe Google Gen AI `Client`), `AgentDebugService` (3-round debug-verify loop), `RoomExpiryScheduler` (hourly `@Scheduled` cleanup).
- `websocket/` & `websocket/yjs/` — `YjsWebSocketHandler` (binary WS auth + frame dispatch), `YjsRoomManager` (room map, 60s `@Scheduled` flush, `@PreDestroy` flush, event listeners), `YjsRoom` (base + update log + compaction + awareness), `YjsProtocol` (binary frame constants + `lib0` varint/varstring encoder/decoder), `StompAuthChannelInterceptor` (STOMP `CONNECT` JWT auth + `SUBSCRIBE`/`SEND` room membership check), `StompPresenceController` (`/join`, `/language`, `/chat`).
- `model/` & `repository/` — JPA entities (`User`, `Room`, `RoomParticipant`, `DocumentSnapshot`) and Spring Data JPA repositories.
- `dto/`, `event/`, `exception/`, `security/` — Request/response DTOs, Spring application events (`RoomDeleted`, `RoomReadOnlyChanged`), `RoomNotFoundException`, `ClerkJwtValidator`.

#### Frontend (`frontend/src/`)
- `pages/` — `LandingPage`, `LoginPage`, `RegisterPage`, `DashboardPage`, `EditorPage`.
- `collab/` — `CollabSession` (owns `Y.Doc`, `Y.Text`, `Y.Map` for authors, `Awareness`, `CollaborationProvider`), `authorship.ts` (walks `Y.Text._start` items to compute per-line authors), `textEdits.ts` (minimal prefix/suffix diff `diffText` + `replaceSharedText`), `monacoSetup.ts`.
- `services/` — `api.ts` (Axios instance, Clerk token injection, 401 retry on cold start, slow-request wakeup banner), `collaborationService.ts` (`CollaborationProvider` binary WS client + reconnect/backoff + snapshot acking), `roomService.ts`, `executionService.ts`, `agentService.ts`.
- `contexts/` — `AuthContext` (Clerk + `/api/users/me`), `WebSocketContext` (`@stomp/stompjs` client), `ThemeContext`.
- `hooks/` — `useCollaboration`, `usePresence`, `useDismiss`.
- `components/` — `CollaborativeEditor` (Monaco + `y-monaco` + dynamic CSS for cursors & line authorship), `AgentDebugPanel` (debug UI + approval gate), `AgentPanel` (Ask AI), `OutputPanel`, `ChatPanel`, `ActiveUsersPanel`, `HistoryModal`, `EditorToolbar`, `Navbar`, `ProtectedRoute`, `ui/` (custom dialogs/toasts/popovers).

### 2. High-Level Architecture Diagram

```mermaid
flowchart LR
    Browser["Browser (React 19 + Monaco + Yjs)<br/>Hosted on Vercel"]
    Clerk["Clerk Auth<br/>(JWKS + OAuth)"]
    Backend["Spring Boot 3.3 (Java 21)<br/>Hosted on Render (Docker)"]
    DB[("PostgreSQL<br/>(Neon)")]
    Wandbox["Wandbox API<br/>(Sandboxed Compilers)"]
    Gemini["Google Gemini API<br/>(gemini-3.6-flash)"]

    Browser -- "Sign in / Get JWT" --> Clerk
    Browser -- "REST /api/* (Bearer JWT)" --> Backend
    Browser <-- "Binary WS /ws/yjs/{room} (Yjs + Awareness)" --> Backend
    Browser <-- "STOMP WS /ws/stomp (Chat, Presence, Events)" --> Backend

    Backend -- "Verify JWT (JWKS)" --> Clerk
    Backend -- "JPA / JDBC (Users, Rooms, Snapshots)" --> DB
    Backend -- "HTTP POST compile.json" --> Wandbox
    Backend -- "GenAI SDK generateContent" --> Gemini
```

### 3. Core Feature Traces (End-to-End)

#### Trace A: Collaborative Keystroke & Line Authorship
1. **User types in Monaco:** `CollaborativeEditor.tsx` binds Monaco's model to `yText` via `y-monaco`'s `MonacoBinding`.
2. **Local Yjs Transaction:** `CollabSession.registerAuthorOnFirstEdit` (`collabSession.ts`) fires on `afterTransaction`, and on the user's first local text edit writes `{ username, name, color }` under `String(doc.clientID)` in `authors` (`Y.Map`).
3. **Send Binary Update:** `CollaborationProvider.handleDocUpdate` (`collaborationService.ts`) receives the `Uint8Array` update and sends `[0][update]` (`MSG_UPDATE`) over `/ws/yjs/{roomCode}`.
4. **Server Relay:** `YjsWebSocketHandler.handleBinaryMessage` reads byte `0` (`MSG_UPDATE`) and calls `YjsRoom.applyUpdate(sessionId, body)`. If `readOnly && !sender.owner`, it rejects and returns `false`. Otherwise it assigns `seq = nextSeq++`, appends to `updates` (`ArrayDeque`), and broadcasts `[0][update]` to all other peers in the room, recording `seq` in each peer's `sentSeqs`.
5. **Remote Client Applies & Renders:** Receiving browser's `CollaborationProvider.handleMessage` calls `Y.applyUpdate(doc, payload, this)` (passing `this` as origin so it doesn't echo back). `MonacoBinding` updates Monaco, and `CollaborativeEditor.tsx`'s debounced `yText.observe(schedule)` (120 ms) calls `computeLineAuthors(yText)` to update the colored gutter bars.

#### Trace B: AI Debug Agent (Closed-Loop Verification + Approval)
1. **Click "Debug with AI Agent":** `AgentDebugPanel.tsx` (`handleRunAgent`) reads `getCode()` and calls `agentService.debugCode()` → `POST /api/agent/debug`.
2. **Rate Limit & Auth:** `SecurityConfig` validates the Clerk JWT; `RateLimitInterceptor` checks the `agent` sliding window (max 6/min per user).
3. **Agent Loop (`AgentDebugService.debug`):**
   - Checks `CodeExecutionService.isExecutable(language)`.
   - Runs original code via `CodeExecutionService.execute()` → Wandbox HTTP POST. If `statusId == 3` (Accepted) and no user hint was given, returns early ("nothing to fix").
   - Loops up to `MAX_ITERATIONS = 3`: builds structured prompt (code capped at 12k chars, error capped at 2k chars) → calls `GeminiService.generate(prompt)` → extracts `REASONING:` and first fenced code block (`CODE_BLOCK_PATTERN`) → runs proposed fix in Wandbox. If `statusId == 3`, breaks with `success = true`; otherwise feeds the new error into the next iteration.
4. **Human Approval Gate:** Frontend receives `AgentDebugResponse`, displays reasoning, Initial vs. Verification execution blocks, and Original/Fix views. When user clicks **Approve & Apply**, `openApproveDialog()` checks if `getCode()` changed while the agent was running (warning the user if so). On confirm, `handleApprove()` calls `replaceSharedText(yText, result.proposedFix, 'ai-fix')`, which computes `diffText(current, next)` and applies **one atomic delete+insert** to `yText`, syncing to all collaborators while preserving edits outside the changed region.

#### Trace C: Host Toggles Host-Only (Read-Only) Mode
1. **Host clicks toggle:** `EditorPage.tsx` (`handleToggleReadOnly`) calls `PATCH /api/rooms/{roomCode}/read-only` with `{ readOnly: true/false }`.
2. **Backend Auth & Persistence:** `RoomController.setReadOnly` calls `RoomService.setReadOnly`, which runs inside `@Transactional`, verifies `room.getOwner().getId().equals(userId)` (throwing `SecurityException` → `403` if not host), saves `room.readOnly`, and publishes `RoomEvents.RoomReadOnlyChanged`.
3. **Relay & STOMP Sync:**
   - `YjsRoomManager.onReadOnlyChanged` (`@TransactionalEventListener`) updates `YjsRoom.setReadOnly(true)` in memory so the binary relay immediately rejects non-host `MSG_UPDATE` and `MSG_SNAPSHOT` frames.
   - `RoomController` broadcasts `{ readOnly, toggledBy }` to `/topic/room/{roomCode}/readonly` via `SimpMessagingTemplate`.
4. **UI Update:** Collaborators' `EditorPage` STOMP subscription updates `isReadOnly`, making Monaco `readOnly` and calling `session.setCanEdit(false)`. When host turns it off later, `session.setCanEdit(true)` calls `provider.pushFullState()` to resync any edits that may have been rejected locally.

### 4. Complete REST & WebSocket API Reference

All REST endpoints except `/api/health` require `Authorization: Bearer <Clerk JWT>`.

#### REST Endpoints
| Method & Path | Purpose | Request Body / Params | Response Shape |
|---|---|---|---|
| `GET /api/health` | Public liveness check (wakes Render) | None | `{"status": "ok"}` |
| `GET /api/users/me` | Get/provision current user | None | `{"id", "username", "clerkUserId"}` |
| `POST /api/rooms` | Create a new room | `{"name"}` (1–100 chars) | `RoomResponse` |
| `POST /api/rooms/join` | Join room by code | `{"roomCode"}` | `RoomResponse` |
| `GET /api/rooms` | List user's non-expired rooms | None | `List<RoomResponse>` |
| `GET /api/rooms/{roomCode}` | Get room details (members only) | Path `roomCode` | `RoomResponse` |
| `DELETE /api/rooms/{roomCode}` | Delete room (host only) | Path `roomCode` | `204 No Content` (+ STOMP broadcast) |
| `PATCH /api/rooms/{roomCode}/lock` | Lock/unlock room (host only) | `{"locked": boolean}` | `{"locked": boolean}` |
| `PATCH /api/rooms/{roomCode}/read-only` | Toggle host-only editing (host only) | `{"readOnly": boolean}` | `{"readOnly": boolean}` |
| `GET /api/rooms/{roomCode}/snapshots` | List snapshot metadata (members only) | Path `roomCode` | `List<SnapshotDTO>` (`id, updatedAt, language, snapshotLabel`) |
| `GET /api/rooms/{roomCode}/snapshots/{id}` | Get Base64 snapshot bytes (members only) | Path `roomCode`, `id` | `{"data": "<base64>", "language": "..."}` |
| `GET /api/rooms/{roomCode}/chat` | Recent chat messages (members only) | Path `roomCode` | `List<ChatMessageDTO>` |
| `POST /api/rooms/execute` | Run code via Wandbox (20/min/user) | `{"code" (<=64k), "language", "stdin" (<=64k)}` | `ExecuteCodeResponse` (`stdout, stderr, compileOutput, status, statusId`) |
| `POST /api/agent/test` | Ask AI / prompt Gemini (6/min/user) | `{"prompt"}` | `{"response": "..."}` |
| `POST /api/agent/debug` | Run AI debug-verify loop (6/min/user) | `{"code" (<=16k), "language", "errorContext" (<=1k)}` | `AgentDebugResponse` |

#### WebSocket Endpoints
- **Binary Yjs Socket:** `/ws/yjs/{roomCode}?token=<JWT>&name=...&imageUrl=...`
  - Frames: `0 = MSG_UPDATE`, `1 = MSG_AWARENESS`, `2 = MSG_SNAPSHOT ([2][u32 BE ack][state])`, `3 = MSG_BASE`.
  - Custom close codes: `4401` (unauthorized/expired), `4403` (not a member), `4404` (room not found/expired/deleted).
- **STOMP Socket:** `/ws/stomp` (`Authorization: Bearer <JWT>` in `CONNECT` header)
  - Client → Server (`/app`): `/app/room/{code}/join`, `/app/room/{code}/language`, `/app/room/{code}/chat`.
  - Server → Client (`/topic`): `/topic/room/{code}/presence`, `/room-state`, `/user-joined`, `/language`, `/chat`, `/lock`, `/readonly`, `/room-deleted`.

### 5. Database Schema (`schema.sql`)

```mermaid
erDiagram
    USERS ||--o{ ROOMS : "owns (owner_id)"
    USERS ||--o{ ROOM_PARTICIPANTS : "joins"
    ROOMS ||--o{ ROOM_PARTICIPANTS : "has"
    ROOMS ||--o{ DOCUMENT_SNAPSHOTS : "stores (max 30)"

    USERS {
        bigserial id PK
        varchar username UK
        varchar email UK
        varchar clerk_user_id UK
        varchar password_hash "nullable (legacy)"
        timestamptz created_at
    }
    ROOMS {
        bigserial id PK
        varchar room_code UK
        varchar name
        bigint owner_id FK
        boolean is_locked
        boolean is_read_only
        timestamptz created_at
        timestamptz last_active_at
        timestamptz expires_at "default +48h"
    }
    ROOM_PARTICIPANTS {
        bigserial id PK
        bigint room_id FK
        bigint user_id FK
        timestamptz joined_at
    }
    DOCUMENT_SNAPSHOTS {
        bigserial id PK
        bigint room_id FK
        bytea document_data
        varchar language "default javascript"
        varchar snapshot_label
        timestamptz updated_at
    }
```

- **Key Constraints & Cascades:** `ON DELETE CASCADE` on `rooms.owner_id`, `room_participants.room_id/user_id`, and `document_snapshots.room_id`. `UNIQUE(room_id, user_id)` on `room_participants`.
- **Indexes:**
  - `idx_users_clerk_user_id` (unique)
  - `idx_rooms_room_code`, `idx_rooms_owner_id`, `idx_rooms_expires_at`
  - `idx_room_participants_room_id`, `idx_room_participants_user_id`
  - `idx_document_snapshots_room_id`, `idx_document_snapshots_updated_at (room_id, updated_at DESC)` (speeds up `findTopByRoomIdOrderByUpdatedAtDesc` and history listing).

---

## PART 4: IMPORTANT CODE I MUST KNOW

### 1. Top 7 Most Important Pieces of Code (Simple Language + Technical Depth)

1. **`YjsRoom.java` (`applyUpdate`, `applySnapshot`, `join`)**
   - *Simple:* Since the Java backend can't merge Yjs edits itself, it keeps a "base" snapshot + a list of every edit since that snapshot. When someone joins, they get the base + all edits. Every 20 seconds, a client sends its full document + a counter (`ack`) saying "I have processed X messages from you." The server uses `ack` to safely delete only the edits that are already inside that client's snapshot.
   - *Technical:* All methods are `synchronized`. Each peer tracks `sentSeqs` (the `seq` of every `BASE`/`UPDATE` frame sent to it). On `applySnapshot(peerId, ack, state)`, `index = ack - 1 - ps.trimmed` maps `ack` to `coveredSeq = ps.sentSeqs.get(index)`. It also extends `coveredSeq` across any consecutive updates authored by `peerId` itself (since a peer doesn't receive its own updates back, yet has them in its state—crucial for solo editors). If `coveredSeq > baseSeq`, it replaces `base = state`, sets `baseSeq = coveredSeq`, prunes `updates` with `seq <= coveredSeq`, and marks `dirty = true`.
2. **`AgentDebugService.java` (`debug`)**
   - *Simple:* Runs the user's code first to see the real error. Then loops up to 3 times: asks Gemini for a fix, extracts the code block, runs it again in Wandbox, and stops as soon as it passes (`statusId == 3`). Never touches the live editor.
   - *Technical:* Guards with `isExecutable(language)`, returns early if code already passes with no hint or if Wandbox is unreachable (`STATUS_NOT_RUN = 0`). Truncates code to `12,000` chars and errors to `2,000` chars to bound token usage. Uses regex `CODE_BLOCK_PATTERN` to extract the first fenced block and `extractReasoning` for text before ` ``` `.
3. **`CollaborationProvider` (`collaborationService.ts`)**
   - *Simple:* Manages the browser's binary WebSocket to `/ws/yjs/{roomCode}`. Handles reconnecting with exponential backoff, refreshing expired Clerk tokens on `4401`, sending full state on reconnect (so offline edits aren't lost), and sending periodic snapshots every 20s + on `pagehide`.
   - *Technical:* Tracks `received` (count of `MSG_BASE` + `MSG_UPDATE` frames) as the `ack` in `MSG_SNAPSHOT`. Passes `this` as transaction `origin` when applying remote updates so `handleDocUpdate` doesn't echo server updates back to the server.
4. **`diffText` & `replaceSharedText` (`textEdits.ts`)**
   - *Simple:* When the user approves an AI fix or restores a snapshot, instead of deleting the whole file and pasting the new one (which would wipe other people's concurrent edits and mark every line as written by the approver), it finds the smallest changed middle section and only replaces that.
   - *Technical:* Scans from start (`charCodeAt`) for common prefix, then from end for common suffix, ensuring it never splits a UTF-16 high surrogate (`0xd800..0xdbff`). Wraps `ytext.delete` + `ytext.insert` inside one `ytext.doc.transact(..., origin)`.
5. **`computeLineAuthors` (`authorship.ts`)**
   - *Simple:* Walks through every character in the shared Yjs document, checks which user inserted it, and counts non-whitespace characters per line to decide who "owns" each line.
   - *Technical:* Traverses `ytext._start` linked list of `Y.Item`s. Skips `item.deleted` and non-`ContentString` items. Maps `item.id.client` → non-whitespace char count per line, picks the `clientId` with max count per line. `describeContributors` groups multiple `clientId`s belonging to the same `username` (e.g., multiple tabs).
6. **`UserProvisioningService.java` (`getOrCreateUser`)**
   - *Simple:* When a user logs in via Clerk for the first time, the browser fires 3 requests at once (REST `/users/me`, STOMP `CONNECT`, Yjs WS). This method ensures we create the local DB user safely without crashing on duplicate inserts.
   - *Technical:* Uses `TransactionTemplate` with `PROPAGATION_REQUIRES_NEW` inside a 3-attempt retry loop catching `DataIntegrityViolationException`. If another concurrent request inserted the user first, it re-reads `findByClerkUserId`. Also links legacy pre-Clerk accounts by verified email.
7. **`StompAuthChannelInterceptor.java` (`preSend`)**
   - *Simple:* Checks the Clerk JWT when the STOMP WebSocket connects, and checks room membership on every `SUBSCRIBE` and `SEND` so a user can't spy on another room's chat or presence.
   - *Technical:* Caches authorized rooms in `accessor.getSessionAttributes()` (`collabcode.allowedRooms` `ConcurrentHashMap.newKeySet()`). Drops unauthorized frames by returning `null` instead of throwing, so one bad subscription doesn't kill the whole STOMP connection.

### 2. Data Structures, Algorithms & Complexity
- **Yjs `Y.Text` CRDT (YATA algorithm):** Doubly-linked list of `Item` structs with `(clientID, clock)` IDs. Insert/delete is roughly $O(1)$ amortized at cursor position (with internal search/marker cache).
- **`YjsRoom` Log + Compaction:** `ArrayDeque<Entry>` for $O(1)$ append (`addLast`) and $O(k)$ prefix eviction during compaction; `ArrayList<Long> sentSeqs` per peer. Memory per room is $O(\text{base size} + \text{uncompacted updates})$.
- **`diffText` (Prefix/Suffix Trim):** Time $O(N)$ where $N = \min(|current|, |next|)$, Space $O(1)$ extra (excluding the output slice).
- **`computeLineAuthors`:** Time $O(I + C)$ where $I$ is total Yjs items (including tombstones) and $C$ is non-deleted characters; Space $O(L \cdot U)$ where $L$ is lines and $U$ is contributors per line. Debounced at 120 ms in `CollaborativeEditor.tsx`.
- **`RateLimitInterceptor` (Sliding Window):** `ConcurrentHashMap<String, Deque<Long>>` using `ArrayDeque<Long>` synchronized per user-bucket key. `tryAcquire` is $O(1)$ amortized (each timestamp is added once and polled once).
- **`ChatHistoryService` (Bounded Ring Buffer):** `ConcurrentHashMap<String, Deque<ChatMessageDTO>>` capped at `MAX_MESSAGES_PER_ROOM = 100`. Time $O(1)$ for `add`, $O(M)$ ($M \le 100$) for `recent`.

### 3. Auth, Authorization, Error Handling, Validation & State Management
- **Authentication:** Clerk issues short-lived (~60s) RS256 JWTs. Frontend attaches them via Axios interceptor (`api.ts`), STOMP `beforeConnect`, and Yjs WS query param (`?token=...`). Backend validates them with `NimbusJwtDecoder` against `CLERK_JWKS_URI`.
- **Authorization:**
  - REST: `RoomService.requireMember` checks `owner` or `RoomParticipant` existence; `requireOwner` checks `room.getOwner().getId().equals(userId)` inside `@Transactional`.
  - Yjs WS: `YjsWebSocketHandler` checks `RoomAccess.member()` on connect; `YjsRoom` enforces `readOnly && !owner` on every `MSG_UPDATE` and `MSG_SNAPSHOT`.
  - STOMP WS: `StompAuthChannelInterceptor` enforces `RoomAccess.canAccess()` on `SUBSCRIBE`/`SEND` and `StompPresenceController` checks `readOnly && !owner` on language changes.
- **Error Handling:** `GlobalExceptionHandler` (`@RestControllerAdvice`) maps `RoomNotFoundException` → 404, `IllegalArgumentException` / `MethodArgumentNotValidException` → 400, `SecurityException` / `AccessDeniedException` → 403, and logs unexpected `RuntimeException`s returning a generic 500 (never leaking SQL/stack traces).
- **Validation:** Jakarta Bean Validation (`@Valid`, `@NotBlank`, `@NotNull`, `@Size`) on DTOs (`CreateRoomRequest`, `JoinRoomRequest`, `ExecuteCodeRequest`, `AgentDebugRequest`, `AgentRequest`).
- **State Management (Frontend):** React Contexts (`AuthContext`, `ThemeContext`, `WebSocketContext`), `useSyncExternalStore` in `useCollaboration` subscribing to `CollabSession`, and local component state in `EditorPage`.

### 4. Concurrency, Real-Time, Caching & Scheduled Jobs
- **Concurrency:** `YjsRoom` uses `synchronized` methods (ensuring frame send order == `seq` order); `YjsWebSocketHandler` wraps sessions in `ConcurrentWebSocketSessionDecorator` (10s send timeout, 16 MB buffer); `PresenceService` synchronizes connection counts so multi-tab users count once; `GeminiService` and `CodeExecutionService` use `volatile` + double-checked locking for lazy client initialization (avoiding Render boot stalls).
- **Scheduled Jobs (`@EnableScheduling`):**
  1. `YjsRoomManager.flushAll()` — runs every `60,000 ms` (`app.yjs.flush-interval-ms`), persists dirty rooms to `document_snapshots`, and evicts idle rooms (`peers.isEmpty() && !dirty && updates.isEmpty()`). Also flushes on `@PreDestroy` shutdown and when the last peer leaves.
  2. `RoomExpiryScheduler.cleanupExpiredRooms()` — runs hourly (`0 0 * * * *`), deletes rooms past `expires_at` (48h after last activity), and broadcasts `/topic/room/{code}/room-deleted` with `reason: "expired"`.
- **Caching:** **Not implemented** (no Redis/Spring Cache; `StompAuthChannelInterceptor` only caches allowed room codes per WebSocket session).

---

## PART 5: WEAKNESSES AND IMPROVEMENTS

### 1. Honest Bugs, Security Issues & Scaling Bottlenecks in the Code

| Issue | What the Code Currently Does | Strong Interview Answer ("In production I would...") |
|---|---|---|
| **1. JWT in Yjs WebSocket URL** | `CollaborationProvider` passes `?token=<Clerk JWT>` in the query string (`YjsWebSocketHandler`). | "Yes, query-string tokens can appear in proxy/server access logs. In production I would pass the token via the `Sec-WebSocket-Protocol` subprotocol header or exchange it for a short-lived single-use WS ticket over REST." |
| **2. Single-Instance In-Memory State** | `YjsRoomManager`, `PresenceService`, `ChatHistoryService`, `RateLimitInterceptor`, and STOMP `SimpleBroker` all live in JVM memory. | "Right now it's single-instance. To scale horizontally, I'd use sticky sessions (consistent hashing by `roomCode`) for Yjs WebSockets, externalize STOMP to RabbitMQ/Redis pub-sub, and move rate limits, presence, and chat history to Redis." |
| **3. `AgentDebugService` Blocks Request Thread** | `debug()` makes up to 4 Wandbox + 3 Gemini synchronous HTTP calls on a Tomcat servlet thread (up to ~180s timeout). | "Currently it blocks a Tomcat thread. With Java 21 we could enable Spring Boot virtual threads (`spring.threads.virtual.enabled=true`), or better yet, make `/api/agent/debug` async—return a `jobId` immediately and stream iteration progress over STOMP/SSE." |
| **4. No `maxLogBytes` Cap / Eviction on `YjsRoom`** | `YjsRoom` tracks `logBytes` and compacts when clients send `MSG_SNAPSHOT`, but if a malicious client floods `MSG_UPDATE` without sending snapshots, `updates` can grow in memory. | "Currently compaction relies on well-behaved clients sending snapshots every 20s. In production I'd enforce a max frame/log size per room and rate-limit WebSocket updates per session." |
| **5. Unbounded `RateLimitInterceptor` & `PresenceService.userInfo` Maps** | `hits` and `userInfo` `Map`s never evict old entries after users leave. | "In a long-running server, those maps would slowly grow. In production I'd use a bounded LRU/TTL cache like Caffeine or Redis with `EXPIRE`." |
| **6. No Room Membership Check on `/execute` or `/agent/debug`** | `RoomController.executeCode` and `AgentController.debugCode` only check authentication + rate limit, not whether the user is in a room. | "They are authenticated and rate-limited per user, which prevents anonymous abuse, though in production I'd also tie them to a `roomCode` and check membership/quota per room." |
| **7. `RoomService.getUserRooms` N+1 Query** | `getUserRooms` fetches `RoomParticipant`s, then `toRoomResponse` queries `participantRepository.findByRoomId` and `documentService.getLanguage` for every room. | "For a user with many rooms, that's an N+1 query. I'd replace it with a single JPQL/native join query or DTO projection." |
| **8. `StompAuthChannelInterceptor` Session Cache Stale on Expiry** | `allowedRooms` caches room access for the lifetime of the STOMP session; if a room expires mid-session, cached `SUBSCRIBE`/`SEND` isn't re-checked. | "In production I'd either evict from `allowedRooms` on `RoomDeleted` events or use a short TTL." |

### 2. What Breaks First at 1 Lakh (100K) or 10 Lakh (1M) Users & How to Scale
- **What breaks first:**
  1. **Single Render Instance (512 MB RAM / 0.1 CPU):** Tomcat thread pool + in-memory `YjsRoom` buffers + `AgentDebugService` blocking calls will hit OOM or thread exhaustion long before 100K users.
  2. **PostgreSQL Connection Pool & Neon Free Tier:** Thousands of concurrent `/users/me`, `joinRoom`, and 60s `flushAll` writes will exhaust DB connections.
  3. **Wandbox Public API:** Public rate limits/throttling will fail under heavy `execute` / `debug` traffic.
- **Scaling Plan:**
  - **Load Balancing:** Put Nginx/ALB in front with **sticky sessions (consistent hashing on `roomCode`)** so all peers in the same room land on the same Yjs relay node.
  - **Externalize Pub/Sub & Ephemeral State:** Replace Spring's in-memory `SimpleBroker` with **RabbitMQ/Redis STOMP relay**; move `RateLimitInterceptor`, `PresenceService`, and `ChatHistoryService` to **Redis**.
  - **Async AI & Execution:** Offload `AgentDebugService` to a **message queue (Kafka/SQS/RabbitMQ)** with worker nodes, streaming step-by-step updates to the UI via STOMP/SSE, and replace Wandbox with an **autoscaling self-hosted Judge0 / Firecracker microVM** cluster.
  - **Database:** Use **PgBouncer** connection pooling, read replicas for `GET` endpoints, and **sharding/partitioning** `document_snapshots` by `room_id` (or offloading `BYTEA` blobs to S3/object storage with only metadata in Postgres).
  - **CDN:** Already on Vercel Edge CDN for the static React/Monaco bundle.

### 3. Testing: What Exists vs. What Should Be Added
- **What Exists (Observed in `backend/src/test` and `frontend/`):**
  - **Backend Unit & MockMvc Tests:** `ApplicationSmokeTest`, `RoomControllerTest`, `AgentDebugServiceTest`, `CodeExecutionServiceTest`, `RoomServiceTest`, `UserProvisioningServiceTest`, `RateLimitInterceptorTest`, `StompAuthChannelInterceptorTest`, `YjsWebSocketHandlerTest`, `YjsRoomTest`, `YjsRoomManagerTest`.
  - **Cross-Stack E2E Tests:** `YjsRelayE2ETest` + `YjsRelayE2EServer` + `frontend/e2e/collab.e2e.test.ts` (launches the real Java server and drives it with the real TypeScript `CollaborationProvider`—testing concurrent edits, offline edits, server restart recovery, host-only mode, expired-token retry, cursor cleanup, and randomized stress tests).
  - **Frontend Unit Tests:** `authorship.test.ts`, `textEdits.test.ts` (Vitest).
- **What Is Missing / Should Ideally Be Added:**
  - Frontend component/integration tests (e.g., React Testing Library for `AgentDebugPanel`, `EditorPage`, `HistoryModal`).
  - Backend integration tests against a real PostgreSQL instance (e.g., **Testcontainers**) to verify `schema.sql` migrations, `ON DELETE CASCADE`, and `RoomExpiryScheduler` queries.
  - Load/soak tests (k6 / Gatling) for WebSocket fan-out and memory growth under many concurrent rooms.

---

## PART 6: INTERVIEW QUESTIONS (40+ Questions with First-Person Model Answers)

> `★` = Most likely to be asked in an SDE Intern onsite interview.

### a) Basic and Overview Questions
1. **★ Tell me about CollabCode in 60 seconds.**
   - *Answer:* "CollabCode is a real-time collaborative code editor built with React, Monaco, Yjs, and Spring Boot. Users can create or join rooms with an 8-character code, edit code together with live cursors and line-level authorship, chat, and run code in 14 languages. Its flagship feature is an autonomous AI debugging agent that runs broken code in a sandbox, sends the real compiler/runtime error to Gemini, re-runs the proposed fix up to 3 times to verify it passes, and waits for human approval before applying a minimal diff."
2. **What problem does CollabCode solve compared to VS Code Live Share or Google Docs + ChatGPT?**
   - *Answer:* "Normally when pair-programming, people copy broken code into an AI chatbot that never sees the real compiler error and never tests its own fix. CollabCode closes that loop in one shared workspace: the AI observes actual execution output, verifies its fix against the compiler, and lets the user approve a non-destructive diff."
3. **Walk me through what happens when a user opens the app for the first time.**
   - *Answer:* "On page load, the frontend fires a `GET /api/health` request to wake up the Render server. The user signs in via Clerk, `AuthProvider` calls `GET /api/users/me` to auto-provision their user row in PostgreSQL, and they land on the dashboard where they can create or join a room."
4. **What host controls exist, and why did you add them?**
   - *Answer:* "The room owner can toggle **Host-only editing** (`readOnly`), **Lock room** (blocks new joiners while letting existing members reconnect), and **Delete room** (disconnects everyone and cascades deletion). These are especially useful for technical interviews or live demos."
5. **What happens if a room is inactive?**
   - *Answer:* "Rooms have a 48-hour TTL (`expires_at`). Every snapshot save extends `last_active_at` and pushes `expires_at` 48 hours forward. An hourly `@Scheduled` job (`RoomExpiryScheduler`) deletes expired rooms and notifies any connected clients over STOMP so they redirect to the dashboard."

### b) Tech Stack and Design Decision Questions
6. **★ Why did you choose Yjs (CRDT) over Operational Transformation (OT) or simple WebSocket text broadcasting?**
   - *Answer:* "Simple text broadcasting overwrites concurrent edits. Between OT and CRDTs, Yjs CRDTs don't require a central transformation server, handle offline edits and reconnects cleanly, and store the author `clientID` on every character item—which let me build live line-by-line authorship directly from the document without extra server state."
7. **★ Why Spring Boot (Java) for the backend when Yjs is a JavaScript library?**
   - *Answer:* "Spring Boot gave me strong typing, clean OAuth2 JWKS JWT verification, Spring Data JPA for relational room/ownership logic, and built-in STOMP + raw WebSocket support in one backend. To handle Yjs in Java without a Java CRDT library, I built `YjsRoom` as an authoritative base snapshot + ordered update log with client-acked compaction."
8. **★ Why did you use two WebSocket connections (`/ws/yjs` and `/ws/stomp`) instead of one?**
   - *Answer:* "Yjs uses compact binary frames (`Uint8Array`), whereas STOMP is text-based with topic routing (`/topic/room/{code}/chat`, `/presence`, etc.). Separating them avoids Base64-encoding every keystroke and lets me use Spring's `SimpleBroker` for pub/sub room events."
9. **Why PostgreSQL (Neon) instead of a NoSQL database like MongoDB?**
   - *Answer:* "My data model is relational: `users`, `rooms`, `room_participants` (with unique `(room_id, user_id)`), and `document_snapshots` with `ON DELETE CASCADE`. PostgreSQL handles those foreign-key constraints and `BYTEA` binary Yjs snapshots cleanly."
10. **Why Clerk for authentication instead of building JWT login yourself?**
    - *Answer:* "Clerk handles Google OAuth, sign-up flows, and key rotation out of the box. My backend stays completely stateless by validating Clerk's RS256 JWTs against Clerk's JWKS endpoint."
11. **Why Wandbox instead of running compilers in your own Docker container?**
    - *Answer:* "Running untrusted user code safely requires container isolation, and my backend runs in a 512 MB Render container. Wandbox gives me sandboxed execution across 14 languages without risking RCE or OOM on my API server."

### c) Deep Dive Code and Logic Questions
12. **★ Explain how `YjsRoom` works and how you prevent the update log from growing forever without dropping edits.**
    - *Answer:* "`YjsRoom` holds `base` (a full Yjs state covering `seq <= baseSeq`) and an `ArrayDeque` of `Entry(seq, authorId, data)`. When a peer connects, it gets `MSG_BASE` followed by every entry in `updates`. Every 20 seconds, clients send `MSG_SNAPSHOT` with `ack` = total `BASE` + `UPDATE` frames they've applied. The server maps `ack` to `coveredSeq` via that peer's `sentSeqs` list, extends `coveredSeq` across any consecutive updates authored by that same peer, and if `coveredSeq > baseSeq`, replaces `base` and drops all log entries `<= coveredSeq`."
13. **★ What happens if a solo user is editing? Wouldn't `sentSeqs` only contain `MSG_BASE` because the server doesn't echo a peer's own updates back?**
    - *Answer:* "Great catch—I actually handled that explicitly in `YjsRoom.applySnapshot`! After looking up `coveredSeq` from `sentSeqs`, the server loops forward through `updates`: as long as `e.seq() == coveredSeq + 1 && e.authorId().equals(peerId)`, it advances `coveredSeq`. Because a peer's own updates are guaranteed to be in its own `Y.Doc`, solo edits compact cleanly."
14. **★ How does the AI Debug Agent work internally in `AgentDebugService`?**
    - *Answer:* "First it checks `isExecutable(language)`. Then it runs the original code in Wandbox. If it already passes (`statusId == 3`) and the user didn't give a hint, it returns early. Otherwise it loops up to `MAX_ITERATIONS = 3`: builds a prompt with the code (max 12k chars) and truncated error (max 2k chars), calls `GeminiService.generate()`, extracts `REASONING:` and the first fenced code block via regex, and runs that fix in Wandbox. If `statusId == 3`, it stops with `success = true`; otherwise it feeds the new error into the next round."
15. **★ When the user clicks "Approve" on an AI fix, how do you apply it without overwriting other collaborators' concurrent edits?**
    - *Answer:* "In `textEdits.ts`, `replaceSharedText` calls `diffText(current, next)` which trims the longest common prefix and suffix (respecting UTF-16 surrogate pairs) to find the single minimal `{ index, deleteCount, insert }`, and applies it inside one `ytext.doc.transact()`. Also, `openApproveDialog()` checks if the code changed while the agent was running and warns the user first."
16. **How does Line Authorship work? Why doesn't it need extra database tables?**
    - *Answer:* "Yjs stores every character in a `Y.Item` tagged with the `clientID` of the session that inserted it. On the user's first local edit, `CollabSession` writes `clientID -> { username, name, color }` into a shared `Y.Map` (`authors`). `computeLineAuthors` walks `ytext._start` and counts non-whitespace characters per line per `clientID`. Since `authors` and `yText` live in the same `Y.Doc`, authorship syncs live and is automatically saved inside PostgreSQL snapshots."
17. **Why do you force Monaco to use LF (`\n`) line endings instead of CRLF (`\r\n`)?**
    - *Answer:* "If one Windows user had CRLF and another had LF, every line break would shift character offsets by 1, causing remote edits and cursors to land on the wrong line. `CollaborativeEditor` sets `model.setEOL(LF)` on mount, and `stripCarriageReturns` cleans up any legacy `\r` characters."
18. **How do you prevent an echo loop when a client receives a Yjs update from the server?**
    - *Answer:* "When `CollaborationProvider` applies a remote frame via `Y.applyUpdate(this.opts.doc, payload, this)`, it passes `this` as the transaction origin. In `handleDocUpdate(update, origin)`, if `origin === this`, it marks `dirty = true` for snapshots but returns immediately without sending `MSG_UPDATE` back to the server."
19. **How do you handle a user opening the same room in 2 browser tabs for Presence?**
    - *Answer:* "In `PresenceService`, `roomPresence` maps `roomCode -> (username -> openConnectionCount)`. `addUser` increments the count and only broadcasts presence when `count == 1`; `removeUser` decrements and only broadcasts removal when the count hits `0`. So a user with 3 tabs appears once and stays online until their last tab closes."
20. **Why are `httpClient` in `CodeExecutionService` and `Client` in `GeminiService` initialized lazily?**
    - *Answer:* "On Render's 0.1-CPU free tier, eagerly starting Java's `HttpClient` selector thread during Spring Boot startup caused boot stalls. Lazy double-checked locking with `volatile` defers initialization until the first actual request."

### d) System Design and Scaling Questions
21. **★ What breaks first if CollabCode hits 100,000 concurrent users, and how would you scale it?**
    - *Answer:* "First, the single 512 MB Render instance would run out of memory/threads from in-memory `YjsRoom` logs and blocking `AgentDebugService` calls. Second, DB connections to Neon would saturate, and Wandbox's public API would rate-limit us. I'd scale by: (1) load-balancing Yjs WebSockets with sticky sessions hashed by `roomCode`, (2) moving STOMP to a RabbitMQ/Redis broker and moving presence/chat/rate-limits to Redis, (3) making AI debugging async via a message queue + worker pool, and (4) replacing Wandbox with an autoscaling self-hosted sandbox cluster."
22. **★ If you have 3 backend instances behind a load balancer, how do two users in the same room sync?**
    - *Answer:* "For Yjs, I'd configure the load balancer with consistent hashing on the `/ws/yjs/{roomCode}` path so all peers in room `ABCD1234` route to the same stateful instance (or use Redis Streams as a backplane if we want stateless relays). For STOMP (`/ws/stomp`), I'd replace `enableSimpleBroker` with `enableStompBrokerRelay` backed by RabbitMQ so broadcasts reach users connected to any instance."
23. **How would you handle a very large document (e.g., 5 MB) or someone pasting a huge file?**
    - *Answer:* "Currently `RawWebSocketConfig` caps binary frames at 8 MB (`MAX_BINARY_MESSAGE_BYTES`). To scale better, I'd enforce a max document/update size in `YjsRoom`, compress snapshots (gzip/zstd) before storing in PostgreSQL `BYTEA`, and move large snapshots to S3/object storage."
24. **How would you make the AI Debug Agent non-blocking so it doesn't tie up HTTP threads for 60+ seconds?**
    - *Answer:* "Currently `POST /api/agent/debug` is synchronous. In production I'd return `202 Accepted` with a `jobId`, run the loop on a worker pool (or Java 21 virtual threads), and push live status updates ('Running initial code...', 'Attempt 1 failed, retrying...') to the client over STOMP."

### e) Database and API Questions
25. **★ Explain your database schema and how you keep snapshot storage bounded.**
    - *Answer:* "We have 4 tables: `users`, `rooms`, `room_participants`, and `document_snapshots`. Snapshots store the binary Yjs state in a `BYTEA` column. `YjsRoomManager` only flushes when `dirty == true` (at most once per 60s, on last peer leave, or shutdown), and `DocumentService.pruneSnapshots` keeps at most `MAX_SNAPSHOTS = 30` per room, deleting the oldest ones."
26. **★ What is the N+1 query issue in `RoomService.getUserRooms` and how would you fix it?**
    - *Answer:* "Right now `getUserRooms` loads all `RoomParticipant`s for a user, and then `toRoomResponse` queries `findByRoomId` and `getLanguage` for each room in a loop. I'd fix it with a single JPQL/SQL join or a batch `IN` query."
27. **Why did you set `spring.jpa.open-in-view: false` in `application.yml`?**
    - *Answer:* "Keeping the Hibernate session open during HTTP view rendering hides lazy-loading N+1 queries and holds DB connections longer than needed. Setting it to `false` forces all DB reads/ownership checks to happen cleanly inside `@Transactional` service methods."
28. **How do you handle database migrations?**
    - *Answer:* "Currently `hibernate.ddl-auto` is `validate` and `schema.sql` runs on startup (`SPRING_SQL_INIT_MODE=always`) with `CREATE TABLE IF NOT EXISTS` and `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`. For a larger production team, I'd switch to Flyway or Liquibase for versioned migrations."

### f) Security Questions
29. **★ How do you enforce Host-Only (Read-Only) mode? What if someone tampers with the frontend?**
    - *Answer:* "It's enforced on the server, not just the UI. When the host toggles read-only, `YjsRoomManager` sets `readOnly = true` on the `YjsRoom`. Every incoming `MSG_UPDATE` and `MSG_SNAPSHOT` checks `if (readOnly && !sender.owner) return false;`, and `StompPresenceController` also rejects language changes from non-hosts."
30. **★ How do you authenticate WebSocket connections if browsers don't let you set custom HTTP headers on `new WebSocket()`?**
    - *Answer:* "For STOMP (`/ws/stomp`), `@stomp/stompjs` sends the JWT in the STOMP `CONNECT` frame's `Authorization` header, which `StompAuthChannelInterceptor` validates. For the raw Yjs WebSocket (`/ws/yjs/{room}`), the browser passes `?token=<JWT>` in the URL, and `YjsWebSocketHandler.afterConnectionEstablished` validates it with the same `ClerkJwtValidator`."
31. **How do you prevent a user from reading another room's snapshots or chat messages?**
    - *Answer:* "Every room endpoint (`getRoom`, `getSnapshots`, `getSnapshotData`, `getChatHistory`) calls `roomService.requireMember(roomCode, userId)`. `getSnapshotForRoom` also verifies `s.getRoom().getId().equals(room.getId())` so a member of Room A can't guess a `snapshotId` from Room B. On STOMP, `StompAuthChannelInterceptor` checks `RoomAccess.canAccess()` on every `SUBSCRIBE` and `SEND`."
32. **How do you protect your Gemini API key and prevent API quota abuse?**
    - *Answer:* "The `GEMINI_API_KEY` is only loaded on the backend (`application.yml`), never prefixed with `VITE_`. Plus `RateLimitInterceptor` enforces a per-user sliding window of 6 AI requests/min and 20 code executions/min, returning HTTP `429` with `Retry-After: 60`."
33. **How do you prevent XSS in Monaco remote cursor labels or chat?**
    - *Answer:* "In `CollaborativeEditor.tsx`, cursor colors are validated against `^#[0-9a-fA-F]{6}$`, and user names are sanitized (`cssString`) and injected into CSS `content:` properties rather than `innerHTML`. In React, chat messages are rendered as JSX text, which React escapes automatically."

### g) Tricky Follow-Up & Cross-Questioning
34. **★ What happens if the Render backend restarts while two users are editing? Do they lose their work?**
    - *Answer:* "On graceful shutdown, `@PreDestroy` in `YjsRoomManager` flushes all dirty rooms to PostgreSQL. Even on a sudden crash where up to 60s of edits weren't flushed yet, `CollaborationProvider` reconnects with exponential backoff and its `onopen` handler calls `pushFullState()`, re-sending the client's full `Y.Doc` to the fresh server so those edits are recovered."
35. **★ What happens if a Clerk JWT expires (60s lifetime) while Render is cold-starting?**
    - *Answer:* "I hit this exact bug! On REST, `api.ts` intercepts `401`, sets `_authRetried = true`, fetches a fresh token with `skipCache: true`, and retries once. On Yjs WebSocket, the server closes with custom code `4401` (`CLOSE_UNAUTHORIZED`), and `CollaborationProvider` increments `authFailures`, requests a fresh token (`fresh: true`), and retries up to 4 times."
36. **What if two concurrent requests hit `UserProvisioningService.getOrCreateUser` on a user's very first login?**
    - *Answer:* "The browser actually fires `/users/me`, STOMP `CONNECT`, and Yjs WS almost simultaneously on first login. I solved this by running `createOrLink` in a `PROPAGATION_REQUIRES_NEW` transaction inside a 3-attempt retry loop: if a `DataIntegrityViolationException` occurs, it catches it and re-reads `findByClerkUserId` to return the row the winning thread created."
37. **Why did `CodeExecutionService` previously miss compilation errors, and how did you fix it?**
    - *Answer:* "Wandbox puts compiler diagnostics in `compiler_error` while leaving `compiler_output` as an empty string. Our mapping now checks `firstNonBlank(w.compilerError, w.compilerOutput, w.compilerMessage)` so the AI agent and user see the real compiler error."
38. **What if Gemini returns prose without a code block, or refuses to fix the code?**
    - *Answer:* "`AgentDebugService.extractCode` returns `null`, logs a warning, breaks out of the loop, and returns `proposedFix = null` with `reasoning` intact so the UI can still show the explanation without crashing or corrupting the editor."
39. **How did you test that your custom Yjs relay actually works with the real TypeScript Yjs client?**
    - *Answer:* "I wrote a cross-stack E2E suite (`YjsRelayE2ETest.java` + `collab.e2e.test.ts`) that boots the real Spring Boot WebSocket server and drives it with the real TypeScript `CollaborationProvider` in Node 22—covering concurrent edits, offline edits, server restarts, host-only rejection, `4401` token retries, and a randomized stress test."

### h) Behavioural Questions About the Project
40. **★ What was the hardest technical bug you faced while building CollabCode, and how did you fix it?**
    - *Answer:* "Late joiners were seeing lines land in the wrong place or vanish. Originally, joiners only received the 30-second-old PostgreSQL snapshot, so any Yjs updates from the last 30 seconds were missing dependencies and stayed 'pending' in Yjs forever. I fixed it by redesigning `YjsRoom` to store `base + ordered update log` and introducing the `ack` frame count in `MSG_SNAPSHOT` so compaction never drops an un-acked update."
41. **Tell me about a time a subtle environment/deployment issue broke your app in production.**
    - *Answer:* "When deploying to Render's free tier, two things broke: (1) cold starts took >60 seconds, causing Clerk's 60s JWTs to expire before the backend even woke up—fixed with `warmUpBackend()` on page load, `401` retry with `skipCache: true`, and `4401` WS retry; and (2) eager `HttpClient` initialization stalled boot on Render's 0.1-CPU instance—fixed with lazy initialization."
42. **What did you learn from building the AI Debug Agent?**
    - *Answer:* "That LLM output is probabilistic, so you shouldn't trust it blindly in a shared codebase. Grounding the prompt in real compiler output, verifying the fix by re-executing it, bounding iterations/token sizes, and keeping a human approval gate with a minimal diff made the feature genuinely reliable."
43. **If you had 2 more weeks on this project, what would you change or add?**
    - *Answer:* "I'd make `AgentDebugService` asynchronous with streaming progress over STOMP, move presence/chat/rate-limits to Redis so the backend can scale horizontally, and add multi-file project support."

---

## PART 7: QUICK REVISION SHEET (One-Page Cheat Sheet)

### Key Numbers to Remember
- **14** runnable languages (via Wandbox), **20** total editor languages.
- **3** max AI debug iterations (`MAX_ITERATIONS = 3`); **12,000** max code chars & **2,000** max error chars sent to Gemini; **16,000** max code chars on `AgentDebugRequest`.
- **8-character** room codes (`ABCDEFGHJKLMNPQRSTUVWXYZ23456789` — ambiguous `0/O/1/I` omitted).
- **48 hours** room inactivity TTL (`ROOM_TTL_SECONDS = 48 * 3600`); hourly cleanup cron.
- **20s** client snapshot interval (`snapshotIntervalMs`), **60s** server DB flush interval (`YJS_FLUSH_INTERVAL_MS`), **30** max snapshots retained per room (`MAX_SNAPSHOTS`).
- **100** max in-memory chat messages per room (`MAX_MESSAGES_PER_ROOM`).
- **20/min** code execution rate limit; **6/min** AI agent rate limit per user.
- **8 MB** max binary WebSocket frame (`MAX_BINARY_MESSAGE_BYTES`); **512 MB** Render container (`-XX:MaxRAMPercentage=75`).

### Key Files to Name-Drop
- **Backend Sync:** `YjsRoom.java`, `YjsRoomManager.java`, `YjsWebSocketHandler.java`, `YjsProtocol.java`
- **Backend AI & Exec:** `AgentDebugService.java`, `GeminiService.java`, `CodeExecutionService.java`
- **Backend Auth & Rooms:** `SecurityConfig.java`, `StompAuthChannelInterceptor.java`, `RoomService.java`, `UserProvisioningService.java`, `RateLimitInterceptor.java`
- **Frontend Sync & Editor:** `collaborationService.ts`, `collabSession.ts`, `authorship.ts`, `textEdits.ts`, `CollaborativeEditor.tsx`, `AgentDebugPanel.tsx`, `api.ts`

### Key Design Decisions & Trade-offs
1. **Base + Log + `ack` Compaction (`YjsRoom`)** vs. Java Yjs port → Zero CRDT parsing on server, guaranteed no dropped edits, bounded log.
2. **Dual WebSockets (Binary Yjs + STOMP)** → Low-overhead binary keystrokes + built-in pub/sub topics for room events.
3. **Closed-loop AI Agent + Human Approval + Minimal Diff** → Verified fixes instead of hallucinated code; concurrent edits & line authorship preserved.
4. **In-memory Presence/Chat/RateLimit** → Fast and simple for single-instance deployment; trade-off is needing Redis for horizontal scaling.

### 5 Lines to Remember Before Walking In
1. *"CollabCode doesn't just generate code—it runs your code, feeds the real error to Gemini, verifies the fix by re-running it, and applies a minimal diff only after human approval."*
2. *"Because there's no maintained Java Yjs library, my server keeps an authoritative base snapshot plus an ordered update log, compacted safely using client `ack` frame counts."*
3. *"Host-only mode, room locks, and room membership are enforced on the backend—including rejecting non-host binary frames inside `YjsRoom`—never just in the React UI."*
4. *"Line authorship is stored inside the Yjs document itself via `Y.Item` `clientID`s and a shared `Y.Map`, so it syncs live and survives reloads with zero extra DB tables."*
5. *"To scale beyond one instance, I'd add sticky sessions by `roomCode` for Yjs, move STOMP/presence/chat/rate-limits to Redis, and make the AI debug loop async via a queue."*
