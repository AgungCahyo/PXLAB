# PXLB — Studio to Community Integration Assessment

**Date:** December 1, 2026  
**Scope:** PXLB Community (`https://pxlb.fun`, repository `AgungCahyo/PXLAB`) & PXLB Studio (`https://studio.pxlb.fun`, separate repository)  
**Assessment Type:** Architecture, User Journey, Security, and Product Integration Audit (Read-Only Assessment)

---

## Executive Summary & Recommended Strategy

PXLB Community (`https://pxlb.fun`) and PXLB Studio (`https://studio.pxlb.fun`) operate as two independently deployed web applications: Community is the social, identity, and discovery hub built on Next.js 16 + Supabase SSR, while Studio is a local-first pixel art editor storing editable multi-layer project files in browser IndexedDB with optional Google Drive backup.

### Single Recommended Integration Strategy: **Stateless Nonce-to-Bearer Bridge with Local-First Editing & Cover-Only Publishing**

PXLB should standardize exclusively on a **decoupled, zero-shared-cookie integration model**:

1. **Identity & Session Bridge:** Keep browser cookies strictly scoped to `pxlb.fun`. Authenticate Studio via the one-time, AES-GCM-encrypted URL fragment nonce bridge (`/api/studio/handoff` → `#pxlb_nonce=<uuid>` → `POST /api/studio/session`), coupled with **ephemeral Community-scoped publishing tokens** (or dedicated short-lived Studio JWTs / explicit refresh isolation) and epoch-based revocation (`/api/studio/epoch` + `studio_session_epoch`).
2. **Storage Independence:** Keep editable Studio project files (`layers`, `frames`, `cels`, undo history) exclusively in Studio's local IndexedDB and optional user-owned Google Drive backup. Community remains a **publication gallery** storing only rendered `cover.png` images and lightweight metadata (`title`, `caption`, `tags`, `category`, `content.source_path = "studio-next/{projectId}"`).
3. **Origin-Aware Routing:** Teach Community to recognize `studio-next/*` creations so that **View**, **Edit in Studio**, **Remix in Studio**, and **Navigation Entry Points** seamlessly route creators back to `https://studio.pxlb.fun/#project={projectId}` rather than crashing inside Community's legacy internal `PlaygroundForm`.

> **Critical Discovery:** While Community's backend `/api/studio/*` APIs are largely implemented and unit-tested, **four critical integration breaks exist today** that prevent a coherent end-to-end product experience:
> 1. **Desktop Member Navigation Blind Spot:** Logged-in desktop members cannot see the Studio link (`SiteHeader.tsx:24` hides `SiteNav` on desktop via `md:hidden`, and `SocialSidebar` in `SocialNav.tsx` omits Studio).
> 2. **Broken Edit Flow for Studio Works:** Clicking "Edit" on a Studio-published creation routes to `/create/[id]`, where `loadOwnedPixelSource()` tries to download a non-existent `source.json` and renders an error state (`broken: true`).
> 3. **Broken Remix/Fork Flow for Studio Works:** Clicking "Remix" on a Studio-published creation calls `forkPixelCreation()`, which fails with `invalid_input` because `source.json` does not exist in the `pixel-creations` bucket.
> 4. **Refresh Token Rotation Collision Risk:** Handing Community's raw Supabase `refresh_token` to Studio over `/api/studio/session` risks invalidating one app's session when the other app rotates the token via Supabase Auth.

---

## Phase 1 — Repository Investigation

> **Scope Boundary Notice:** Only the PXLB Community repository (`AgungCahyo/PXLAB`) is present in this workspace. The standalone PXLB Studio repository deployed at `https://studio.pxlb.fun` is **not** present locally. Accordingly, all Community-side findings are verified directly against source files, whereas Studio-side internals are explicitly categorized as *Unknown / Requires Verification in Studio Repo*.

### 1.1 Verification Matrix

| Area | Status | Evidence in Community Repository | Notes / Gaps |
|---|---|---|---|
| **Supabase Auth & SSR Cookies** | **Implemented and verified** | `middleware.ts`, `lib/supabase/middleware.ts`, `lib/auth/session.ts`, `lib/auth/session-cookie.ts`, `features/auth/actions.ts`, `app/auth/callback/route.ts` | Supports email/password, Google OAuth, `pxlb_remember` lifetime control, and email verification gate (`needsEmailVerification`). |
| **User Identity & Onboarding Gate** | **Implemented and verified** | `supabase/migrations/20261119011000_unified_onboarding.sql`, `app/[lang]/(member)/layout.tsx`, `app/[lang]/(member)/welcome/page.tsx` | New users start with `username = null` and `onboarding_completed_at = null`. `/api/studio/handoff` enforces `needsOnboarding(profile)` before issuing a handoff. |
| **Cross-Domain Nonce Handoff** | **Implemented and verified** (unit tests) | `app/api/studio/handoff/route.ts`, `app/api/studio/session/route.ts`, `lib/studio/handoff.ts`, `lib/studio/bridge.ts`, `lib/studio/handoff-store.ts`, `lib/studio/handoff.test.ts` | AES-GCM 256-bit sealed ticket stored in `public.studio_handoffs`, single-use `consume_studio_handoff(uuid)` RPC, URL fragment `#pxlb_nonce=` via `location.replace()`. Not yet end-to-end verified against live `studio.pxlb.fun`. |
| **CORS Origin Whitelisting** | **Implemented and verified** | `lib/studio/origins.ts` | Strictly validates origins (`https`, no path/query/hash/userinfo). Production hardcodes `https://studio.pxlb.fun` and strips localhost origins. |
| **Session Epoch Revocation** | **Implemented and verified** | `app/api/studio/epoch/route.ts`, `app/api/studio/logout/route.ts`, `lib/studio/epoch.ts`, `features/auth/actions.ts:403,468,524,542` | Increments `studio_session_epoch.epoch` on logout, password change, and sign-out-everywhere/others. **Gap:** `updatePasswordAction` (`actions.ts:388`) calls `signOut({ scope: "global" })` without `bumpStudioEpoch()`. |
| **Artwork Publishing API** | **Implemented and verified** (unit tests) | `app/api/studio/publish/route.ts`, `lib/studio/publish.ts` | Accepts Bearer token + `FormData` (`title`, `caption`, `projectId`, `cover`, `epoch`). Validates PNG magic bytes & dimensions, upserts by `content->>'source_path' = 'studio-next/{projectId}'`, stores `cover.png` in `pixel-creations` bucket. |
| **Database Schema & Storage Buckets** | **Partially implemented / Redundant artifacts** | `supabase/migrations/20261130120000_studio_handoff.sql`, `20261116030000_creations.sql`, `20261116100000_pixel_creations.sql` | **Inconsistency:** Migration `20261130120000` contains both the active `studio_handoffs`/`studio_session_epoch` schema AND an unused `studio_handoff_tokens` table + `community-covers` bucket (the actual publish route writes to `pixel-creations`, not `community-covers`). |
| **Community Navigation to Studio** | **Partially implemented** | `components/layout/SiteNav.tsx:106`, `components/layout/MobileMenuSheet.tsx:168`, `app/[lang]/(member)/create/page.tsx:70`, `components/layout/SiteHeader.tsx:24`, `components/layout/SocialNav.tsx` | Guest desktop header (`SiteNav`) and mobile hamburger sheet (`MobileMenuSheet`) have Studio links. **Logged-in desktop members** use `SocialSidebar` (`SocialNav.tsx`) while `SiteHeader` hides `SiteNav` (`member && "md:hidden"`), leaving **no Studio link in the desktop member sidebar**. |
| **Edit & Remix for Studio Works** | **Not implemented** (Causes runtime error) | `app/[lang]/(member)/create/[id]/page.tsx`, `features/creations/queries.ts:779`, `components/creations/WorksRow.tsx:223`, `features/creations/actions.ts:644` | Community edit links (`/create/[id]`) and remix (`forkPixelCreation`) assume `source.json` exists in Supabase Storage. For `studio-next/*` creations, this fails with `broken: true` / `invalid_input`. |
| **Publishing Metadata Parity** | **Partially implemented** | `app/api/studio/publish/route.ts:37-46` | Supports `title`, `caption`, `projectId`, `cover`, `epoch`. **Missing:** `tags`, `color_usage`, `allow_png_download`, `forked_from`, and draft vs. published choice. |
| **Studio Landing, Dashboard, IndexedDB, & Google Drive** | **Unknown / Requires investigation in Studio repo** | — | Confirmed via architecture alignment: Studio lives in a separate repo at `studio.pxlb.fun`, uses local-first IndexedDB with optional Google Drive backup, and submits cover PNG + metadata. Exact Studio UI/client code cannot be verified from this repo. |

