# Baari

**Turn-taking for winter power restoration in Kashmir.** *Baari* means "your turn".

**Try it:** [live site](http://baari-dev-webbucket-m3ng1iehqmfr.s3-website.ap-south-1.amazonaws.com) (opens on a five-step street story; the **Dashboard** button opens the evidence and the restore check).
Built for WeMakeDevs AWS Winter Hacks, 17-20 Dec 2026. **Every street, home and result here is simulated** and labelled `source: "sim"`. The only real inputs are observed Srinagar weather (Open-Meteo) and a home that joins through the Telegram bot (`source: "real"`).

## The problem
In a Kashmir winter, power cuts are routine and many homes heat with electric heaters. When the power comes back, every heater on the street switches on in the same second. That is *cold-load pickup*. The pole transformer sees far more than its rating, trips, and the street goes dark again. Then the line is reclosed and it happens again.

Nobody is doing anything wrong. The problem is that everyone starts at once.

## What Baari does
Baari gives the homes on one transformer turns, **coldest home first**, and keeps the load inside what the transformer can carry.
- It reads the transformer's load and its internal hot-spot temperature (IEC 60076-7 model).
- It keeps a safety limit below the rating, and the limit shrinks as the transformer heats up.
- It gives the next turn to the coldest waiting home and rotates long turns so nobody waits forever.
- If the load still climbs, it takes back the newest turn before the transformer trips.
- Homes get their turn on a phone through a Telegram bot, with a Hindi voice note. No medical or personal data is collected.

## Does it work? (simulated)
From the 1,000-seed Monte Carlo study `mc-2026-12-19`, read from `GET /evidence` on 19 Dec 2026. Rerun the study and these numbers change with it.

> Across 240 simulated winter evenings with 30% of homes following Baari, the transformer tripped in 72.1% of evenings when everyone switched on at once and in 1.2% with Baari.

**What it costs**, from the same study:

> With Baari the load was above rating for 107.2 min on average, but the cold air kept the hot-spot near 59.2 °C (trip rule 140 °C); on average 18.3 homes that followed turns got no heat.

**Assumptions that matter**, all stated in [`infra/ARCHITECTURE.md`](infra/ARCHITECTURE.md#honest-limits):
- In the study, a tripped transformer stays off for the rest of the 2-hour window. The 3D street instead recloses after 20 minutes (an assumption) to show it tripping again.
- Round robin is open loop, so at 30% adoption it trips like everyone at once.
- At 30% adoption, Baari avoids the trip mostly by keeping its followers off: it doesn't create capacity.

We show the cost on purpose. Baari runs the transformer warm instead of letting it trip. At partial adoption, the homes that ignore their turns take the headroom, and some homes that wait their turn go without heat. The dashboard puts trips, minutes above rating and homes left without heat side by side, so no policy can look good on one number alone.

**Can you trust the model?** `GET /validation` runs the engine against 10 checks on every request. They cover the IEC 60076-7 transformer values, room energy balance, cold-load pickup against published work, and determinism. The dashboard lists each check with its reference, including one known limit that is shown but not scored.

## See it
| Where | What |
|---|---|
| Street story (the default view) | One street, five steps: a normal evening, the cut, power returns today (trip), power returns with Baari (turns), the result |
| Dashboard (`#dashboard`) | Study headline and costs, a **restore check** for any street ("if I close the switch now, does it trip?"), adoption charts, the model checks |
| Telegram bot | `/join DT-07` puts your phone in a live run as a real home |

## How it runs on AWS (ap-south-1)
- **Step Functions** is the live clock: one tick per second advances the simulation. A second state machine runs the 1,000-seed study as a Distributed Map.
- **Lambda** runs the engine (`sim/`, shared through a layer) for what-if runs, restore checks, ticks, evidence and the bot.
- **IoT Core** carries every tick's telemetry and turn events over MQTT.
- **DynamoDB** stores runs, events and study summaries; **S3** holds the per-seed results and the website.
- **API Gateway**, **Polly** (Hindi voice), **CloudWatch** (latency dashboards and alarms), **SSM** (secrets), and **GitHub Actions with OIDC** to deploy on every push to `main`.

Details, commands and honest limits: [`infra/ARCHITECTURE.md`](infra/ARCHITECTURE.md). Frozen API and MQTT contracts: [`docs/contracts.md`](docs/contracts.md).

## Run it yourself
```bash
pytest -q                     # model, policies, lambdas
python -m sim.bench           # four policies on the default street
python -m sim.cli restore     # the restore check: all at once vs Baari
cd web && npm install && npm run dev
```

## Repo
- `sim/`: home thermal model, IEC 60076-7 transformer, four restoration policies (pure Python + NumPy, deterministic per seed)
- `lambdas/`, `statemachines/`, `infra/`: AWS backend (SAM)
- `web/`: street story (three.js) and dashboard (React, Recharts)
- `data/`: observed Srinagar weather, December 2024
- `docs/`: contracts, video script
