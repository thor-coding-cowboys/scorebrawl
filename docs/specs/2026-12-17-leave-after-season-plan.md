# Leave after this season — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Players opt themselves out of future seasons (stay in current) and rejoin later, on web and mobile.

**Architecture:** Two tRPC mutations on `playerRouter` act on the caller's own `player` row, reusing
`player.disabled` (already "excluded from new seasons"). Rejoin also enrolls the player in open
seasons they're missing from, like the new-member hook. Web season header gets a Leave/Rejoin
button with AlertDialog; mobile season header gets an icon button with `Alert.alert`.

**Tech Stack:** Hono + tRPC + Drizzle (D1), TanStack Router + shadcn (web), Expo Router (mobile), Vitest.

**Spec:** `docs/specs/2026-12-17-leave-after-season-design.md`

## Global Constraints

- Reuse `player.disabled`; no migration.
- Caller acts only on own player (`player.userId = ctx.authentication.user.id`, `player.leagueId = ctx.organizationId`).
- No N+1: fixed number of queries regardless of season count.
- Leave never touches `season_player` rows.
- Rejoin enrolls only seasons with `leagueId` match, `closed = false`, `archived = false`, `endDate > now OR endDate IS NULL`, and no existing row for the player.
- Leave copy: "You'll stay in {season} and can keep playing until it ends. You won't be added to new seasons. You can rejoin anytime."
- Rejoin copy: "You'll be added to new seasons again." + " You'll also join {season} now." when not enrolled.
- Buttons visible only when season not closed/archived and caller has a player in the league.
- Hugeicons on web. After TS changes: `bun lint && bun fmt` and `bun typecheck`.

## Review Focus

- Rejoin twice / already enrolled everywhere → no unique-index error, no duplicate rows. (Task 1 test)
- Rejoin with a closed or archived open-ended season → not enrolled there. (Task 1 test)
- Leave with an already-created future season → still enrolled there. (Task 1 test)
- Rejoin into unplayed 3-1-0 season → player gets fixtures. (Task 1 test)
- Viewer role with a player → still sees Leave (header not gated on `canCreateMatches`). (Tasks 2, 3)

---

### Task 1: Backend mutations

**Files:**

- Modify: `apps/worker/src/repositories/season-repository.ts` (add `enrollPlayerInOpenSeasons`)
- Modify: `apps/worker/src/trpc/router/player-router.ts` (add `leaveNextSeasons`, `rejoinSeasons`)
- Test: `apps/worker/test/trpc/player-router.spec.ts`

**Interfaces:**

- Produces:
  - `seasonRepository.enrollPlayerInOpenSeasons({ db: DrizzleDB | TransactionClient, playerId: string, leagueId: string }): Promise<string[]>` — returns enrolled season ids; one select (season LEFT JOIN season_player on player, where sp.id IS NULL) + chunked insert (10 rows) + `rebuildFixturesForUnplayedSeasons`.
  - `player.leaveNextSeasons: leagueProcedure.mutation() → { disabled: true }`
  - `player.rejoinSeasons: leagueProcedure.mutation() → { disabled: false, joinedSeasonIds: string[] }` (flag update + enroll in one `withTransaction`)
  - Both throw `TRPCError NOT_FOUND "Player not found"` when caller has no player.
  - Web/mobile read state via existing `player.getMyPlayer` (`disabled`) and `seasonPlayer.isInSeason`.

