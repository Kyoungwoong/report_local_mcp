# ADR-0004 — Weekly evidence when daily approval is missing

Accepted on 2026-12-21. Replaces only the source selection in [ADR-0003](0003-weekly-reviews.md).

## Context

Requiring daily approvals left some weeks empty. Inferring approval from a summary request would bypass review.

## Decision

Use the approved daily revision when available, otherwise show the pending draft as unapproved. For remaining dates through today, collect local attempts and GitHub commit evidence in a single date range. Ignore rejected text. Label incomplete coverage and retain the distinction between push attempts and commit dates.

Preserve the original fingerprint for approved-only evidence. Include draft status changes, Git evidence and incomplete coverage in change detection. Complete remote reads before taking the weekly file lock. Recheck the weekly version under that lock.

## Consequences

Missing dates do not establish inactivity. Remote changes can require a new review. A weekly approval freezes only that report. Daily approval and external publication remain independent decisions.