### 1.2 Detailed Findings by Subsystem

#### A. Authentication & Cross-Domain Session Handling
- **Community Auth:** `createServerSupabase()` (`lib/supabase/server.ts`) uses `@supabase/ssr` with browser cookies. `middleware.ts` invokes `updateSession()` (`lib/supabase/middleware.ts`) on every non-static request to refresh tokens via `supabase.auth.getUser()` and enforce `pxlb_remember` session lifetimes (`lib/auth/session-cookie.ts`).
- **Handoff Bridge (`GET /api/studio/handoff`):**
  1. Checks `getCurrentAuthUser()` and `getCurrentProfile()`. If missing, redirects to `/login?next=%2Fapi%2Fstudio%2Fhandoff` (**Note:** query param `?lang=id` is dropped in `next` on line 24, defaulting back to English/default routing after login).
  2. Enforces `needsOnboarding(profile)` → redirects to `/welcome` if username is unset.
  3. Reads `supabase.auth.getSession()` and `studio_session_epoch.epoch`.
  4. Encrypts `{ v: 1, exp: now + 60_000, nonce, epoch, user, accessToken, refreshToken, expiresAt }` using AES-256-GCM (`SHA-256(STUDIO_HANDOFF_SECRET)` via Web Crypto in `lib/studio/handoff.ts`).
  5. Persists `{ nonce, user_id, sealed, expires_at }` to `public.studio_handoffs` under RLS policy `studio_handoffs_insert_own`. Falls back to in-memory `Map` (`rememberHandoff`) **only** when `NODE_ENV === "development"`; fails closed (`503 handoff_store_unavailable`) in production if the table is missing.
  6. Returns an HTML bridge (`lib/studio/bridge.ts`) with `Referrer-Policy: no-referrer`, `Cache-Control: no-store`, and strict CSP (`script-src 'unsafe-inline'`) that calls `location.replace("https://studio.pxlb.fun/#pxlb_nonce=<uuid>")`.
- **Nonce Exchange (`POST /api/studio/session`):**
  1. Enforces `isStudioOrigin(origin)` (`403` otherwise) and returns explicit CORS headers (`Access-Control-Allow-Origin: <origin>`).
  2. Calls `supabase.rpc("consume_studio_handoff", { p_nonce: nonce })` using the anonymous public client (`createPublicSupabase()`). This `security definer` Postgres function atomically sets `consumed_at = now()` where `consumed_at is null and expires_at > now()`, returns `sealed`, and prunes tickets older than 1 day.
  3. Decrypts `sealed`, validates `exp` and in-memory `usedNonces`, and returns `{ user, accessToken, refreshToken, expiresAt, epoch }`.

#### B. Database Relationships & Ownership
- `public.profiles` (`id uuid PK references auth.users`) holds `username`, `display_name`, `avatar_url`, `avatar_config`, `role`, `onboarding_completed_at`.
- `public.creations` (`user_id uuid references public.profiles(id)`) enforces RLS: public `SELECT` only when `status = 'published'`; owner `SELECT/INSERT/UPDATE/DELETE` via `user_id = auth.uid()`.
- Unique partial index `creations_studio_source_path_uidx` on `(user_id, (content->>'source_path')) WHERE type = 'pixel' AND content->>'source_path' like 'studio-next/%'` ensures **1-to-1 idempotency** between a Studio `projectId` and a Community creation per user.
- Storage bucket `pixel-creations` (`private`, 512 KB limit per object, MIME types `application/json`, `image/png`) stores files at `{user_id}/{creation_id}/cover.png` (and `source.json` for legacy Playground works). Public reads are allowed via RLS **only** on `%/cover.png` when the parent creation has `status = 'published'`.

#### C. Artwork Publishing & Rendering Pipeline
- `POST /api/studio/publish` authenticates strictly via `Authorization: Bearer <accessToken>` using `createBearerSupabase(token)` (`lib/studio/bearer.ts`) — **never** using the service-role key. Every DB insert/update and Storage upload runs under the user's own RLS permissions.
- `publish` checks `studio_session_epoch` (`publishEpochAllowed(serverEpoch, presentedEpoch)`).
- Validates PNG signature (`137,80,78,71,13,10,26,10`), binary IHDR width/height (`pngSize` against `PIXEL_CANVAS_MIN/MAX/AREA_MAX`), and 512 KB byte cap (`PIXEL_PNG_MAX_BYTES`).
- Uses a two-phase upload (`cover.pending.png` → publish DB row → write `cover.png` → delete pending) with rollback (`discardDraft`) on initial creation failure.
- **Cover Serving:** `app/api/pixel-cover/[id]/route.ts` serves `cover.png` via `/api/pixel-cover/{id}` (`pixelCoverUrl(id)`), caching public covers for 60 seconds (`public, max-age=60`). **Gap:** `cover_url` stored in DB does not include a cache-busting query string (like `?v={updated_at}`), meaning re-publishing an updated Studio artwork can serve a stale cached cover for up to 60s (or longer in browser/CDN caches).

