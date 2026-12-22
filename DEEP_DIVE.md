# CollabCode: Architecture & Deep Dive

This document serves as an in-depth technical explainer of the CollabCode project. It covers the system architecture, built-in JWT authentication flow, real-time collaboration mechanism, presence system, and code execution pipeline, detailing the design decisions and trade-offs.

---

## 1. System Architecture

CollabCode follows a **client-server architecture** with a heavy emphasis on real-time communication.

### Core Components
- **Frontend (React 19 / Vite 8 / TypeScript)**: Manages the UI, Monaco Editor, Yjs client state, JWT session handling, and STOMP event subscriptions.
- **Backend (Spring Boot 3.3 / Java 21)**: Central authority for authentication (`AuthController` + `JwtService`), room lifecycle & authorization, Yjs relay (`YjsRoomManager`), STOMP broker, AI debug loop (`AgentDebugService`), and code execution (`CodeExecutionService`).
- **Database (PostgreSQL via Neon)**: Stores persistent data (`users`, `rooms`, `room_participants`, `document_snapshots`).
- **Code Execution API (OnlineCompiler.io)**: Default sandboxed execution provider behind the `CodeExecutor` interface (`WandboxExecutor` is kept as a local-only opt-in via `EXECUTION_PROVIDER=wandbox`).
- **AI Provider (Google Gemini)**: Invoked exclusively from the backend via the Google Gen AI SDK (default model `gemini-3.1-flash-lite`).

### Dual WebSocket Architecture
CollabCode uses two distinct WebSocket connections for performance and separation of concerns:
1. **Yjs WebSocket (`/ws/yjs/{roomCode}`)**: A raw, binary WebSocket used exclusively for synchronizing the Yjs CRDT document state and awareness (cursors/names).
2. **STOMP WebSocket (`/ws/stomp`)**: A text-based, pub/sub WebSocket used for application-level events (presence, chat, language changes, lock/read-only toggles, room deletion).

**Why Dual WebSockets?**
- *Performance*: Yjs updates are compact binary frames emitted on every keystroke. Avoiding JSON/Base64 wrapping keeps latency low.
- *Separation of Concerns*: STOMP provides built-in pub/sub topic routing (`/topic/room/{code}/...`) and JSON payloads, which fit chat, presence, and room-state events cleanly.

---

## 2. Real-Time Collaboration (Yjs + WebSockets)

CollabCode allows multiple users to edit the same document simultaneously without merge conflicts using **Yjs (a sequence CRDT)**.

### How It Works (End-to-End Flow)
1. **Local Update**: When User A types in Monaco, `y-monaco`'s `MonacoBinding` applies the edit to the local `Y.Doc` (`Y.Text`).
2. **Serialization**: Yjs emits a compact binary delta (`Uint8Array`).
3. **Transmission**: `CollaborationProvider` sends `[0][update]` (`MSG_UPDATE`) over `/ws/yjs/{roomCode}`.
4. **Server Relay & Log**: `YjsWebSocketHandler` passes the frame to `YjsRoom.applyUpdate()`, which checks host-only mode, appends the entry with a monotonically increasing `seq`, and broadcasts it to all other peers in the room.
5. **Remote Application**: Receiving browsers apply the update via `Y.applyUpdate(doc, payload, this)` (passing `this` as transaction origin so updates are never echoed back).

### Server Log, Replay, Compaction & Persistence
Because there is no maintained Java Yjs merger, each `YjsRoom` holds a **base snapshot** plus an **in-memory ordered update log**:
1. **Join:** a connecting client receives `MSG_BASE` (frame type `3`) followed by every logged `MSG_UPDATE` (type `0`), guaranteeing it holds 100% of edits seen by the server.
2. **Compaction:** every ~20 s, a client whose document changed sends `MSG_SNAPSHOT` (type `2`) with `ack` = the count of `BASE` + `UPDATE` frames it had applied. Using each peer's `sentSeqs` list (and extending through consecutive self-authored entries so solo editors also compact), the server replaces `base` and drops only confirmed log entries.
3. **Reconnect:** clients re-push their full state on every reconnect (`pushFullState()`), recovering offline edits and edits made before a server restart.
4. **Persistence:** dirty bases are written to PostgreSQL `document_snapshots` at most once every 60 s (`YJS_FLUSH_INTERVAL_MS`), when the last user leaves, and on graceful shutdown (`@PreDestroy`).
5. **Host-only mode:** enforced server-side inside `YjsRoom`—`MSG_UPDATE` and `MSG_SNAPSHOT` frames from non-hosts are rejected while `readOnly` is true.

---

## 3. Built-In Authentication (Spring Security + BCrypt + HS256 JWT)

CollabCode uses its own stateless email/password authentication system with no third-party auth redirect domains or external CAPTCHA widgets.