- [ ] **Step 1: Write failing tests** in `describe("leave / rejoin seasons")`:
  - `leave keeps current season and skips next created season`: create ELO season A (yesterday), `leaveNextSeasons`; `getMyPlayer().disabled === true`; `isInSeason(A) === true`; create season B; `isInSeason(B) === false`.
  - `leave keeps enrollment in an already-created future season`: create season F (start +7d) before leaving; after leave `isInSeason(F) === true`.
  - `rejoin re-enrolls in ongoing season and next seasons`: leave, create B, `rejoinSeasons` → `joinedSeasonIds` contains B.id; `isInSeason(B) === true`; create C → `isInSeason(C) === true`.
  - `rejoin is idempotent`: `rejoinSeasons` twice with no leave → second returns `joinedSeasonIds: []`, no throw.
  - `rejoin skips closed and archived seasons`: leave, create B, mark B `closed = true` via db; rejoin → `joinedSeasonIds` excludes B.
  - `rejoin adds fixtures in unplayed 3-1-0 season`: 3 players, leave as player 0, create 3-1-0 season (rounds 1), fixtures count 1; rejoin → fixtures include player 0's season player id.
  - `throws NOT_FOUND without a player`: delete caller's `player` row via db; both mutations reject with `NOT_FOUND`.
- [ ] **Step 2:** `bun --cwd apps/worker run test test/trpc/player-router.spec.ts` → new tests FAIL (procedure missing).
- [ ] **Step 3:** Implement repo fn + mutations per Interfaces.
- [ ] **Step 4:** Same command → PASS.
- [ ] **Step 5:** `bun lint && bun fmt && bun typecheck`; commit `feat(players): let players leave or rejoin future seasons`.

### Task 2: Web Leave/Rejoin button

**Files:**

- Create: `apps/web/src/routes/_authenticated/_sidebar/leagues/$slug/seasons/-components/season/season-participation-button.tsx`
- Modify: `apps/web/src/routes/_authenticated/_sidebar/leagues/$slug/seasons/$seasonSlug/index.tsx` (render in header `rightContent`, first item)

**Interfaces:**

- Consumes: Task 1 mutations, `player.getMyPlayer`, `seasonPlayer.isInSeason`.
- Produces: `SeasonParticipationButton({ seasonSlug: string, seasonName: string, isSeasonLocked: boolean })`.

- [ ] **Step 1:** Component: returns null when `isSeasonLocked` or no player. Ghost `sm` button, `data-testid="season-participation-button"`; label "Leave" (`Logout03Icon`) or "Rejoin" (`UserAdd01Icon`); `AlertDialog` titled "Leave after this season?" / "Rejoin seasons?" with spec copy; confirm runs mutation, toasts "You won't be added to new seasons" / "You'll be added to new seasons", invalidates `player.getMyPlayer` and `seasonPlayer` queries.
- [ ] **Step 2:** `bun lint && bun fmt && bun typecheck`; verify in browser (agent-browser, `https://scorebrawl.localhost:1355`): Leave → dialog → button becomes Rejoin.
- [ ] **Step 3:** Commit `feat(web): leave or rejoin future seasons from season page`.

### Task 3: Mobile Leave/Rejoin header button

**Files:**

- Create: `apps/mobile/src/components/season/season-participation-button.tsx`
- Modify: `apps/mobile/src/components/season/season-dashboard.tsx` (render inside `HeaderActions` first; show `headerRight` when `canCreateMatches` or participation button applies)
- Modify: spec — move mobile from non-goals to goals.

**Interfaces:**

- Consumes: Task 1 mutations, `player.getMyPlayer`, `seasonPlayer.isInSeason`.
- Produces: `SeasonParticipationButton({ seasonSlug: string, seasonName: string, isLocked: boolean })` → `HeaderIconButton` or null.

- [ ] **Step 1:** Consult `mobile-web-parity` skill. Icon: Leave `{ ios: "rectangle.portrait.and.arrow.right", android: "logout", web: "logout" }`, Rejoin `{ ios: "person.badge.plus", android: "person_add", web: "person_add" }`; `Alert.alert` with same titles/copy, destructive Leave; error `Alert.alert("Error", …)`; invalidate same queries.
- [ ] **Step 2:** `bun lint && bun fmt && bun typecheck`.
- [ ] **Step 3:** Commit `feat(mobile): leave or rejoin future seasons from season screen`.

### Task 4: Verify + draft PR

- [ ] `bun check && bun run test` → all pass.
- [ ] Push branch, open draft PR (dpr skill), reviewer `jonthorarna`.