#### D. Logout, Expiration, & Error Handling
- Logging out on Community (`logoutAction` or `/api/studio/logout`) calls `bumpStudioEpoch(supabase)`, incrementing `studio_session_epoch.epoch` by 1.
- `/api/studio/logout` supports `?return_to=https://studio.pxlb.fun`, redirecting back with `?pxlb_logged_out=1`.
- **Gap:** On Community `logoutAction` (`features/auth/actions.ts:396`), `signOut({ scope: "local" })` only revokes the browser cookie session, while Studio holds an independent `accessToken` + `refreshToken`. Studio only learns of the logout if it polls `/api/studio/epoch` or attempts `/api/studio/publish`. Furthermore, `updatePasswordAction` (`features/auth/actions.ts:388`) revokes sessions globally without calling `bumpStudioEpoch()`, leaving stale `epoch` numbers if a user recovers their password.

---

## Phase 2 — User Journey Analysis

| # | Scenario | Current Experience & Friction Points | Data-Loss / Failure Risks |
|---|---|---|---|
| **1** | **New user registering through Community** | User registers at `/register`, verifies email, sets username at `/welcome`, and lands on `/home`. Once logged in on desktop, `SiteHeader` hides top nav (`md:hidden`) and shows `SocialSidebar`. **Friction:** `SocialSidebar` has no "Studio" button; clicking "Create" opens `NewArtworkDialog` (Community's internal `PlaygroundForm`), so new users never discover `studio.pxlb.fun`. | Low data-loss risk, high feature-discovery loss. |
| **2** | **Existing Community user opening Studio** | On mobile (`MobileMenuSheet`), user can tap "Studio" → `/api/studio/handoff`. On desktop, user must manually navigate to `/create` and click `Studio Next →` (`create/page.tsx:70`), or open `studio.pxlb.fun` directly. If unauthenticated when hitting `/api/studio/handoff`, login redirect drops `?lang=id`. | If `STUDIO_HANDOFF_SECRET` is unset or <32 chars in production, user hits raw JSON `{"error":"handoff_not_configured"}` instead of a localized error UI. |
| **3** | **User accessing Studio directly** | User opens `https://studio.pxlb.fun`. *(Studio repo uninspected)* By design, Studio opens immediately in local-first guest mode without login walls. To publish or connect identity, user initiates Community sign-in (`https://pxlb.fun/api/studio/handoff`). | If user logs in from Studio on a browser where they are not signed into `pxlb.fun`, they go through Community `/login` → `/api/studio/handoff` → back to Studio. If `localStorage` draft exists in Studio, redirect must not overwrite/discard unsaved canvas state. |
| **4** | **User creating a new artwork** | In Community, clicking "Create" in `SocialSidebar`/`SocialTabBar` creates a DB draft and opens `PlaygroundForm` (`/create/[id]`), **not** Studio. Creating in Studio happens purely in local IndexedDB with a client-generated `projectId`. | Users may be confused by having **two competing pixel editors** (Community's embedded `PlaygroundForm` vs. external `studio.pxlb.fun`) with incompatible save formats. |
| **5** | **User reopening an existing project** | Projects created in Studio live in local IndexedDB (and optionally Google Drive). Projects created in Community's `PlaygroundForm` live in Community's `Dashboard` (`/dashboard`). **Friction:** Community's Dashboard shows Studio-published works alongside Playground works without distinguishing their origin or editor. | Clearing browser storage loses unbacked-up Studio local projects even if a published cover exists on Community. |
| **6** | **User saving and synchronizing projects** | Studio autosaves locally to IndexedDB and offers optional Google Drive backup. Community has zero knowledge of Studio project edits until the user explicitly publishes. | **Device-switch gap:** If user opens Community on Device B and sees their Studio artwork, there is no automated path to pull the editable `.pxlb`/project file from Google Drive unless Studio explicitly handles drive discovery by `projectId`. |
| **7** | **User publishing artwork to Community** | Studio sends `POST /api/studio/publish` with Bearer token, `projectId`, `title`, `caption`, `cover` PNG, and `epoch`. Community creates or updates the creation row (`status: 'published'`), uploads `cover.png`, and returns `{ id, url }`. | **Friction/Gaps:** (1) `publish` cannot set `tags`, `color_usage`, or `allow_png_download`; (2) `request.url` behind reverse proxies may build an internal host URL instead of canonical `https://pxlb.fun/creation/{id}`; (3) 512 KB PNG limit (`PIXEL_PNG_MAX_BYTES`) may reject large upscaled PNGs if Studio sends scaled exports instead of 1x/native pixel PNGs; (4) `cover.png` re-uploads don't bust `/api/pixel-cover/[id]` cache. |
| **8** | **User returning to edit previously published artwork** | **CRITICAL BREAK:** On Community (`/creation/[id]` and `/dashboard` `WorksRow`), clicking "Edit" links to `/create/[id]`. `EditCreationPage` calls `loadOwnedPixelSource()`, which looks for `source.json` in Supabase Storage. Since Studio works never upload `source.json`, `loadOwnedPixelSource()` returns `broken: true`, showing an error banner inside `PlaygroundForm` (`copy.pixelLoadError`). | **High risk:** If user clicks Save in the broken `PlaygroundForm` or expects to edit layers, they see an empty/broken canvas. Worse, Community has no "Edit in Studio" deep link (`https://studio.pxlb.fun/#project={projectId}`). |
| **9** | **User navigating between Studio and Community** | Moving from Community → Studio works via `/api/studio/handoff` (when accessible in nav). Moving from Studio → Community is a simple hyperlink (`https://pxlb.fun`). **Friction:** No contextual back-navigation (e.g., returning to the published creation page or user's Community profile/dashboard), and no language parameter (`?lang=id` / `en`) synchronization. | Minor UX disorientation; loss of active locale if user switches apps. |
| **10** | **User logging out or experiencing an expired session** | **Community Logout:** `logoutAction` bumps `studio_session_epoch` and clears `pxlb.fun` cookies. Studio is **not notified immediately**; it discovers revocation only on `/api/studio/epoch` check or failed `/api/studio/publish` (`401 session_revoked`). **Token Expiry:** Access tokens expire in ~1 hour. If Studio uses Supabase `refreshToken` directly while Community middleware also refreshes cookies, Supabase **Refresh Token Rotation** invalidates the other session! | **High UX risk:** User spends 45+ minutes drawing in Studio, clicks "Publish", and gets `401 session_revoked` or `401 not_authenticated` due to token expiry/rotation mismatch. If Studio doesn't preserve the unsent publish draft and offer inline re-auth without page reload loss, user experiences frustration or loses metadata. |

---

## Phase 3 — Architecture Assessment

### 3.1 Cross-Domain Session Security & Token Lifecycle
- **Why the Nonce Bridge (`#pxlb_nonce`) is sound:** Sharing cookies via `.pxlb.fun` would expose Community's HTTP/JS session cookies to any subdomain script, fail completely on `localhost` cross-port dev, and conflict with `@supabase/ssr` cookie chunking. Passing a short-lived (60s), single-use UUID nonce in the URL **hash fragment** ensures credentials never appear in server access logs, `Referer` headers, or browser history (via `location.replace`).
- **Critical Vulnerability / Flaw in Current Session Handshake:**
  Currently, `/api/studio/session` returns Community's raw Supabase `accessToken` **and** `refreshToken` (`app/api/studio/session/route.ts:47-48`). By default, Supabase Auth enables **Refresh Token Rotation** with a short reuse interval (10 seconds).
  - If the user keeps `pxlb.fun` open in Tab A (where `middleware.ts` refreshes cookies on navigation) AND works in `studio.pxlb.fun` in Tab B (which calls `supabase.auth.refreshSession()` after 1 hour), **whichever app refreshes second will trigger Supabase Refresh Token Reuse Detection**, causing Supabase to **revoke the entire user session family across both apps**!
  - **Assessment:** Studio should **NOT** hold or rotate Community's `refreshToken`. Instead, Studio should use **short-lived access tokens or a Community-issued Studio session token**, and when an access token expires (`401`) in Studio, Studio should either refresh silently via a hidden/popup `/api/studio/handoff` re-issue (while Community cookie session is still valid) OR prompt a non-destructive re-auth flow that preserves the local IndexedDB canvas.

### 3.2 User Ownership & Authorization
- Community enforces ownership cleanly via PostgreSQL RLS (`auth.uid()`) using `createBearerSupabase(token)` (`lib/studio/bearer.ts`) — zero reliance on `SUPABASE_SERVICE_ROLE_KEY` in the Next.js server. This is **architecturally superior** to service-role proxy endpoints because database-level RLS guarantees Tenant B can never overwrite Tenant A's creation or storage path even if an API bug occurs.
- The `creations_studio_source_path_uidx` index guarantees deterministic 1-to-1 upsert semantics for `(user_id, "studio-next/{projectId}")`, preventing duplicate gallery posts on re-publish.

### 3.3 Project Storage Independence & Google Drive Integration
- Keeping full multi-layer/frame project documents in Studio's **IndexedDB** + optional **Google Drive** (`drive.file` / `appDataFolder` scope) completely decouples Studio's high-frequency autosave loop from Community's Supabase database and 512 KB storage object cap.
- Community remains lean: each Studio-published artwork consumes only 1 row in `public.creations` and 1 PNG file (`cover.png`) in `pixel-creations`.
- Because Studio also allows guest/offline work, local-first storage guarantees zero data loss even if the user's Community session expires or is revoked.

### 3.4 Image, Metadata Transfer, & Origin Discrimination
- Currently, `creations.content` distinguishes Studio works via `content.source_path = "studio-next/{projectId}"` (`lib/studio/publish.ts:32`).
- However, **Community's UI and query layers do not inspect `source_path` for `studio-next/`**. As a result:
  - `CARD_COLUMNS` (`features/creations/queries.ts:78`) omits `content`, so Dashboard (`WorksRow`) and cards cannot tell whether an artwork came from Studio or the legacy Playground.
  - `/create/[id]` and `forkCreationAction` treat `studio-next/*` rows identically to legacy Playground rows, causing predictable `source.json` 404 failures.
- **Metadata Parity:** Community's Explore filters, detail pages, and search rely heavily on `tags`, `color_usage` (palette swatches), `category` (canvas preset), and `allow_png_download`. Because `/api/studio/publish` currently ignores `tags`, `color_usage`, and `allow_png_download`, Studio artworks appear sparser on Explore/Detail pages than legacy Playground artworks.

### 3.5 Legacy Database Artifacts Cleanup
- `supabase/migrations/20261130120000_studio_handoff.sql` currently mixes two different designs:
  1. `studio_handoff_tokens` (service-role table) + `community-covers` bucket — **unused by the codebase**.
  2. `studio_handoffs` + `studio_session_epoch` + `creations_studio_source_path_uidx` + `pixel-creations` bucket — **actively used by `/api/studio/*`**.
  Keeping unused tables/buckets with permissive policies creates maintenance confusion.

---

## Phase 4 — Recommendations

### A. Recommended Product Experience

1. **Clear Role Separation (No Competing Editors):**
   - **PXLB Community (`pxlb.fun`)** is the social network: Discovery (Explore), Home Feed, Profiles, Collections (Saved/Liked/Archive), Comments, Remixes, and Portfolio Management (Dashboard).
   - **PXLB Studio (`studio.pxlb.fun`)** is the primary Pixel Art Creation Workspace: Canvas drawing, layers, animation frames, palettes, local IndexedDB project library, Google Drive backup, and "Publish to PXLB".
   - Community's legacy internal `PlaygroundForm` (`/create/[id]`) should be retained **only** as a read/edit fallback for historical non-Studio (`!source_path.startsWith("studio-next/")`) artworks during transition, while all **new** creation entry points route to Studio.
2. **Unified Entry Points:**
   - Every logged-in member sees a prominent **Studio** entry point in the desktop `SocialSidebar`, mobile `SocialTabBar` / `MobileMenuSheet`, and `Dashboard` header.
   - Clicking **Create / Open Studio** from Community launches Studio seamlessly with the user's identity attached (via `/api/studio/handoff`), never blocking guests who visit `studio.pxlb.fun` directly.
3. **Origin-Aware Portfolio & Detail Views:**
   - Studio-authored works on `/creation/[id]` and `/dashboard` display a subtle **"Created in PXLB Studio"** badge.
   - Clicking **"Edit"** on a Studio-authored work launches `https://studio.pxlb.fun/#project={projectId}` (with handoff if needed) instead of Community's broken `/create/[id]` editor.
   - Clicking **"Remix"** on a Studio-authored work either opens the published `cover.png` as a new canvas layer in Studio (`https://studio.pxlb.fun/#remix_url=...&remix_id=...`) or clearly disables layer-source remixing until Studio supports image-layer import.

---

### B. Recommended Architecture

```
┌──────────────────────────────────────────────────────────────────────────────────────────┐
│                               BROWSER (pxlb.fun & studio.pxlb.fun)                       │
│                                                                                          │
│  ┌────────────────────────────────────┐        ┌──────────────────────────────────────┐  │
│  │       PXLB Community Client        │        │         PXLB Studio Client           │  │
│  │        (https://pxlb.fun)          │        │     (https://studio.pxlb.fun)        │  │
│  │                                    │        │                                      │  │
│  │  • Cookie-based SSR session        │        │  • IndexedDB (projects, cels, undo)  │  │
│  │  • SocialSidebar -> Studio link    │        │  • Google Drive API (optional sync)  │  │
│  │  • Edit in Studio deep-link        │        │  • Memory-held accessToken + epoch   │  │
│  └─────────────────┬──────────────────┘        └──────────────────┬───────────────────┘  │
└────────────────────┼──────────────────────────────────────────────┼──────────────────────┘
                     │ 1. GET /api/studio/handoff?lang=...          │ 2. POST /api/studio/session
                     │    (Returns HTML bridge -> #pxlb_nonce)      │    POST /api/studio/epoch
                     │                                              │    POST /api/studio/publish
                     ▼                                              ▼
┌──────────────────────────────────────────────────────────────────────────────────────────┐
│                        PXLB Community Backend (Next.js App Router)                       │
│                                                                                          │
│  • /api/studio/handoff  (Cookie auth -> AES-GCM seal -> studio_handoffs)                 │
│  • /api/studio/session  (CORS -> consume_studio_handoff -> { user, accessToken, epoch }) │
│  • /api/studio/epoch    (CORS + Bearer -> check studio_session_epoch)                    │
│  • /api/studio/publish  (CORS + Bearer -> check epoch -> upsert creation + cover.png)    │
│  • /api/studio/logout   (Cookie auth -> bump_studio_epoch -> redirect ?pxlb_logged_out)  │
└──────────────────────────────────────────────┬───────────────────────────────────────────┘
                                               │ User-Scoped RLS (Anon Key + Bearer/Cookie)
                                               ▼
┌──────────────────────────────────────────────────────────────────────────────────────────┐
│                                   Supabase (PostgreSQL + Storage)                        │
│                                                                                          │
│  • public.profiles             (identity, username, avatar_config, onboarding gate)      │
│  • public.studio_handoffs      (single-use encrypted nonce tickets, 60s TTL)             │
│  • public.studio_session_epoch (monotonic counter for instant cross-origin revocation)   │
│  • public.creations            (metadata, unique index on user_id + studio-next/{id})    │
│  • storage: pixel-creations    ({user_id}/{creation_id}/cover.png)                       │
└──────────────────────────────────────────────────────────────────────────────────────────┘
```

#### Architectural Principles & Why This Strategy Wins
1. **No Refresh Token Sharing (Solves Token Rotation Collisions):**
   - *Problem:* Sharing Supabase `refreshToken` between Community cookies and Studio JS triggers Refresh Token Reuse revocation.
   - *Solution:* `/api/studio/session` issues only `accessToken`, `expiresAt`, `epoch`, and `user` (omit `refreshToken` from active Studio rotation). When `accessToken` nears expiry in Studio, Studio performs a silent iframe/popup or explicit one-click re-handoff against `https://pxlb.fun/api/studio/handoff?mode=refresh` (which reads the active Community cookie session and issues a fresh nonce/accessToken), falling back to a login prompt only if the Community session itself expired.
   - *Why preferable:* Eliminates Supabase refresh-token race conditions without creating custom JWT signing keys or sharing `.pxlb.fun` cookies.
2. **Idempotent Cover-Only Publishing + Cache Busting:**
   - *Problem:* Re-publishing an updated Studio project writes to the same `{userId}/{creationId}/cover.png`, which `/api/pixel-cover/[id]` caches for 60s (`Cache-Control: public, max-age=60`).
   - *Solution:* Store `cover_url = /api/pixel-cover/${creationId}?v=${Date.now()}` (or `updated_at` timestamp) on every publish in `/api/studio/publish`, and ensure `/api/pixel-cover/[id]` supports immutable/revalidated caching safely.
   - *Why preferable:* Guarantees instant thumbnail updates across Explore, Home Feed, and Profile immediately after re-publishing from Studio, without altering storage bucket structure.
3. **Origin-Based Routing (`studio-next/{projectId}`):**
   - *Problem:* Community routes all `/create/[id]` and `forkCreationAction` calls to `PlaygroundForm` / `source.json`, breaking Studio works.
   - *Solution:* Expose a lightweight derived boolean `isStudioWork` + `studioProjectId` on `CreationCard` and `CreationRow` (computed server-side from `content->>'source_path'`), and route Edit/Remix actions to `https://studio.pxlb.fun/#project={projectId}` (or `#remix_cover={coverUrl}&remix_from={id}`).
   - *Why preferable:* Requires zero database schema changes (leverages existing `content.source_path`), preserves 100% backward compatibility with legacy Playground creations, and eliminates the `broken: true` editor crash.

---

### C. Recommended User Journeys (All 10 Scenarios)

1. **New User Registering Through Community:**
   - Registers at `/register` → verifies email → sets username/avatar at `/welcome` → lands on `/home`.
   - Sees **"Studio"** in `SocialSidebar` (desktop) and `MobileMenuSheet` / `SocialTabBar` (mobile). Clicking it triggers `/api/studio/handoff?lang={lang}` and opens `studio.pxlb.fun` signed in.
2. **Existing Community User Opening Studio:**
   - Clicks "Studio" from `SocialSidebar`, `Dashboard`, or `/create`.
   - Community verifies session + onboarding, mints 60s nonce, bridges to `studio.pxlb.fun/#pxlb_nonce=...`, Studio exchanges nonce via `POST /api/studio/session`, clears URL hash via `history.replaceState`, and displays user's avatar & `@username` in Studio's top bar.
3. **User Accessing Studio Directly:**
   - Opens `studio.pxlb.fun`. Editor loads immediately from IndexedDB with zero login barrier.
   - Top bar shows **"Sign in with PXLB"** (`https://pxlb.fun/api/studio/handoff?lang=...`). Clicking it preserves any active local canvas in IndexedDB, authenticates on Community, and returns via `#pxlb_nonce=...` to attach the user's account to the active workspace.
4. **User Creating a New Artwork:**
   - In Studio: creates new canvas (presets or custom dimensions) → assigned UUID `projectId` → autosaved to IndexedDB every stroke/debounced interval.
   - In Community: clicking "Create" either opens Studio directly or presents a clear choice dialog highlighting **"Open PXLB Studio (Recommended)"** alongside legacy quick-sketch fallback if retained.
5. **User Reopening an Existing Project:**
   - In Studio: opens Studio's local Project Library (IndexedDB) or Google Drive Picker to resume any project.
   - From Community Dashboard: clicks **"Edit in Studio"** on a Studio-authored card → opens `https://studio.pxlb.fun/#project={projectId}` (after handoff if signed in).
6. **User Saving and Synchronizing Projects:**
   - Local edits autosave to IndexedDB instantly.
   - If user connects Google Drive inside Studio, user can save/sync `.pxlb` project backups to their personal Drive folder (`appDataFolder` or dedicated `PXLB Studio` folder) independently of Community.
   - If user opens `studio.pxlb.fun/#project={projectId}` on a *second* device where IndexedDB lacks `projectId`, Studio checks connected Google Drive for `projectId`, or displays a clear recovery prompt ("Project not found on this device — Restore from Google Drive or Import `.pxlb` file").
7. **User Publishing Artwork to Community:**
   - User clicks **"Publish to PXLB"** in Studio.
   - If unauthenticated or token expired: Studio triggers non-destructive Community re-auth (preserving local canvas and draft publish form state).
   - Studio exports native `cover.png` (respecting 512 KB cap; validates dimensions against `PIXEL_CANVAS_MIN/MAX/AREA_MAX`), collects `title`, `caption`, `tags`, `allowPngDownload`, and `colorUsage` (auto-extracted from rendered PNG or document palette).
   - Studio calls `POST /api/studio/publish` → receives `{ id, url }` → shows confirmation modal with **"View on Community"** (`https://pxlb.fun/creation/{id}`) and **"Copy Share Link"**.
8. **User Returning to Edit Previously Published Artwork:**
   - User views artwork on `https://pxlb.fun/creation/{id}` or `/dashboard`.
   - Community detects `source_path` starts with `studio-next/`, hides legacy `PlaygroundForm` edit link, and renders **"Edit in Studio"** → redirects via `/api/studio/handoff?project={projectId}&lang={lang}` → `https://studio.pxlb.fun/#project={projectId}`.
   - User edits in Studio and clicks **"Update on PXLB"** → `POST /api/studio/publish` updates the existing `creationId` (via `creations_studio_source_path_uidx`) and bumps `cover_url` cache query parameter.
9. **User Navigating Between Studio and Community:**
   - Studio header includes PXLB mark + **"Community"** link (`https://pxlb.fun/{lang}/explore` or `/home`), plus **"My Works"** (`https://pxlb.fun/{lang}/dashboard`) when signed in.
   - Community `SocialSidebar` and `Dashboard` include **"Studio"** link (`https://pxlb.fun/api/studio/handoff?lang={lang}`).
   - Locale (`id` / `en`) is passed in query params (`?lang=`) across handoff and back-links so language stays consistent.
10. **User Logging Out or Experiencing an Expired Session:**
    - **Logout from Community:** Bumps `studio_session_epoch` (`bumpStudioEpoch()`). Next time Studio checks `/api/studio/epoch` (on window focus, periodic check, or publish attempt), Studio receives `401 session_revoked`, clears in-memory auth state, switches UI to guest mode, and **keeps all local IndexedDB projects untouched**.
    - **Logout from Studio:** Redirects to `https://pxlb.fun/api/studio/logout?return_to=https://studio.pxlb.fun`, which bumps epoch, clears Community cookies, and returns to `studio.pxlb.fun/?pxlb_logged_out=1`.
    - **Session Expiry during Publish:** Studio receives `401`, saves pending publish form fields locally in IndexedDB, and shows an inline **"Reconnect PXLB Account to Finish Publishing"** button so zero artwork or caption text is lost.

---

### D. Required Changes

#### 1. PXLB Community Repository (`AgungCahyo/PXLAB`)

| Category | Target Area | Exact Required Change | Rationale / Problem Solved |
|---|---|---|---|
| **Navigation** | `components/layout/SocialNav.tsx` | Add a `"studio"` navigation item to `SocialSidebar` (and optionally inside `MobileMenuSheet` / `Create` menu) pointing to `/api/studio/handoff?lang=${lang}`. | Fixes the bug where `SiteHeader` hides `SiteNav` for logged-in desktop members (`md:hidden`), leaving no Studio link in the desktop sidebar. |
| **Navigation** | `app/[lang]/(member)/dashboard/page.tsx` | Add an **"Open Studio"** button alongside `"New Artwork"` (`NewArtworkTrigger`) in the Dashboard header action group. | Gives creators direct one-click access to Studio from their portfolio manager. |
| **Handoff API** | `app/api/studio/handoff/route.ts` & `lib/studio/bridge.ts` | 1. Preserve `?lang=${lang}` and optional `project` / `return_origin` in login redirect `next` param.<br>2. Validate optional `origin` query param against `isStudioOrigin()` instead of hardcoding `studioOrigins()[0]`.<br>3. Forward optional `project` ID into the hash fragment (`#pxlb_nonce=...&project=...`) for Edit-in-Studio deep-linking.<br>4. Return an HTML error page (localized) instead of raw JSON `503` when `handoff_not_configured` occurs on browser GET requests. | Enables deep-linking from Community to a specific Studio project, preserves Indonesian/English locale across login redirects, and prevents raw JSON screens on configuration errors. |
| **Session API** | `app/api/studio/session/route.ts` | Stop returning `refreshToken` (or deprecate its use in Studio) and instead rely on short-lived access tokens + silent/explicit re-handoff. | Prevents Supabase Refresh Token Rotation reuse errors across the two domains. |
| **Auth Actions** | `features/auth/actions.ts` | Call `await bumpStudioEpoch(supabase)` inside `updatePasswordAction` before `signOut({ scope: "global" })` (`line 388`), matching `changePasswordAction` and `signOutEverywhereAction`. | Ensures password resets also invalidate any active Studio session tokens. |
| **Publish API** | `app/api/studio/publish/route.ts` | 1. Accept optional `tags` (validated with `creationTagsSchema`), `colorUsage` (validated with `colorUsageSchema`), and `allowPngDownload` boolean in `FormData`.<br>2. Set `cover_url: \`${pixelCoverUrl(creationId)}?v=${Date.now()}\`` (or `updated_at` epoch) on update for cache busting.<br>3. Construct the returned `url` using canonical site origin (`siteOrigin()`) rather than `request.url` so reverse-proxy internal hosts never leak into the response. | Achieves metadata parity with Community Playground works, fixes stale cover caching on re-publish, and fixes proxy host URL bugs. |
| **Creation Queries & UI** | `features/creations/queries.ts`, `components/creations/WorksRow.tsx`, `app/[lang]/(public)/creation/[id]/page.tsx`, `components/community/CreationCommunity.tsx` | 1. Derive `studioProjectId: string \| null` (`content->>'source_path'` starting with `studio-next/`) in `CARD_COLUMNS` / `CreationCard` and `CreationRow`.<br>2. When `studioProjectId` is present, route Edit buttons (`WorksRow` and `CreationDetailPage` `editHref`) to `/api/studio/handoff?lang=${lang}&project=${studioProjectId}` ("Edit in Studio") instead of `/create/${id}`.<br>3. Render a subtle "Created in PXLB Studio" badge on `CreationDetailPage`.<br>4. Handle Remix on Studio creations cleanly: either disable `source.json`-based remixing or redirect to Studio (`https://studio.pxlb.fun/#remix_cover=...`) instead of calling `forkPixelCreation()` which crashes on missing `source.json`. | Eliminates the `broken: true` (`PlaygroundForm`) crash when editing Studio artworks and the `invalid_input` crash when remixing them. |
| **Edit Route Guard** | `app/[lang]/(member)/create/[id]/page.tsx` | If `creation.content?.source_path` starts with `studio-next/`, redirect to `/api/studio/handoff?lang=${raw}&project=${projectId}` (or render a dedicated "Open in PXLB Studio" handoff interstitial) instead of mounting `PlaygroundForm` with `loadBroken={true}`. | Protects direct URL visits to `/create/[id]` for Studio-authored works. |
| **DB Migration Hygiene** | `supabase/migrations/` | Add a cleanup migration (do not rewrite applied migrations) to drop unused `public.studio_handoff_tokens` and unused `community-covers` bucket policies if never used in production, or document their retirement. | Keeps Supabase schema clean and unambiguous. |

#### 2. PXLB Studio Repository (`studio.pxlb.fun` — External Repo)

> **Note:** Exact file paths in the Studio repo are outside this workspace and must be verified inside that repo before editing.

1. **Fragment Bootstrap Parser:**
   - Parse `#pxlb_nonce=...`, optional `&project=...`, and optional `&remix_cover=...` on boot.
   - Immediately strip auth parameters from `window.location.hash` via `history.replaceState(null, "", location.pathname + location.search)`.
   - Exchange `nonce` via `POST https://pxlb.fun/api/studio/session` (`Content-Type: application/json`), storing `user`, `accessToken`, `expiresAt`, and `epoch` in memory / session storage (never storing `refreshToken`).
2. **Project Open & Deep-Link Handler (`#project={projectId}`):**
   - Look up `projectId` in local IndexedDB.
   - If missing locally and Google Drive backup is connected, query Google Drive for `{projectId}` and offer one-click restore.
   - If unavailable in both, display a clean recovery modal (import `.pxlb` file or start a new canvas).
3. **Epoch & Re-Auth Guard:**
   - Poll `POST https://pxlb.fun/api/studio/epoch` on tab focus (`visibilitychange`) and prior to publish.
   - If `401 session_revoked` or token expired (`Date.now() >= expiresAt`), clear auth state while preserving IndexedDB canvas, and prompt non-destructive re-auth (`https://pxlb.fun/api/studio/handoff`).
4. **Google Drive Backup Sync:**
   - Keep Google Drive OAuth client-side using user-initiated Drive backup (`drive.file` scope), storing serialized Studio project JSON/assets cleanly per `projectId`.
5. **Publish Dialog & Payload:**
   - Export native 1x `cover.png` (under 512 KB, matching canvas width/height within `PIXEL_CANVAS_MIN/MAX`).
   - Collect `title`, `caption`, `tags`, `allowPngDownload`, and extracted `colorUsage`.
   - Submit `POST https://pxlb.fun/api/studio/publish` with `Authorization: Bearer ${accessToken}` and `epoch`.
6. **Navigation Consistency & Logout:**
   - Header links: **"Community"** (`https://pxlb.fun`), **"My Works"** (`https://pxlb.fun/dashboard`), and **"Sign Out"** (`https://pxlb.fun/api/studio/logout?return_to=https://studio.pxlb.fun`).
   - Handle `?pxlb_logged_out=1` on return by clearing Studio auth state and cleaning the URL.

---

### E. Implementation Roadmap

#### Phase 1 — P0 Critical Fixes (Unblock Core Flows & Prevent Errors)
1. **Desktop Navigation Fix (`Community`):** Add Studio entry point to `SocialSidebar` (`SocialNav.tsx`) and `Dashboard` (`dashboard/page.tsx`).
2. **Edit-in-Studio Routing (`Community`):** Detect `studio-next/{projectId}` on `CreationCard`/`CreationRow`, route Edit actions and `/create/[id]` directly to `/api/studio/handoff?project={projectId}`, and prevent `PlaygroundForm` `broken: true` errors.
3. **Remix Crash Prevention (`Community`):** Prevent `forkPixelCreation()` from running on `studio-next/*` creations (route to Studio image-remix or gracefully hide/adapt the Remix button until Studio supports `#remix_cover=`).
4. **Refresh Token Isolation (`Community` & `Studio`):** Remove `refreshToken` dependency from Studio session exchange; implement non-destructive re-handoff on token expiry in Studio and `bumpStudioEpoch` in `updatePasswordAction`.
5. **Deep-Link & Locale Handoff Support (`Community` & `Studio`):** Support `?project=` and `?lang=` preservation through `/api/studio/handoff` and Studio's `#pxlb_nonce=` boot parser.

#### Phase 2 — P1 UX & Metadata Parity
1. **Rich Publishing Metadata (`Community` & `Studio`):** Extend `/api/studio/publish` to accept `tags`, `colorUsage`, and `allowPngDownload`.
2. **Cover Cache Busting & Canonical URL Fix (`Community`):** Append `?v={timestamp}` to `cover_url` on publish and use `siteOrigin()` for the returned creation URL.
3. **Localized Handoff Error UI (`Community`):** Replace raw JSON `503` error responses on browser `GET /api/studio/handoff` with a clean error page containing a "Return to Community" button.
4. **Studio Attribution Badge (`Community`):** Display a "Created in PXLB Studio" label on `/creation/[id]`.

#### Phase 3 — P2 Ecosystem Resilience & Cleanup
1. **Google Drive Project Resolution (`Studio`):** Auto-discover Drive backups when `#project={projectId}` is missing from local IndexedDB on a new device.
2. **Schema Cleanup (`Community`):** Add a follow-up migration to clean up unused `studio_handoff_tokens` / `community-covers` artifacts if confirmed unused in production.
3. **End-to-End Integration Tests:** Add Playwright E2E tests covering handoff bridge, publish, edit-in-Studio redirect, and logout epoch revocation.

---

### F. Risks & Mitigations

| Risk Area | Specific Risk | Severity | Mitigation |
|---|---|---|---|
| **Session Management** | Supabase Refresh Token Rotation invalidates sessions across `pxlb.fun` and `studio.pxlb.fun` if both clients hold and refresh the same `refresh_token`. | **High** | Remove `refreshToken` from Studio's active auth lifecycle; use Community cookie session + `/api/studio/handoff` re-issuance when Studio's short-lived `accessToken` expires. |
| **Data Integrity** | User clicks "Edit" on a Studio-published creation on Community and lands in `PlaygroundForm` with `loadBroken={true}`. | **High** | Gate `/create/[id]` and `WorksRow` / `CreationDetailPage` edit links on `source_path.startsWith("studio-next/")` and redirect to Studio. |
| **Data Loss (Local-First)** | User creates art in Studio on Browser A, clears browser site data, or switches to Device B without backing up to Google Drive. | **Medium** | Clearly display backup status in Studio ("Saved locally" vs. "Backed up to Google Drive") and prompt users to connect Google Drive or export `.pxlb` backups. |
| **Publishing Failure** | PNG exported by Studio exceeds `PIXEL_PNG_MAX_BYTES` (512 KB) or `PIXEL_CANVAS_MAX`, causing `400 invalid_cover`. | **Medium** | Studio must export 1x native pixel-grid PNG (not upscaled 10x display PNG) for `/api/studio/publish` and check byte size client-side before upload. |
| **Synchronization / Stale UI** | Re-publishing an updated artwork from Studio overwrites `cover.png`, but browsers/CDNs serve the cached image for 60s (`max-age=60`). | **Low** | Append `?v=${Date.now()}` to `cover_url` during `/api/studio/publish` DB update. |
| **Security (CSRF / Open Redirect)** | Malicious `return_to` or `origin` parameters on `/api/studio/handoff` or `/api/studio/logout` could leak nonces or redirect users off-site. | **High** | Strictly enforce `isStudioOrigin()` (`lib/studio/origins.ts`) on every redirect target and CORS header; ensure production strips all `localhost`/`127.0.0.1` origins. |

---

### G. Acceptance Criteria

The Studio–Community integration is complete and verified only when all of the following objectively measurable conditions pass:

1. **Navigation Discovery:** A logged-in member on both desktop (`>= 768px`, `SocialSidebar`) and mobile (`< 768px`, `MobileMenuSheet`) can reach PXLB Studio in 1 click from Community without manually visiting `/create`.
2. **Zero-Leakage Handoff:** Clicking Studio in Community triggers `/api/studio/handoff`, writes one row to `studio_handoffs`, redirects to `https://studio.pxlb.fun/#pxlb_nonce=<uuid>`, exchanges the nonce exactly once via `POST /api/studio/session`, and leaves zero tokens in browser URL history, query strings, or server logs. Replaying the same nonce returns `401 invalid_code`.
3. **Guest Autonomy:** Opening `https://studio.pxlb.fun` directly in an incognito browser allows drawing, local IndexedDB saving, and exporting without requiring a Community account.
4. **Idempotent Publishing & Cache Freshness:** Publishing a Studio project (`projectId = P`) creates one `creations` row (`content.source_path = "studio-next/P"`). Re-publishing project `P` updates the same `creationId` (no duplicate row) and immediately displays the updated cover image on `/creation/{id}` and `/explore` without waiting 60s for cache expiry.
5. **Metadata Parity:** Artworks published from Studio display `title`, `caption`, `tags`, `category`, `color_usage` palette, and `allow_png_download` controls identically to native Community works.
6. **Origin-Aware Edit & Remix:** Clicking "Edit" on a Studio-published creation on `/dashboard` or `/creation/{id}` opens `https://studio.pxlb.fun/#project={projectId}` cleanly; `/create/[id]` never renders `PlaygroundForm` with `loadBroken={true}` for a `studio-next/*` creation, and clicking "Remix" never fails with `400 invalid_input`.
7. **Cross-Origin Revocation:** Logging out or resetting a password on `pxlb.fun` increments `studio_session_epoch`. Subsequent `POST /api/studio/epoch` or `POST /api/studio/publish` requests from Studio return `401 session_revoked`, and Studio transitions to guest mode while preserving 100% of unsaved local IndexedDB artworks.
8. **Session Stability Under Active Use:** Using Community in one tab and Studio in another tab simultaneously across >1 hour does **not** trigger Supabase Refresh Token Reuse invalidation.
9. **Automated Verification:** `npm test`, `npm run typecheck`, `npm run lint`, and `npm run build` pass in the Community repository, alongside an end-to-end verification checklist executed against live `https://pxlb.fun` and `https://studio.pxlb.fun`.

---

## Summary of Major Recommendations (Decision Rubric)

| Recommendation | 1. Problem Solved | 2. Why Preferable to Alternatives | 3. Existing Dependency | 4. Required Changes | 5. Verification Method |
|---|---|---|---|---|---|
| **R1: Keep Nonce-to-Bearer Bridge & Drop Shared `refreshToken`** | Prevents Supabase Refresh Token Rotation collisions and subdomain cookie leakage. | Safer than `.pxlb.fun` wildcard cookies; simpler than building a full OAuth 2.0 provider. | `app/api/studio/handoff`, `session`, `epoch`, `lib/studio/handoff.ts` | Omit `refreshToken` in Studio active rotation; implement silent/inline re-handoff in Studio; add `bumpStudioEpoch` to `updatePasswordAction`. | Simultaneous 2-tab test across token expiry + logout epoch test returning `401 session_revoked`. |
| **R2: Origin-Aware Edit & Remix Routing (`studio-next/*`)** | Fixes `loadBroken={true}` crash on `/create/[id]` and `invalid_input` crash on `forkCreationAction`. | Zero schema migration required; preserves legacy Playground works without breaking them. | `content.source_path` in `creations`, `lib/studio/publish.ts` | Expose `studioProjectId` in queries; update `WorksRow`, `CreationDetailPage`, `/create/[id]`, and `handoff` route to deep-link `#project=`. | Create artwork in Studio, publish, click Edit on Dashboard & Detail page, verify Studio opens project without `pixelLoadError`. |
| **R3: Add Studio to Desktop Member `SocialSidebar` & Dashboard** | Resolves invisible Studio entry point for logged-in desktop users (`SiteHeader` `md:hidden`). | Surfaces Studio as the primary editor without breaking existing mobile or guest nav. | `components/layout/SocialNav.tsx`, `dashboard/page.tsx` | Add Studio link to `SocialSidebar` and Dashboard header. | Inspect desktop (`1440px`) and mobile (`390px`) DOM while authenticated; verify `data-testid` / href points to `/api/studio/handoff`. |
| **R4: Publish Metadata Parity & Cover Cache Busting** | Studio works currently lack tags, color palettes, download permissions, and show stale covers on update. | Keeps Studio local-first while making Studio works first-class citizens in Explore/Search. | `app/api/studio/publish/route.ts`, `lib/validations/creation.ts` | Accept `tags`, `colorUsage`, `allowPngDownload` in `FormData`; append `?v=` timestamp to `cover_url`; use `siteOrigin()`. | Publish with tags/palette, re-publish edited cover, verify immediate visual update and populated detail page. |
