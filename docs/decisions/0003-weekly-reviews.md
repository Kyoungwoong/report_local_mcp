# ADR-0003 — Weekly retrospectives from approved days

Accepted on 2026-12-21.

## Context and alternatives

Reading Git again would include unreviewed activity and depend on network availability. Reusing daily drafts as weekly records would conflate publication identities and approvals. Approved daily summaries already carry the user's corrections, although they omit unrecorded work.

## Decision

Use a Monday start date and IANA timezone as the weekly identity. Include the latest approved daily revisions for that week and timezone. Preserve a fingerprint of their dates, IDs and versions. The client proposes seven sections with dated evidence. The server validates references, preserves earlier revisions and freezes only the explicitly approved version.

Bind a separate publication confirmation to the report, Notion destination and preview. Reserve a local receipt before creating a page. Query by deterministic weekly Local ID to reconcile interrupted writes. Block blind retries after ambiguous failures.

## Consequences

Gaps remain visible. A citation proves that a daily entry exists, not that the model interpreted it correctly. Late approvals flag a changed source set. Revisit immutable publication when the amendment workflow is available. A single local journal owns each weekly publication.
