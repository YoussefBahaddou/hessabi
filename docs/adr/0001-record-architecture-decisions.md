# ADR-0001: Record architecture decisions

- Status: Accepted
- Date: 2026-12-01

## Context

- Hessabi is built by one developer over several months, in short daily sessions, often with AI coding assistants that start every session without memory. Early decisions (stack, versions, security model) constrain every later work package. Without a written record, the reasons get lost, and decisions are argued again or silently reversed.
- The specification requires traceable decisions:
  - MAIN-03 (spec §10): every structural choice is documented in an ADR.
  - The definition of done (spec §14.3) includes "an ADR is written if a structural decision was taken".
  - Spec §14.4 lists `docs/adr/` (one decision per file) among the delivered documents.
- The repository is public, because it is a portfolio project (objective O7, spec §1.3). The specification and the planning documents, including the audit, stay private (decision D2, audit F-02), because they contain personal and family context. Spec §12.4 puts the specification in `docs/`, so this is a deviation: it will not be there.

## Decision

We record architecture decisions as ADRs, following Michael Nygard's format, adapted as follows.

1. **Location and naming.** Each record is `docs/adr/NNNN-kebab-title.md`, with a 4-digit sequential number that is never reused. `docs/adr/README.md` is the index (number, title, status, date). `docs/adr/template.md` is the starting point for new records.
2. **Sections, in this order:** Title, Status, Date, Context, Decision, Consequences (positive and negative), Alternatives considered, References.
3. **Status values:** `Proposed`, `Accepted`, `Rejected`, `Superseded by ADR-XXXX`.
4. **Immutability.** An accepted ADR is never rewritten. A change of mind is a new ADR that supersedes the old one. The only edits allowed on an accepted ADR are setting its status to `Superseded by ADR-XXXX` and fixing typos or broken links.
5. **When an ADR is required:** for every structural decision, such as a tool or library choice, a layer rule, a data or security design, or the deployment model. Changes inside an accepted decision (for example a patch upgrade within a pinned line) do not need one.
6. **Private sources.** ADRs cite the private specification by section ("spec §12.1") and the private audit by finding ID ("audit F-04"), for traceability. Each ADR restates the facts it relies on, so that a public reader can follow it without those documents. ADRs never contain personal data or secrets.
7. **The specification stays out of `docs/`** (deviation from spec §12.4, decision D2). `docs/` holds the public documentation only: architecture, ADRs, security, runbook, environment.
8. **Same change.** An ADR is merged in the same pull request as the change it justifies (or earlier), together with its index entry.

## Consequences

### Positive

- The reasons behind each choice survive context loss: new AI sessions, and the developer months later.
- Public readers (the portfolio audience) can see the reasoning without access to the private documents.
- Superseding instead of editing keeps an honest history of changes of mind.

### Negative

- Writing cost: about 15 to 30 minutes per structural decision.
- Public readers cannot open the cited private sections and findings. Rule 6 (self-contained records) mitigates this.
- Decisions can still be made without an ADR. The definition of done (spec §14.3) and the pull-request checklist mitigate this.

## Alternatives considered

- **No ADRs, only commit messages and pull-request descriptions**: the reasons end up scattered and hard to find, and squash merges compress them.
- **A single `DECISIONS.md` log**: it grows long, invites editing past entries, and is harder to link to.
- **Publishing the specification in `docs/` as spec §12.4 says**: rejected by decision D2 (personal and family context in a public repository).
- **ADR tooling (adr-tools, Log4brains)**: unnecessary for a few dozen records. Plain Markdown is enough, and tooling can be added later without changing the format.
- **The full MADR template**: heavier. The format above keeps its essential parts (alternatives and consequences).

## References

- Specification (private): §1.3 (O7), §10 (MAIN-03), §12.4, §14.3, §14.4.
- Audit (private): F-02 (public repository vs private content), F-54 (backups of the local-only files); decision D2.
- Michael Nygard, "Documenting Architecture Decisions" (2011): https://cognitect.com/blog/2011/11/15/documenting-architecture-decisions
- MADR: https://adr.github.io/madr/
