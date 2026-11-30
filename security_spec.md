# Security Specification — Despensa a Dois

## 1. Data Invariants
1. **Strict Couple Workspace Isolation**: Every household record (`sectors`, `base_products`, `product_aliases`, `purchases`, `purchase_items`, `members`) lives under `/workspaces/{workspaceId}` and is readable/writable ONLY by UIDs present in `/workspaces/{workspaceId}.member_uids`.
2. **2-Member Cap**: `/workspaces/{workspaceId}.member_uids` is strictly bounded to `size() >= 1 && size() <= 2`. A 3rd user can never join a workspace.
3. **Private User PII Isolation**: `/users/{userId}` (which contains `email`) is readable and writable strictly by `request.auth.uid == userId`; listing `/users` is forbidden.
4. **No Invite Code Enumeration**: `/invite_codes/{code}` forbids `list` and only permits single-document `get` by exact 8-character uppercase alphanumeric code.
5. **Terminal State Locking**: Once a `purchase` reaches `status == 'completed'`, its `status` and financial fields cannot be altered via client writes.
6. **Temporal & Schema Integrity**: `createdAt == request.time` on creation, `updatedAt == request.time` on update, immutable `workspace_id`, `createdAt`, and `owner_uid`, strict key allowlists (`hasAll`/`hasOnly` and `affectedKeys().hasOnly(...)`), and explicit `.size()` checks on every string.

## 2. The "Dirty Dozen" Adversarial Payloads (Must All Return PERMISSION_DENIED)
1. **Cross-Workspace Read**: User C attempts `get` or `list` on `/workspaces/wsA/purchases`.
2. **3rd Member Injection**: User C attempts to update `/workspaces/wsA` to add themselves when `member_uids.size() == 2`.
3. **Shadow Field Injection**: Member A attempts to create a `sector` with extra key `isAdmin: true`.
4. **Owner Spoofing**: User A creates `/workspaces/ws1` with `owner_uid: 'userB'`.
5. **Client Timestamp Forgery**: Member A creates a `base_product` with `createdAt: new Date(2020, 0, 1)` instead of `serverTimestamp()`.
6. **PII Leak**: Member B attempts `get` on `/users/memberA` or `list` on `/users`.
7. **Invite Code Scraping**: Authenticated user attempts `list` on `/invite_codes`.
8. **Invalid Path ID Poisoning**: Member A writes to `/workspaces/ws1/sectors/${'a'.repeat(500)}`.
9. **Terminal Purchase Tampering**: Member A attempts to update `total_paid` or revert `status` on a `completed` purchase.
10. **Negative Price Injection**: Member A creates a `purchase_item` with `unit_price: -50`.
11. **Oversized String DoS**: Member A creates a `product_alias` with `receipt_text` of 2,000 characters.
12. **Immutable Field Mutation**: Member A attempts to change `workspace_id` or `createdAt` during an update on `base_products`.
