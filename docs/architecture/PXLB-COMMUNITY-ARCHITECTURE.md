# PXLB Community Architecture

**Document:** `docs/architecture/PXLB-COMMUNITY-ARCHITECTURE.md`  
**Status:** Active Reference (Updated for PXLB Ecosystem Overhaul, 2026-12-01)  
**Repository:** `AgungCahyo/PXLAB` (`https://pxlb.fun`)  
**Stack:** Next.js 16 App Router, React 19, TypeScript, Tailwind CSS v4, Zod, Vitest, Supabase (Auth, PostgreSQL + RLS, Storage)

---

## 1. Product & Domain Responsibilities

PXLB Community (`pxlb.fun`) is the social, identity, discovery, and community coordination layer of the PXLB pixel-art ecosystem:

- **Identity & Auth**: Supabase SSR cookie authentication (`middleware.ts`, `lib/supabase/server.ts`, `features/auth/actions.ts`), email verification, password recovery (`auth/recovery/route.ts`), Google OAuth (`auth/callback/route.ts`), and mandatory username/profile onboarding (`app/[lang]/(member)/welcome/page.tsx`, `needsOnboarding`).
- **Discovery & Feeds**: Bilingual (`id` root / `en` `/en` rewrite in `next.config.ts`) public feeds (`/` landing, `/home` following + discovery + active challenges sidebar, `/explore` search/category/tag filters, `/creators` directory, `/space` Common Space preview).
- **Artworks & Legacy Playground**: Public showcase (`/creation/[id]`), PNG/share/OG/QR API routes (`/api/pixel-cover/[id]`, `/api/pixel-download/[id]`, `/api/share-export/[id]`, `/api/og/creation/[id]`, `/api/qr/creation/[id]`), plus the embedded legacy editor (`/create`, `/create/[id]` -> `PlaygroundForm` / `PixelBoard`) for historical non-Studio works and quick canvas launches.
- **Social Interactions**: Appreciations (`reactions`), threaded comments (`comments`), creation-owner comment visibility moderation (`owner_set_comment_status`), follower/following graph (`follows`, `get_profile_follow_stats`, `list_profile_follows`), remix provenance (`forked_from`), and unified Activity inbox (`/activity`, `features/community/activity.ts`).
- **Communities**: Groups (`/groups`, `/groups/[slug]`), invite-only group workflows (`group_invites` + `respond_group_invite`), owner/moderator role boundaries, inline-editable & paginated group discussions (`group_posts`), and Challenges (`/challenges`, `/challenges/[slug]`) with canvas preset matching, deadline extension, and context-aware `/create` & Studio launch paths.
- **Cross-App Studio Bridge**: Stateless nonce-to-Bearer authentication, epoch revocation, and cover-only publishing endpoints under `/api/studio/*` connecting Community to the standalone PXLB Studio workspace (`studio.pxlb.fun`).

---

## 2. Routing & Navigation Topology

`app/[lang]/` separates access boundaries via route groups (group names do not appear in URLs):

- **`(public)`**:
  - `/` (`page.tsx`): Public landing showcase.
  - `/home`: Personalized stream + `HomeExploreSidebar` (search, trending tags, active challenges from `listChallenges`).
  - `/explore`, `/creators`, `/space`: Discovery surfaces.
  - `/u/[username]`: Public profile with follower/following counts (`getProfileFollowStats`) and paginated `ProfileFollowDialog`.
  - `/creation/[id]`: Artwork detail, appreciation, remix provenance, download control, creation-owner comment moderation, `CreationCommunity`, and origin-aware Edit/Remix routing.
  - `/groups`, `/groups/[slug]`: Group discovery and workspace.
  - `/challenges`, `/challenges/[slug]`, `/challenge`: Challenge directory and submission/entry view.
- **`(auth)`**: `/login`, `/register`, `/forgot-password`, `/reset-password`, `/verify-email`.
- **`(member)`**: Layout enforces authenticated user + completed onboarding (`needsOnboarding` redirects to `/welcome`):
  - `/welcome`, `/dashboard`, `/activity`, `/responses` (alias/legacy view), `/liked`, `/saved`, `/archive`, `/profile/edit`, `/settings`.
  - `/create`: Accepts optional `?challenge=<slug>&group=<slug>` context, resolves preset alignment, displays context banner, and links to `/api/studio/handoff`.
  - `/create/[id]`: Detects `content.source_path` starting with `studio-next/`; redirects Studio-authored works to `/api/studio/handoff?lang=...&project=...` (carrying optional `challenge` / `group`), while loading `PlaygroundForm` for legacy `source.json` pixel works with optional post-publish `challengeContext` / `groupContext` actions.
- **`admin`**: Role-gated (`is_admin()`) moderation panel.

Navigation chrome (`components/layout/SocialNav.tsx` & `SiteHeader.tsx`):
- Desktop members see `SocialSidebar`, which includes direct navigation to **Studio** (`/api/studio/handoff?lang=${lang}`, `data-testid="nav-studio-sidebar"`), Groups, Challenges, Activity (with unseen indicator), Works (`/dashboard`), and Create.
- Mobile members use `SocialTabBar` and `MobileMenuSheet`.

---

## 3. Database Schema, Migrations & RLS Model

Schema changes are strictly additive across `supabase/migrations/`:

