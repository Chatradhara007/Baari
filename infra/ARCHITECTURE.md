# Baari engine and AWS backend

For judges and for the README. Everything here is simulated and labelled `source: "sim"` (or `"real"` for a Telegram home).
No number in this file is typed by hand: run the commands to see them.

## The problem in one line
After a winter cut, every heater switches on at once (cold-load pickup) and the distribution transformer trips. Baari gives homes turns, coldest first, inside what the transformer can safely carry.

## The model (`sim/`, pure Python + NumPy, deterministic per seed)
| Piece | What it is | Source / status |
|---|---|---|
| Home | two-node room model (air + building mass), exact discretisation, thermostat with comfort band | modelling assumption in the style of GridLAB-D ETP; parameter ranges in `sim/feeder.py` |
| Transformer | IEC 60076-7 top-oil and hot-spot difference equations, ageing rate | standard, ONAN distribution-transformer values from Table 5 |
| Trip rule | load above 150% for 2 min, or hot-spot above 140 C | assumption, stated in `sim/transformer.py` |
| Street | 80 homes on a 100 kVA transformer, heater mix 1.0 / 1.5 / 2.0 kW | assumption, default in `Scenario` |
| `srinagar-night` scenario | air temperature = mean of 6-10 PM IST readings on the coldest evening of `data/srinagar-2024-12.json`; 3 h cut | weather: Open-Meteo observed; homes and cut length: simulated (`sim/scenarios.py`) |

## The four policies (`sim/policies.py`)
1. **uncontrolled**: everyone switches on at once (what happens today).
2. **fixed stagger**: each home waits a fixed random delay, never looks at the meter.
3. **round robin**: equal 10-minute slots in a fixed order, never looks at the meter.
4. **baari**: closed loop. Reads the transformer load and hot-spot, keeps a safety limit that shrinks as the hot-spot rises, grants the coldest waiting home first, rotates long turns, revokes the newest turn on overload. Collects no medical data.

## What runs on AWS (`infra/template.yaml`, region ap-south-1)
| Service | Used for |
|---|---|
| Lambda (Python 3.12) + layer with `sim/` | what-if lab (4 policies per call), live-evening ticks, Telegram bot, evidence, report |
| API Gateway (HTTP API) | `POST /whatif`, `POST /restore-check`, `POST /live/start`, `GET /runs/{id}`, `GET /evidence`, Telegram webhook |
| Step Functions | `RestoreDT` is the live clock: Init, then Tick every second (each tick advances the simulation), Finish. A failed run is marked `failed`. A second state machine runs the 1,000-seed study with a Distributed Map |
| IoT Core | every tick publishes telemetry, events and status on MQTT topics (`docs/contracts.md`); an IoT rule stores events in DynamoDB |
| DynamoDB | single table: runs, per-policy metrics, events (7-day TTL), real Telegram homes, study summaries |
| S3 | one JSON per seed of the 1,000-seed study |
| Amazon Polly | Hindi voice (Kajal) for decisions sent to real phones |
| Amazon Translate | turns the lineman report's English lines into Urdu, the official language of J&K, after each live run. Every number in the Urdu is checked against the run's facts; if one doesn't match, the Urdu is left out (`translationSkipped`). **The submission account's Translate subscription was never activated (SubscriptionRequiredException), so today every report has `translationSkipped`.** The English and Hindi lines are a deterministic template. (Claude on Amazon Bedrock was the first plan; Anthropic model access was never granted on the submission account.) |
| CloudWatch | dashboard and alarms (tick latency, Lambda errors, what-if latency) |
| SSM Parameter Store | Telegram token and webhook secret (SecureString) |
| GitHub Actions + OIDC | `deploy.yml` builds and deploys with SAM on every push to `main` that changes backend code |

