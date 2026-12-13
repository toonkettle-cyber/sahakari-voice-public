# Sahakari Voice — design pack (v4, 12 Dec 2026)

This folder is the source of truth for the finale build. Code follows these documents; when code and a document
disagree, fix the code or change the document on purpose (with a line in the decision log), never silently.

| # | Document | Answers |
|---|---|---|
| 01 | [Product spec](01-product-spec.md) | Who it is for, what each product does, what is out of scope |
| 02 | [Architecture and security](02-architecture-security.md) | Components, trust boundaries, data classes, threat model, decisions (ADRs) |
| 03 | [Voice interaction design](03-voice-interaction.md) | How every task runs by voice: states, turns, confirmations, errors |
| 04 | [Screen inventory](04-screen-inventory.md) | Every screen, its states, its voice behaviour; links to the design canvas |

Process: spec → architecture/security → voice flows → screens → implementation prompts (docs/finale) → tests that
reference the spec IDs (e.g. `M-ASK-03`, `T-07`) → release.

Principle on every screen and in the README: **AI understands the question. Numbers come only from the society's records.**

**12 Dec — current visual design is v5 "native Android"** (04-screen-inventory.md § "Visual direction v5", reference files
`screens/v5-*.html`). v2–v4 are kept for history only. Live demo: `../finale/THREE-SCREEN-DEMO.md`.
