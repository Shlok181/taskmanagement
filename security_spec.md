# Security Specification & Threat Model

This document outlines the strict security architectural invariants for the Task Manager application, lists 12 specific hostile payloads ("The Dirty Dozen") to verify our access controls, and defines our testing strategy.

## 1. Core Data Invariants & Access Matrix

### Collection: `tasks` (`/tasks/{taskId}`)
*   **Logical Ownership**: A task is owned by a single user identified by `userId`.
*   **Privacy Guard**: Tasks are completely private. Only the task owner (`request.auth.uid == resource.data.userId`) can read/list/write tasks.
*   **Write Constraints**:
    *   `userId` must match `request.auth.uid` on all creates and updates.
    *   `createdAt` is immutable after creation and must equal `request.time`.
    *   `updatedAt` must equal `request.time` on updates, and is immutable during compilation (system enforced).
    *   `id` must equal the `taskId` from the route parameter and is immutable.
    *   `title` must be a non-empty string under 150 characters.
    *   `status` must strictly be one of `['todo', 'in_progress', 'completed']`.
    *   `priority` must strictly be one of `['low', 'medium', 'high']`.
    *   `tags` must be a list of size at most 10, of strings under 30 characters each.
    *   **No Ghost Fields**: No auxiliary fields can be created outside of the schema keys.

### Collection: `users` (`/users/{userId}`)
*   **Ownership**: Profiles are public/readable by authenticated users, but writable ONLY by the respective user (`request.auth.uid == userId`).
*   **Write Constraints**:
    *   `userId` must equal `request.auth.uid` and the document ID `{userId}`.
    *   `displayName` must be a non-empty string under 100 characters.
    *   `createdAt` must be `request.time` and is immutable.

---

## 2. The "Dirty Dozen" Threat Payloads

Here are 12 precise attack payloads designed to violate system constraints, all of which must be blocked with `PERMISSION_DENIED`:

### Threat Category: Identity Spoofing (PII & Auth)
1.  **Attack: Identity Theft on Create (Tasks)**
    *   *Payload*: User `attacker_uid` attempts to create a task with `userId: "victim_uid"`.
    *   *Objective*: Insert tasks into another user's stream.
    *   *Blocked by*: `incoming().userId == request.auth.uid`
2.  **Attack: Identity Spoofing on Update (Tasks)**
    *   *Payload*: User `attacker_uid` attempts to update a task owned by `victim_uid`.
    *   *Objective*: Tamper with other users' tasks.
    *   *Blocked by*: `existing().userId == request.auth.uid`
3.  **Attack: Cross-Profile Hijacking (Users)**
    *   *Payload*: User `attacker_uid` tries to write to `/users/victim_uid`.
    *   *Objective*: Overwrite or create another user's profile.
    *   *Blocked by*: Route parameter match (`request.auth.uid == userId`)

### Threat Category: Integrity & Type Violations ("Value Poisoning" & Ghost Fields)
4.  **Attack: Ghost Fields / Schema Dilution**
    *   *Payload*: `{ id: "task1", userId: "user1", title: "Clean", status: "todo", priority: "low", createdAt: timestamp, updatedAt: timestamp, adminRole: "superadmin" }`
    *   *Objective*: Inject unauthorized status or power fields.
    *   *Blocked by*: `incoming().keys().hasAll(...) && incoming().keys().size() == N`
5.  **Attack: Type Poisoning on Priority**
    *   *Payload*: `{ ..., priority: true }` (boolean instead of string).
    *   *Objective*: Break client parsers and database integrity.
    *   *Blocked by*: `incoming().priority is string` and enum check.
6.  **Attack: Enumeration Bypass / Invalid Priority**
    *   *Payload*: `{ ..., priority: "critical-ultra-high" }`
    *   *Objective*: Evade business rules by defining an arbitrary priority level.
    *   *Blocked by*: `incoming().priority in ['low', 'medium', 'high']`
7.  **Attack: Array Overflow (Denial of Wallet / Storage Exhaustion)**
    *   *Payload*: `{ ..., tags: [ "a", "b", ... x 200 elements ] }`
    *   *Objective*: Exhaust Firestore memory and inflate client load.
    *   *Blocked by*: `incoming().tags.size() <= 10`
8.  **Attack: Array Element Type Sabotage**
    *   *Payload*: `{ ..., tags: [ 12345, { bad: "object" } ] }`
    *   *Objective*: Inject wrong structures within list properties.
    *   *Blocked by*: `incoming().tags.size() == 0 || incoming().tags[0] is string`

### Threat Category: State Shortcutting & Immortality Violations
9.  **Attack: Creation Timestamp Tampering (Client Backdating)**
    *   *Payload*: `{ ..., createdAt: timestamp_from_1999 }`
    *   *Objective*: Establish wrong chronology for metrics or streaks.
    *   *Blocked by*: `incoming().createdAt == request.time`
10. **Attack: Immutable Field Sabotage (Id Swap)**
    *   *Payload*: Updating a task from `id: "task1"` to `id: "task999"`.
    *   *Objective*: Cause orphaned index problems and schema misalignment.
    *   *Blocked by*: `incoming().id == existing().id`
11. **Attack: Hostile Tenant / Route Poisoning**
    *   *Payload*: Attempting to write a task at `/tasks/extremely_long_junk_document_id_with_more_than_150_characters_and_special_symbols_%%%_$$$`
    *   *Objective*: Flood indices or trigger indexing overflows.
    *   *Blocked by*: `isValidId(taskId)` route parameter hardening.

### Threat Category: Query Control (Query-Scraping Blind Spot)
12. **Attack: Collecting All Tasks (Blind Wide Select)**
    *   *Payload*: Querying all documents in `/tasks` collection without `where("userId", "==", "auth_uid")`.
    *   *Objective*: Exploit unsecured `allow list: if isSignedIn()` to bypass user confinement.
    *   *Blocked by*: `allow list: if resource.data.userId == request.auth.uid;`

---

## 3. High-Stakes Test Suite Outline

A complete test validation config (`firestore.rules.test.ts`) would execute these test cases using the Firebase Rules Unit Testing library, simulating each user type (anonymous, signed-in but unverified, verified owner, verified non-owner) across all 12 hostile payloads to guarantee complete alignment with our zero-trust goals.