### Core & Studio Bridge Migrations (Pre-Overhaul Baseline)
- `creations`, `profiles`, `comments`, `reactions`, `follows`, `reports`, `space_elements` (`20261116*`–`20261128*`).
- `20261130120000_studio_handoff.sql`: `studio_handoffs` (single-use sealed nonces + `consume_studio_handoff(uuid)`), `studio_session_epoch` (`bump_studio_epoch()`), and `creations_studio_source_path_uidx` unique partial index on `(user_id, (content->>'source_path'))` for idempotent Studio publishing.
- `20261201000000_groups_and_challenges.sql`: `groups`, `group_members`, `group_posts`, `challenges`, `challenge_entries`, `is_group_member`, `is_group_manager`, `touch_community_updated_at`.

### Ecosystem Overhaul Migration (`20261202000000_ecosystem_overhaul.sql`)
1. **Public Follow Counts & Paginated Lists**:
   - `public.get_profile_follow_stats(p_user_id uuid)` (`SECURITY DEFINER`, granted to `anon, authenticated`): returns `{ follower_count, following_count }` without relaxing `follows_select_own` table RLS.
   - `public.list_profile_follows(p_user_id uuid, p_kind text, p_limit integer, p_offset integer)` (`SECURITY DEFINER`, capped `1..60`): returns paginated follower/following profile summaries ordered by `followed_at desc`.
2. **Creation-Owner Comment Moderation**:
   - `public.owner_set_comment_status(p_comment_id uuid, p_status text)` (`SECURITY DEFINER`, granted to `authenticated`): allows creation owners (and admins) to hide (`hidden`) or restore (`published`) comments on their own creations without granting direct client `UPDATE` privileges on `comments.status`.
3. **Group Invitations & Role Tightening**:
   - `public.group_invites` table (`pending | accepted | declined | revoked`, partial unique index on pending `(group_id, invited_user_id)`, `group_invites_no_self` constraint).
   - `public.has_pending_group_invite(target_group_id, target_user_id)` and updated `groups_select_visible` RLS policy so invitees can inspect `invite_only` group metadata before accepting.
   - `public.respond_group_invite(p_invite_id uuid, p_decision text)` (`SECURITY DEFINER`): atomically marks an invitation `accepted`/`declined` and inserts into `group_members` (`on conflict do nothing`).
   - Updated `group_members_insert_join` policy: moderators can add regular `member` rows; only group owners can directly assign `moderator` roles.
4. **Editable Group Posts**:
   - Adds `group_posts.updated_at`, `on_group_post_updated_touch` trigger, `group_posts_update_author` RLS policy, and column-scoped `grant update (body, updated_at)`.
5. **Scalable Directory Aggregates**:
   - `public.list_group_stats(p_group_ids uuid[])` (`SECURITY INVOKER`): SQL member and post counts per group.
   - `public.list_challenge_stats(p_challenge_ids uuid[])` (`SECURITY INVOKER`): SQL count of published, unarchived entries per challenge.
   - Backend query functions (`features/communities/queries.ts`, `features/community/follows.ts`) detect missing RPC/table codes (`PGRST202`, `42883`, `42P01`, `42703`) and degrade gracefully until migrations are pushed.

---

## 4. Authorization & Permission Boundaries

Central pure policy helpers live in `lib/auth/permissions.ts` and are enforced server-side in Server Actions (`features/community/actions.ts`, `features/communities/actions.ts`, `features/creations/actions.ts`) and Postgres RLS:

- **Creation Comments**: `canModerateCreationComment` allows creation owners (excluding self-moderation) and admins via `owner_set_comment_status`.
- **Group Posts**: `canPostInGroup` and `canEditGroupPost` restrict creation/editing to active members (author-only edit).
- **Group Roles & Invites**: `canManageGroup` / `canInviteToGroup` allow owners and moderators to send/revoke invites; `canManageGroupMemberRole` and `canRemoveGroupMember` strictly restrict promotions/demotions/removals (never targeting the owner) to the group owner.
- **Challenges**: `canManageChallenge` restricts editing, status transitions, and deletion to `creator_id`; `canSubmitToChallenge` enforces `status === 'active'`, active time window (`starts_at <= now <= ends_at`), optional `group_id` membership, and per-user cap (`CHALLENGE_ENTRIES_PER_USER_MAX`). `challengeMatchesCanvasPreset` highlights size alignment in UI without blocking creation.

---

## 5. Social, Activity & Context Workflows

- **Activity Aggregation (`features/community/activity.ts`)**: Aggregates up to 40 items across a 90-day lookback (`comment`, `reply`, `appreciate`, `remix`, `follow`, `challenge_entry`, `group_post`, `group_invite`) and tracks unseen state via `profiles.activity_seen_at`, routing clicks directly to `targetPath` (`/challenges/[slug]`, `/groups/[slug]`) or `/creation/[id]` / `/u/[username]`.
- **Creation Context Loop (`/create` -> `PlaygroundForm` -> Communities)**:
  - Launching `/create?challenge=<slug>&group=<slug>` pre-selects the matching `PIXEL_SIZE_PRESETS` canvas size in `PixelNewForm` when no conflicting choice exists, forwards `challenge` and `group` query parameters across `createDraftAction` redirects into `/create/[id]`, and exposes one-click **Submit to challenge** and **Share to group** actions inside `PlaygroundForm`'s post-publish dialog.
- **Studio-Originated Works Lifecycle**:
  - `cardFromRow()` and `getPublishedCreation()` derive `studioProjectId` from `content.source_path = "studio-next/<projectId>"`.
  - Dashboard (`WorksRow`) and `/creation/[id]` render a Studio origin badge and route **Edit** directly to `/api/studio/handoff?lang=...&project=...`, preventing legacy `source.json` load failures.
  - Community `forkCreationAction` explicitly blocks legacy `source.json` forking of `studio-next/*` rows (`studio_remix_unavailable`), reserving Studio remix handoff (`#remix_from=<creationId>`) for Studio's image-import pipeline.