### Authentication Flow
1. **Register (`POST /api/auth/register`)**: `AuthService` validates uniqueness of normalized email and username (`409 Conflict` if taken), hashes the password with `BCryptPasswordEncoder`, saves the `User` row in PostgreSQL, and returns `{ token, user }`.
2. **Login (`POST /api/auth/login`)**: Verifies email + BCrypt password hash (returning `401 Unauthorized` on invalid credentials or legacy accounts without a password hash) and returns `{ token, user }`.
3. **Token Signing & Verification (`JwtService`)**: Signs **HS256** JWTs via Nimbus (`JwtEncoder`) using a 256-bit key derived from `JWT_SECRET` (default expiry: 7 days / `604800` s). Claims include `sub` (local numeric `user.id`), `username`, and `email`.
4. **REST Protection**: Spring Security's `oauth2ResourceServer().jwt()` validates every request (except `/api/auth/**`, `GET /api/health`, `OPTIONS /**`, and `/ws/**` upgrades) using the shared `JwtService.decoder()`.
5. **WebSocket Protection**: Both `YjsWebSocketHandler` (query param `?token=<JWT>`) and `StompAuthChannelInterceptor` (STOMP `CONNECT` header `Authorization: Bearer <JWT>`) validate tokens with the exact same `JwtService`, then enforce room membership via `RoomService.getAccess()`.

*(Legacy schema note: `users.clerk_user_id` remains nullable in `schema.sql` and `User.java` for backwards compatibility with existing Neon databases under `ddl-auto: validate`.)*

---

## 4. Real-Time Presence System

1. **Connection Tracking**: `YjsWebSocketHandler` calls `PresenceService.addUser()` on connect and `removeUser()` on disconnect, counting open tabs per `(roomCode, username)`.
2. **Multi-Tab Deduplication**: Presence broadcasts to `/topic/room/{code}/presence` only when a user's connection count transitions `0 → 1` or `1 → 0`.
3. **Race Handling**: When the STOMP client subscribes, `usePresence` sends `/app/room/{code}/join`, prompting `StompPresenceController` to re-broadcast presence and current room language so late subscribers never miss an earlier Yjs connect broadcast.

---

## 5. Room Locking & Host Controls

The room creator (`room.owner.id`) is the **Host**:
- **Delete Room (`DELETE /api/rooms/{code}`)**: Cascades participants and snapshots; broadcasts `/topic/room/{code}/room-deleted` only after DB authorization succeeds.
- **Lock Room (`PATCH /api/rooms/{code}/lock`)**: Blocks new users from joining while letting existing members reconnect.
- **Host-Only / Read-Only Mode (`PATCH /api/rooms/{code}/read-only`)**: Broadcasts over STOMP and updates `YjsRoom.setReadOnly(...)` via `RoomEvents.RoomReadOnlyChanged` so non-host edits are rejected server-side.
- **Frontend Host Check**: Compares `room.ownerId === user.userId` (database IDs, never usernames).

---

## 6. Code Execution (`CodeExecutor` Abstraction)

CollabCode executes user code in **14 runnable languages** (`javascript`, `typescript`, `python`, `java`, `cpp`, `c`, `csharp`, `go`, `rust`, `swift`, `ruby`, `php`, `sql`, `bash`).

### Provider Architecture
- **`CodeExecutor` interface** — `execute(ExecuteCodeRequest)` and `supportsLanguage(String)`.
- **`OnlineCompilerExecutor` (default)** — active when `EXECUTION_PROVIDER=onlinecompiler` (or unset). Calls `POST {baseUrl}/api/run-code-sync/` with `Authorization: <ONLINECOMPILER_API_KEY>` and body `{ "compiler", "code", "input" }`. Maps `output`, `error`, `status`, `exit_code` (`0` Accepted, `124` TLE, `137` killed/OOM, `153` output flood, `71` too many processes, `-1` sandbox failure), `time`, and `memory`. Returns a clear `Rate Limited` response on HTTP `429` (including `Retry-After` if provided) and `Configuration Error` on missing key or HTTP `404` invalid key.
- **`WandboxExecutor` (local-only opt-in)** — active only when `EXECUTION_PROVIDER=wandbox` is explicitly configured. Never used as an automatic fallback (Wandbox sits behind Cloudflare, which returns HTTP `403` to Render's shared outbound IPs).
- **`CodeExecutionService` facade** — delegates directly to the active `CodeExecutor` bean and preserves Judge0-style `STATUS_*` constants used by both the frontend and `AgentDebugService`.

---

## 7. AI Debug Agent (`AgentDebugService`)

1. Rejects non-runnable languages upfront via `CodeExecutionService.isExecutable(language)`.
2. Runs the user's code via `CodeExecutionService` to capture the real compiler/runtime error.
3. If it already passes (`statusId == 3`) with no user hint, stops immediately.
4. Loops up to `MAX_ITERATIONS = 3`: sends code (capped at 12,000 chars) + truncated error (capped at 2,000 chars) to `GeminiService` (default `gemini-3.1-flash-lite`), extracts `REASONING:` and the first fenced code block, and re-executes the proposed fix to verify `Accepted` status.
5. Never mutates the shared document directly—the frontend displays both runs and waits for **Approve & Apply**, then applies a minimal prefix/suffix diff (`replaceSharedText`) as one atomic Yjs transaction.
