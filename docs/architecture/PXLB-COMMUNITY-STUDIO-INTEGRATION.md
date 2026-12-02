# PXLB Community ↔ PXLB Studio Integration Architecture

**Document:** `docs/architecture/PXLB-COMMUNITY-STUDIO-INTEGRATION.md`  
**Status:** Community Contract Implemented & Partially Verified; Studio Repo (`studio-engine-pxlb`) Not Present in Workspace (Studio Changes **BLOCKED**)  
**Community Origin:** `https://pxlb.fun` (`AgungCahyo/PXLAB`)  
**Studio Origin:** `https://studio.pxlb.fun` (`studio-engine-pxlb`, external repository)

---

## 1. Integration Model Overview

PXLB Community and PXLB Studio operate as two separate, decoupled web applications communicating strictly over HTTPS and URL hash fragments:

1. **No Shared Auth Cookies**: Community keeps `@supabase/ssr` session cookies strictly scoped to `pxlb.fun`.
2. **Stateless AES-256-GCM Nonce-to-Bearer Bridge**: Community mints a 60-second single-use UUID nonce backed by `public.studio_handoffs` (`consume_studio_handoff`), redirecting via HTML bridge (`location.replace`) to `studio.pxlb.fun/#pxlb_nonce=...`.
3. **Access-Token-Only Studio Sessions (No Refresh Token Sharing)**: `POST /api/studio/session` intentionally withholds `refreshToken` (`sessionMode: "access_token_only"`, `reauthPath: "/api/studio/handoff"`) so Supabase Auth Refresh Token Rotation on `pxlb.fun` cookies can never collide with Studio JS token refreshes.
4. **Epoch-Based Revocation**: `public.studio_session_epoch` tracks a monotonic counter per user, bumped on Community logout (`/api/studio/logout`, `logoutAction`), password changes (`changePasswordAction`), password resets (`updatePasswordAction`), and global sign-out actions (`signOutEverywhereAction`).
5. **Local-First Project Storage & Cover-Only Publishing**: Studio retains full multi-layer/frame project documents in local browser IndexedDB (and optional client-owned Google Drive backup), while Community stores published works as `creations` rows (`content.source_path = "studio-next/<projectId>"`) paired with rendered 1x PNG covers in Supabase Storage (`pixel-creations/{user_id}/{creation_id}/cover.png`).

---

## 2. Origin Security, CSP & Cache Headers

Defined in `lib/studio/origins.ts` and `lib/studio/bridge.ts`:

- **`studioOrigins()`**:
  - Production (`NODE_ENV === "production"`): Allows `https://studio.pxlb.fun` (`PRODUCTION_STUDIO_ORIGIN`) and configured HTTPS origins in `STUDIO_ORIGINS`; strips `localhost`, `127.0.0.1`, and `::1`.
  - Development: Defaults to `http://127.0.0.1:3000` and `http://localhost:3000`.
  - Origin validation (`parseStudioOrigin`): Rejects paths, query strings, hashes, and `user:pass@` userinfo.
- **`canonicalSiteOrigin()`**: Uses `NEXT_PUBLIC_SITE_URL` if valid/non-local in production, otherwise falls back to `https://pxlb.fun` (`SITE_URL`) so proxy hostnames never leak in publish response URLs.
- **CORS**: `/api/studio/session`, `/api/studio/epoch`, and `/api/studio/publish` respond to `OPTIONS` and `POST` only when `Origin` matches `isStudioOrigin(origin)`, returning `Access-Control-Allow-Origin: <origin>`, `Vary: Origin`, `Cache-Control: no-store`, and `Referrer-Policy: no-referrer`.
- **Bridge HTML (`app/api/studio/handoff/route.ts`)**: Uses `Content-Security-Policy: default-src 'none'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'` for the redirect stub, and strict `style-src 'unsafe-inline'` (no scripts) for localized error HTML (`handoffErrorDocument`).

---

## 3. HTTP & URL Fragment Contracts (Community Side — Implemented)

