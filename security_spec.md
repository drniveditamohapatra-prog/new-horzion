# Security Specification & Invariants — Project New Horizon: Aetheria

## 1. Data Invariants
1. **Verified Auth Gate**: Every read/write across all user, friend, party, and feedback collections requires `request.auth != null && request.auth.token.email_verified == true`.
2. **PII Isolation**: User email addresses exist ONLY inside `/users/{userId}` where `read` and `write` are strictly bound to `userId == request.auth.uid`. Public runner cards (`/runners/{runnerId}`) and lookups (`/friendCodes/{code}`) never contain email or other PII.
3. **Immutable Ownership & Timestamps**: `uid`, `fromUid`, `leaderUid`, `senderUid`, `authorUid`, and `createdAt` cannot be forged on creation or altered on update. Server timestamps (`request.time`) are strictly enforced.
4. **Master Gate on Party Subcollections**: `/parties/{partyId}/members/{memberUid}` and `/parties/{partyId}/messages/{messageId}` require the parent party to exist, not be `'disbanded'`, and list `request.auth.uid` inside `memberUids` (bounded to max 4 runners).
5. **Terminal State Locking**: Once a `friendRequest` or `partyInvite` leaves `'pending'` (`'accepted'` or `'declined'`), it cannot revert or be re-transitioned. Once a party is `'disbanded'`, no further updates are accepted.
6. **Zero Query Delegation**: Every `allow list` rule restricts `resource.data` against `request.auth.uid` without calling `get()` or `exists()`. Open `list` is disallowed on `/users`, `/runners`, and `/friendCodes`.

## 2. Adversarial "Dirty Dozen" Payloads (Expected: `PERMISSION_DENIED`)
1. Unauthenticated read or write on `/users/{uid}`.
2. User A attempting to read or overwrite `/users/{userB}` (PII exposure / cross-account tampering).
3. User A creating `/users/{userA}` with a ghost shadow field (`isAdmin: true`) not in allowlisted keys.
4. Unverified email claim (`email_verified: false`) writing to `/runners/{uid}`.
5. Oversized ID poisoning (`>128` chars or invalid chars) on `/friendRequests/{invalidId}`.
6. Spoofing `fromUid: userB` when creating a `/friendRequests` document as User A.
7. Listing `/friendRequests` globally without filtering by `fromUid == auth.uid` or `toUid == auth.uid`.
8. Accepting a `friendRequest` as User A (the sender) instead of `toUid` (the recipient).
9. Re-opening an already `'declined'` `friendRequest` or `partyInvite` back to `'pending'`.
10. Joining a `party` as a 5th member when `memberUids.size() == 4`, or editing `stageId`/`mutator` when not `leaderUid`.
11. Writing telemetry to `/parties/{partyId}/members/{otherUid}` or writing to a `'disbanded'` party.
12. Setting `createdAt` or `updatedAt` to a forged client timestamp instead of `request.time`.
