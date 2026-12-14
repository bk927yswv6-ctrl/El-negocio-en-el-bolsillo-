# Security Summary

**Reviewed Files**: 14
**Issues Resolved**: 7

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Unverified Email Reads | `firestore.rules` | 75 | `isActiveMember()` and `/users` read rules checked `request.auth != null` without enforcing `email_verified == true`. | High | Fixed | Required `isVerifiedUser()` in `isActiveMember()` and `/users/{userId}` + `/users/{userId}/memberships` read rules. |
| Subscription Trial & Expiry Bypass | `firestore.rules` | 1421 | Owners could create `trial` status or mutate `expiresAt`/`trialEndsAt` on active paid plans via direct SDK writes. | High | Fixed | Blocked `trial` and `active` creation on paid plans and locked `expiresAt`/`trialEndsAt` immutability unless downgrading to `free`/`spark_free`. |
| Attendance Self-Approval | `firestore.rules` | 1721 | Employee update branch allowed writing `correctionStatus` and `status` without constraining allowed transitions. | Medium | Fixed | Restricted employee updates to `correctionStatus in ['none', 'pending']`, `status in ['open', 'completed']`, immutable `linkedUserId`, and immutable original timestamps. |
| Notification Target Spoofing | `firestore.rules` | 1909 | Non-manager `staffNotifications` creation allowed setting arbitrary `targetUserId` values alongside `recipientScope == 'admin'`. | Medium | Fixed | Prohibited `targetUserId` on non-manager admin notification creates. |
| Unsafe Image URL Scheme | `src/domain/stage9Staff.ts`, `firestore.rules` | 232 | Employee `photoUrl` accepted `http://` or lacked a strict scheme match in Firestore rules before rendering `<img>`. | Medium | Fixed | Enforced `https://` scheme in `validateEmployeeInput`, `firestore.rules`, `firebase-blueprint.json`, and `StaffProfileModal.tsx`. |
| Prototype Pollution & Restore RBAC | `src/domain/stage5Tools.ts`, `src/firebase/moduleReadinessService.ts` | 323 | JSON backup parsing accepted payloads containing `__proto__`/`constructor`/`prototype` keys and batch restore relied on caller UI gating. | Medium | Fixed | Added recursive dangerous-key and 5 MB checks in `parseBackupForRestore`, plus explicit `canManageSettings(role)` checks in `RestoreBackupModal` and `restoreBackupEntitiesBatch`. |
| Stale Role / Revocation Sync | `src/App.tsx`, `src/firebase/businessService.ts` | 371 | Active session relied on `users/{uid}/memberships` instead of live `/businesses/{id}/members/{uid}` revocation state. | Medium | Fixed | Added live `subscribeBusinessMemberSelf` listener on `/businesses/{id}/members/{uid}` to synchronize role changes and deactivate revoked sessions immediately. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Dependency Audit (`bun audit`) | `bun.lock` | Verified 6 transitive advisories (`@grpc/grpc-js` inside legacy compat subtree unused in browser bundle; `glob`/`minimatch` inside Vite PWA build/ESLint dev tooling only) — no runtime exploit vector in browser client bundle. |
| DOM / HTML Injection | `src/` | Zero occurrences of `dangerouslySetInnerHTML`, `innerHTML`, `eval()`, `window.open()`, or `window.alert()`. |
| Login Brute-Force Cooldown | `src/components/AuthView.tsx` | Progressive 30s–120s cooldown after 5 consecutive failed email/password login attempts and 8+ alphanumeric password requirement on registration. |
| Multi-Tenant Master Gate & Ledgers | `firestore.rules` | All 38 collections enforce `isValidId()`, `hasOnly()` schemas, server timestamps (`request.time`), immutable append-only ledgers, and strict `employee` vs operational isolation. |

## PoC Verification

### Unverified Email Access & Paid Subscription Extension
#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Email Verification Check & Subscription Expiration Self-Extension |
| Impact | High |
| Affected File | `firestore.rules:75,1429` |
| Test Scenario | Direct Firestore SDK `get()` on `/businesses/{id}` with `email_verified: false`, or `update()` extending `expiresAt: '2099-12-31'` on an `active` paid subscription. |

#### How It Was Fixed
`isActiveMember(businessId)` now requires `isVerifiedUser()`, and `/subscriptions/{subId}` locks `expiresAt` and `trialEndsAt` equality unless switching to a free plan.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Unverified token (`email_verified: false`) calls `get(/businesses/biz1)` | Enters `allow get` gate |
| 2 | `isActiveMember(businessId)` calls `isVerifiedUser()` at `firestore.rules:75` | Evaluates `false` (`PERMISSION_DENIED`) |
| 3 | Paid plan owner tries to extend `expiresAt` at `firestore.rules:1437` | Equality check fails (`PERMISSION_DENIED`) |

#### Conclusion
**Fix Verified** - Neither unverified tokens nor direct SDK subscription extension writes can pass Firestore security rules.

### Backup Restore Prototype Pollution & Employee Photo XSS
#### Summary
| Field | Value |
|---|---|
| Issue Type | Prototype Pollution Keys & Unvalidated Image URL Scheme |
| Impact | Medium |
| Affected File | `src/domain/stage5Tools.ts:323`, `src/domain/stage9Staff.ts:232` |
| Test Scenario | Importing backup JSON with `{"__proto__":{"polluted":true}}` or setting `photoUrl: "javascript:alert(1)"`. |

#### How It Was Fixed
`parseBackupForRestore` inspects own property names recursively to reject `__proto__`, `constructor`, and `prototype`; `validateEmployeeInput`, `firestore.rules`, and `StaffProfileModal` enforce `https://`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Poisoned JSON enters `parseBackupForRestore()` | Parsed and inspected recursively at `stage5Tools.ts:323` |
| 2 | `containsDangerousJsonKeys()` detects `__proto__` or `constructor` | Returns `{ ok: false }` cleanly |
| 3 | Non-HTTPS `photoUrl` enters `validateEmployeeInput()` / `firestore.rules` | Rejected at `stage9Staff.ts:232` and `firestore.rules:603` |

#### Conclusion
**Fix Verified** - Poisoned JSON keys and non-HTTPS image URLs are blocked before entering state or Firestore.