### 3.1 `GET /api/studio/handoff`
- **Accepted Query Parameters**:
  - `lang`: `id` | `en` (defaults to `en`).
  - `project`: Valid Studio project ID (`isStudioProjectId`).
  - `remix_from`: Valid UUID (`isStudioRemixId`).
  - `challenge`: Valid challenge slug (`isStudioContextSlug`).
  - `group`: Valid group slug (`isStudioContextSlug`).
  - `canvas`: Valid `CreationCategory` (`icon | small | sprite | medium | portrait`).
  - `palette`: Delimited hex colors sanitized to max 16 uppercase `#RRGGBB` entries (`sanitizeStudioPalette`).
  - `theme`: Valid tag (`isStudioThemeTag`, `[a-z0-9_-]{2,24}`).
  - `return_to`: Relative path starting with `/` (rejects `//`, `\`, length > 160).
  - `origin`: Explicit target Studio origin validated by `isStudioOrigin`.
- **Auth & Onboarding Gate**:
  - Unauthenticated requests redirect (`307`) to localized `/login?next=<encoded /api/studio/handoff?...>`, preserving all validated parameters.
  - Incomplete profiles redirect (`307`) to localized `/welcome?next=<encoded /api/studio/handoff?...>`.
- **Server-Side Context Enrichment**:
  - If `challenge` is provided without explicit `canvas`/`palette`/`theme`/`return_to`, the route queries `public.challenges` for `canvas_preset`, `palette_constraint`, `theme_tag`, and defaults `return_to` to `/{lang}/challenges/{slug}` (`/{...}` without prefix for `id`).
  - If `group` is provided without `return_to`, defaults `return_to` to `/{lang}/groups/{slug}`.
- **Fragment Output (`handoffDocument`)**:
  - Executes `location.replace("<origin>/#<params>")` with `#pxlb_nonce=<uuid>` plus any validated `project`, `remix_from`, `challenge`, `group`, `canvas`, `palette`, `theme`, `return_to`.
- **Failure Responses (`handoffFailure`)**:
  - Browser (`Accept: text/html`) receives a localized HTML page (`handoffErrorDocument`) with a CTA returning to Community/login instead of raw JSON.

### 3.2 `POST /api/studio/session`
- **Request**: `{ "nonce": "<uuid>" }` with allowed Studio `Origin`.
- **Behavior**: Atomically consumes `nonce` via `consume_studio_handoff(p_nonce)` (or dev fallback store) and decrypts `StudioHandoffPayload` (`60s` expiry, single-use server nonce check).
- **Response (`200 OK`)**:
  ```json
  {
    "user": { "id": "...", "username": "...", "displayName": "...", "avatarUrl": "...", "role": "member" },
    "accessToken": "<supabase_jwt>",
    "expiresAt": 1764656400000,
    "epoch": 2,
    "context": {
      "challengeSlug": "micro-dungeon",
      "groupSlug": "isometric-guild",
      "canvasPreset": "sprite",
      "palette": ["#15131C", "#FF4F00"],
      "themeTag": "dungeon",
      "returnTo": "/challenges/micro-dungeon"
    },
    "sessionMode": "access_token_only",
    "reauthPath": "/api/studio/handoff"
  }
  ```
- **Invariant**: `refreshToken` is intentionally omitted from the JSON response.

### 3.3 `POST /api/studio/epoch` & `GET /api/studio/logout`
- `POST /api/studio/epoch`: Validates `Origin` and `Authorization: Bearer <accessToken>`; returns `{ "epoch": number, "enforced": boolean }` (`401` on invalid/revoked auth).
- `GET /api/studio/logout?return_to=<studioOrigin>`: Calls `bumpStudioEpoch()`, clears Community cookies, and redirects to `<return_to>?pxlb_logged_out=1` when `isStudioOrigin(return_to)` passes.

### 3.4 `POST /api/studio/publish`
- **Authentication**: User-scoped Bearer client (`createBearerSupabase(token)` — **no service-role key**), enforcing `publishEpochAllowed(serverEpoch, presentedEpoch)`.
- **Accepted `multipart/form-data` Fields**:
  - Required: `title`, `caption` (string, may be empty), `projectId`, `cover` (PNG `File`), `epoch`.
  - Optional metadata: `tags` (JSON/string validated by `creationTagsSchema`), `colorUsage` (JSON `{ hex, count }[]` validated by `parsePublishColorUsage`), `allowPngDownload` (`"true"` | `"false"`).
  - Optional remix provenance: `forkedFrom` (UUID of a published, unarchived, non-self creation).
  - Optional community posting:
    - Challenge submission: `challengeId` or `challengeSlug`, optional `challengeNote`. Checks `canSubmitToChallenge` + group membership + `CHALLENGE_ENTRIES_PER_USER_MAX`.
    - Group showcase post: `groupId` or `groupSlug` + `shareToGroup="true"` (or `groupPostBody`), optional `groupPostBody`. Inserts row into `group_posts` if caller is a member.
- **Persistence & Cache Busting**:
  - Upserts creation matching `(user_id, type='pixel', content->>'source_path' = 'studio-next/' + projectId)` via unique index fallback `23505`.
  - Two-phase upload to `pixel-creations`: writes `cover.pending.png` -> updates `creations` (`status='published'`, `cover_url='/api/pixel-cover/{id}?v={timestamp}'`) -> writes `cover.png` -> removes pending object (`discardDraft` rollback on new creation failure).
- **Response (`200 OK`)**:
  ```json
  {
    "id": "<creation_uuid>",
    "url": "https://pxlb.fun/creation/<creation_uuid>",
    "ownerId": "<user_uuid>",
    "challengeUrl": "https://pxlb.fun/challenges/<slug>",
    "groupUrl": "https://pxlb.fun/groups/<slug>"
  }
  ```

---

## 4. Required Studio Client Contract (`studio-engine-pxlb` — **BLOCKED**)

Because the `studio-engine-pxlb` repository is not present in `/app/applet`, none of the Studio client code could be inspected or modified in this engagement. To complete the ecosystem loop, the Studio repository must implement:

1. **Fragment Bootstrap & Context Persistence**:
   - On load, parse `window.location.hash` for `pxlb_nonce`, `project`, `remix_from`, `challenge`, `group`, `canvas`, `palette`, `theme`, `return_to`, then immediately scrub URL hash via `history.replaceState`.
   - Call `POST https://pxlb.fun/api/studio/session` with `{ nonce }` and persist `{ user, accessToken, expiresAt, epoch, context }` in memory/session store (never expecting `refreshToken`).
2. **Non-Destructive Re-Auth & Expiry Recovery**:
   - Monitor `expiresAt` and poll `POST https://pxlb.fun/api/studio/epoch` on window focus (`visibilitychange`) and before publishing.
   - When expired or `401 session_revoked` occurs, preserve all IndexedDB artwork state and draft publish metadata, then launch `https://pxlb.fun/api/studio/handoff?...` to re-establish an access token cleanly.
3. **Deep-Link & Context Handling**:
   - Open `project` from IndexedDB or connected Google Drive backup (offering clear restore/import recovery if missing locally on a new device).
   - Fetch/import remix cover image when `remix_from` is present and pass `forkedFrom` back to `/api/studio/publish`.
   - Initialize new canvas presets (`canvas`), palette swatches (`palette`), and theme hints (`theme`) from handoff `context`.
4. **Full Publish Parity**:
   - Export 1x native pixel-grid PNG (`<= 512 KB`, within `PIXEL_CANVAS_MIN..MAX` and `PIXEL_CANVAS_AREA_MAX`).
   - Send `tags`, `colorUsage`, `allowPngDownload`, optional `forkedFrom`, and active `challengeSlug` / `groupSlug` + `shareToGroup` fields to `POST /api/studio/publish`.
   - Render post-publish actions linking directly to returned `url`, `challengeUrl`, `groupUrl`, and handoff `return_to`.
5. **Header Navigation & Sign-Out**:
   - Expose links back to Community (`https://pxlb.fun` / `context.returnTo`) and trigger sign-out via `https://pxlb.fun/api/studio/logout?return_to=https://studio.pxlb.fun`, handling `?pxlb_logged_out=1` cleanly.