## Reproduce it
```bash
pytest -q                         # model, policies, lambdas
python -m sim.bench               # four policies on the default street, milliseconds
python -m sim.cli summary         # the default evening as a table
python -m sim.cli whatif          # the same as the /whatif response
python -m sim.cli restore         # the lineman's restore check: all at once vs Baari (same as POST /restore-check)
python -m sim.cli summary --scenario srinagar-night   # Srinagar's coldest observed December 2024 evening
curl -X POST "$API/whatif" -H 'content-type: application/json' -d '{"tempC": -3, "cutHours": 3}'
curl -X POST "$API/live/start" -H 'content-type: application/json' -d '{"timeScale": 120}'
python infra/smoke.py "$API"      # post-deploy check of every route the demo uses
curl "$API/evidence"              # 1,000-seed study; add ?runs=1 for the per-seed list
```
`$API` is the `ApiUrl` stack output. Deploy: push to `main`, or `cd infra && sam build && sam deploy --config-env dev`.

## Recording the phone demo
The default live run (40x) is right for the dashboard but too fast to film a phone: a turn would last
seconds. The `demo` preset runs the same evening at 5x.
1. On the phone, open the bot and send `/join DT-07`, then pick a comfort level (20 °C gets an early turn).
   Optionally send `/cold` to move up the queue.
2. Start the run:
   ```bash
   curl -X POST "$API/live/start" -H 'content-type: application/json' -d '{"preset": "demo"}'
   ```
   The phone first gets "Power returns in about 30 real seconds, don't switch on yet" with a Hindi voice note
   (the preset's 30 s lead). Then the 2-hour evening takes 24 real minutes (one simulated step every 2 s).
3. Keep the dashboard and the phone in one shot. The grant message gives the turn length in real time,
   computed from the run: `turnSimMin / timeScale` (Baari rotates a turn after 20 simulated minutes, which is
   about 4 real minutes at 5x). Press [Switched on]; `/status` shows the place in the queue.
4. Check `GET /runs/{runId}`: `timeScale` there is the speed the run really used. Every number on screen is
   simulated except the phone's own home, which is labelled `source: "real"`.

## What a trip costs
Waits and transformer ageing alone flatter a policy that trips: after a trip nobody waits and the cold oil
ages nothing. So every run also reports `darkHomeMin` (home-minutes without power), `heatDeliveredKwh` and
`homesNeverHeated`. Read them with `python -m sim.cli restore`, or `POST /restore-check`. At partial adoption Baari
can leave some cooperating homes without a turn: homes that ignore turns take the headroom. That is shown, not hidden.

## How to read the evidence
Use the 30% adoption row first: Baari still protects the transformer when only some homes follow it. At full adoption a plain round robin is as safe on trips, so read **trips together with minutes above rating and life lost**: round robin at partial adoption can avoid a trip while running the transformer above its rating for a long time.

## Honest limits
- All homes and weather are simulated unless a phone joins through Telegram (labelled `source: "real"`), except the
  `srinagar-night` air temperature, which is Open-Meteo observed data (labelled `provenance`).
- Model parameters are assumptions with ranges in code, not measurements of a real feeder.
- Capacity, not policy, limits how fast homes warm: on a 100 kVA street most homes stay below comfort for the whole 2-hour window in every policy. Baari changes who is warm and whether the transformer survives.
- Kashmir's damage is concentrated in unmetered rural areas; this is a software model of what a smart-meter or plug-based restart could do, not a deployed system.
- **No reclose in the study.** In the 1,000-seed study and in `/whatif` and `/restore-check` by default, a tripped
  transformer stays off for the rest of the 2-hour window. That makes `darkHomeMin` the upper bound of what a trip
  costs; trip rates are unaffected (an evening counts once, however many times it trips). The 3D street's recording
  sets `recloseAfterMin: 20` (an assumption) to show what a lineman sees: it trips again about 2 minutes after every
  reclose.
- **Round robin is open loop and sized only from the homes that follow it.** At low adoption every follower fits in
  one group, so it holds nobody back and trips like everyone-at-once. That is why stagger, round robin and
  everyone-at-once share one trip rate at 30% adoption.
- **At 30% adoption Baari protects the transformer mostly by keeping its followers off.** The homes that don't follow
  turns already use the headroom, so most followers get no heat in the 2-hour window (`homesNeverHeated`). Baari
  avoids the trip; it does not create capacity.
