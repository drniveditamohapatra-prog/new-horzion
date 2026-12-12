# Security Specification & Invariants — Project New Horizon: Aetheria

## 1. Data Invariants
1. **Verified Auth Gate**: Every read/write across all user, admin, anti-cheat, friend, party, and feedback collections requires `request.auth != null && request.auth.token.email_verified == true`.
2. **Trusted Owner Role Verification**: Only `dr.nivedita.mohapatra@gmail.com` with `email_verified == true` (or a verified `/admins/{uid}` record) satisfies `isAdmin()`. Regular players are strictly locked to `role: 'player'` on creation and blocked from promoting themselves to `'owner'`.
3. **PII Isolation**: User email addresses exist ONLY inside `/users/{userId}` (`allow get` restricted strictly to `isOwner(userId)`) and `/admins/{userId}` (`isOwner` or `isAdmin`). Public runner cards (`/runners/{runnerId}`) and `/friendCodes/{code}` never contain emails.
4. **Rule-Enforced Anti-Cheat Bounds**: Non-owner cloud save updates enforce strict upper progression deltas per write (`+500` Shards, `+20` Star Tokens, `+5` Levels, `+3000` XP) and strict global stat caps so client-side memory/storage cheats cannot persist inflated currency.
5. **Immutable Anti-Cheat Incident Trail**: Players can submit their own `/anticheatLogs/{logId}` (`status: 'open'`), cannot alter or delete logs once created, and only `isAdmin()` can mark logs `'reviewed'`/`'dismissed'` or write `/accountFlags/{targetUid}`.
6. **Master Gate & Zero Query Delegation**: Party subcollections validate parent party membership via `isPartyMember(partyId)`, and every `allow list` validates `resource.data` against `request.auth.uid` or `isAdmin()`.

## 2. Adversarial "Dirty Dozen" Payloads (Expected: `PERMISSION_DENIED`)
1. Regular player setting `role: 'owner'` when creating or updating `/users/{uid}` or `/runners/{uid}`.
2. Spoofed token matching the owner email with `email_verified: false` attempting `isAdmin()` operations.
3. Regular player creating or modifying `/admins/{uid}` to escalate privileges.
4. Player injecting `+99999` `aetherShards` or `+100` `starTokens` in a single `/users/{uid}` write.
5. Player trying to read another user's private `/users/{otherUid}` document (PII isolation check).
6. Player deleting or updating their own `/anticheatLogs/{logId}` to `'dismissed'` to erase cheat evidence.
7. Player writing or clearing `/accountFlags/{uid}` to unflag themselves.
8. Non-admin calling `list` on `/runners` or `/anticheatLogs` to scrape other accounts.
9. Injecting a ghost field (`isVerified: true`) in `/users/{uid}`, `/runners/{uid}`, or `/parties/{partyId}`.
10. Joining a party as a 5th member or updating another member's telemetry in `/parties/{partyId}/members/{otherUid}`.
11. Accepting or reopening a `'declined'` `/friendRequests` or `/partyInvites` document.
12. Passing a forged client timestamp instead of `request.time` on `createdAt` or `updatedAt`.
