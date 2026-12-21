# ADR-0002 — GitHub commit evidence across computers

Accepted on 2026-12-21. Extends [ADR-0001](0001-pre-push.md).

## Context

The journal Mac cannot see hooks executed on another computer. A developer may work on a feature branch without opening a pull request.

## Alternatives

- Synchronizing local event files preserves failed attempts but requires setup on every computer and rules for merging files.
- Fetching Git objects can work across providers but requires local storage and separate author and PR resolution.
- Reading only default branches or PRs misses unmerged work.

## Decision

Query explicitly registered GitHub.com repositories on demand. Resolve current branch tips and page through commits attributed to the authenticated account. Group by repository identity and SHA, retaining branch membership and available PR links. Attach overlapping evidence to the same day's local attempt. Use Git committer time for remote history and Hook time for local attempts.

## Consequences

No additional software is required on the other computer. GitHub history cannot identify the machine, failed attempts or the time of a push. Deleted branches and unlinked authors may be missed. Large repositories can exceed the query budget. Report incomplete coverage, reuse completed tip scans briefly and preserve reviewed evidence in draft revisions.

Revisit pagination and caching if repeated queries cannot complete large repositories. Reconsider local event exchange if users need failed attempts from another machine.
