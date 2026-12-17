# Leave after this season — design

## Why

New seasons enroll every enabled league player (`season-repository.ts` `create`). A player who
wants out has no way to stop that themselves; only owners/editors can disable them on the
Players page. Players need a self-service "Leave" that makes clear they finish the current
season but won't be added to the next one, and a way to come back.

## Goals

- Player can opt out of future seasons from the season page, without leaving the current season.
- Player can rejoin later.
- Copy makes the effect explicit: current season untouched, next seasons skip you.

## Non-goals

- Leaving the league (membership) or the current season.
- Guest players (no user to act; admins keep using Players page).
- Distinguishing "left by choice" from "disabled by admin".

## Approaches

1. **Reuse `player.disabled` (picked).** Already means "excluded from new seasons, existing
   seasons unaffected". No migration. Trade-off: admins see opted-out players as "Disabled", and
   admin/self can undo each other.
2. Separate `optedOut` flag. Distinguishes self vs admin, needs migration + extra UI. Rejected:
   more work, same effect.

## Design

**Backend**

- New tRPC mutation on `playerRouter`, any league member, acts on caller's own player
  (`getByUserId`); `NOT_FOUND` if caller has no player in the league.
- Leave: set `player.disabled = true`. Touches no existing season, including seasons created in
  advance that haven't started (_my call_: keeps it simple and predictable; copy says "new
  seasons").
- Rejoin: set `player.disabled = false` and enroll the player in ongoing/future seasons
  (`endDate > now` or null) they are not already in, then
  `rebuildFixturesForUnplayedSeasons` for those seasons. Mirrors what happens when a new member
  joins (`better-auth-organization-hooks.ts`). Single insert, no N+1. (_My call_: someone who left
  in S1 and comes back during S2 shouldn't wait for S3.)
- Integration tests in `apps/worker/src/test/trpc/`: leave keeps current enrollment and excludes
  from next created season; rejoin re-enrolls in ongoing season and next season; non-player
  caller gets `NOT_FOUND`.

**Web (season dashboard header)**

- Shown when caller has a (non-guest) player in the league and the season isn't closed/archived.
- `player.disabled = false` → ghost **Leave** button → confirm dialog:
  "You'll stay in {season} and can keep playing until it ends. You won't be added to new seasons.
  You can rejoin anytime."
- `player.disabled = true` → **Rejoin** button → confirm dialog: "You'll be added to new seasons
  again" (+ "and to {season}" when not enrolled in it).
- Toast on success; invalidate `getMyPlayer` and season player queries.
- Admin Players page unchanged.

## Left to the builder

- Mutation name/shape (one `setMyDisabled({ disabled })` vs two mutations).
- Dialog styling per `scorebrawl-ui-patterns`; Hugeicons for icons.
- Whether to add an e2e case.

**Mobile (season screen header)**

- Icon button in `HeaderActions` (logout / person-add), same visibility rule and copy as web, via
  `Alert.alert`; Leave is destructive.
