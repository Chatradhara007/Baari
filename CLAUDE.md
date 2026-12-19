# Baari
Transformer-aware turn-taking for winter power restoration (Kashmir). Winter Hacks 17-20 Dec 2026.

## Non-negotiables
- Never hard-code results or metrics. Every number shown in the UI or README comes from sim/ output or logs.
- Label simulated data as simulated in UI, API payloads (`source` field) and README.
- sim/ is pure Python + NumPy, deterministic given a seed. Lambdas import sim/ via a layer; no forked copies.
- Contracts in docs/contracts.md are frozen; change them only with a team note.

## Ownership
- Person 1: sim/, lambdas/, infra/, statemachines/, data/, docs/contracts.md
- Person 2: web/, docs/ (story pages), README story sections
Stay in your folders; coordinate through docs/contracts.md.
- From 19 Dec 2026 one person (the repo owner, with Claude Code) holds both roles; contracts still change only with a team note.

## Layout
infra/ (SAM, ap-south-1) | sim/ | lambdas/ | statemachines/ | web/ | data/ | docs/

## Commands
- Tests: `pytest -q`
- Speed check: `python -m sim.bench`
- Deploy: `cd infra && sam build && sam deploy --config-env dev`
- Web: `cd web && npm run dev`

## Style
- Python 3.12, type hints, small pure functions; no global state in policies.
- React + TypeScript, Recharts, MapLibre. Policy colours: uncontrolled #E5484D, stagger #F5A524, round robin #8E8E93, baari #30A46C.
- Commit small and often with clear messages.
