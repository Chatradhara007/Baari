# Baari

When power comes back after a winter cut in Kashmir, every heater on the street switches on at once and the distribution transformer overloads. Baari makes homes take turns, coldest first, inside what the transformer can carry.

Work in progress for WeMakeDevs AWS Winter Hacks (17-20 Dec 2026). All feeder data in this repo is simulated and labelled as such.

- `sim/`: home thermal + transformer model and four restoration policies
- `lambdas/`, `infra/`, `statemachines/`: AWS backend (SAM, ap-south-1)
- `web/`: dashboard
- `docs/contracts.md`: MQTT topics, DynamoDB layout, HTTP API
