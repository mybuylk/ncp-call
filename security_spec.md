# NCP CALL Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Strict Ownership & Verified Email**: Every document under `/users/{userId}/...` belongs solely to `userId` (`request.auth.uid == userId`), and every write requires `request.auth.token.email_verified == true`.
2. **No Cross-User PII Exposure**: Phone numbers, contact names, device metadata, and call records are isolated per user path and never readable or listable by any other authenticated or unauthenticated user.
3. **Immutable Ownership & Creation Metadata**: `ownerId`, `createdAt` (or `pairedAt` on devices, `callId`/`deviceId`/`startedAtMs`/`direction` on call records) cannot be reassigned or backdated after creation.
4. **Server Timestamp Integrity**: `createdAt`, `pairedAt`, and `updatedAt` are strictly validated against `request.time`.
5. **Terminal State Locking on Call History**: Once a `CallRecord` reaches a terminal status (`DISCONNECTED`, `FAILED`, `REJECTED`, `MISSED`), no client update can reopen or mutate its status or duration.
6. **Authorized Device Revocation Integrity**: Once a device's `revoked` flag is set to `true`, it cannot be un-revoked via an update (user must pair a fresh session token via QR).
7. **Strict Schema & Size Guards**: Every document enforces `keys().hasAll(...)` and `keys().hasOnly(...)` on create, `affectedKeys().hasOnly(...)` on update, strict string `.size()` bounds, regex validation on IDs and phone numbers, and integer bounds on durations/slot indices.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Cross-User Contact Read**: User B (`uid_b`) attempts `get` on `/users/uid_a/contacts/c1`. -> Expected: `PERMISSION_DENIED`.
2. **Cross-User Call History List**: User B attempts `list` on `/users/uid_a/callHistory`. -> Expected: `PERMISSION_DENIED`.
3. **Unverified Email Write**: User A with `email_verified: false` attempts to create `/users/uid_a/contacts/c1`. -> Expected: `PERMISSION_DENIED`.
4. **Identity Spoofing on Create**: User A attempts to create `/users/uid_a/contacts/c1` with `ownerId: "uid_b"`. -> Expected: `PERMISSION_DENIED`.
5. **Shadow / Ghost Field Injection**: User A creates `/users/uid_a/contacts/c1` with extra field `isAdmin: true`. -> Expected: `PERMISSION_DENIED`.
6. **ID Poisoning (Oversized Doc ID)**: User A attempts to create `/users/uid_a/contacts/${'a'.repeat(200)}`. -> Expected: `PERMISSION_DENIED`.
7. **Value Poisoning (Oversized String)**: User A creates contact with `name` of 500 characters (`> 80`). -> Expected: `PERMISSION_DENIED`.
8. **Regex Bypass on Phone Number**: User A creates contact with `phoneNumber: "<script>alert(1)</script>"`. -> Expected: `PERMISSION_DENIED`.
9. **Client Timestamp Spoofing**: User A creates call record with `createdAt: Timestamp(2020-01-01)`. -> Expected: `PERMISSION_DENIED`.
10. **Terminal Call Record Tampering**: User A updates a `DISCONNECTED` call record back to `ACTIVE` or alters `durationSeconds`. -> Expected: `PERMISSION_DENIED`.
11. **Device Un-Revocation Bypass**: User A updates a device where `revoked == true` back to `revoked: false`. -> Expected: `PERMISSION_DENIED`.
12. **Immutable Field Reassignment**: User A updates contact `ownerId` or `createdAt`. -> Expected: `PERMISSION_DENIED`.
