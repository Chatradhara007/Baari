# Baari

**When power returns on a Kashmir winter night, every heater switches on at once and the transformer trips again. Baari gives each home a turn, coldest first, so the street stays lit.** *Baari* means "your turn".

**[Live app](http://baari-dev-webbucket-m3ng1iehqmfr.s3-website.ap-south-1.amazonaws.com) · [Try it, no login](http://baari-dev-webbucket-m3ng1iehqmfr.s3-website.ap-south-1.amazonaws.com/#lab) · [Telegram bot @WinterBaariBot](https://t.me/WinterBaariBot)**

> 7 PM on a January night in Pulwama. Shabnam's father sleeps on an oxygen concentrator *(Shabnam and her street are an illustration)*. The power has been off for three hours. When it comes back, every home on the lane switches its heater on in the same second. Fifteen minutes later the transformer trips, the concentrator stops, and the lane is dark again, colder than before. With Baari, her concentrator is registered and never switched off, and the heaters on her lane take turns so the transformer holds.

That is not a guess. In December 2024 the head of distribution at KPDCL, Kashmir's power utility, said that *"snapping of power within 15 or 20 minutes is primarily due to simultaneously powering on all heating gadgets"* ([Rising Kashmir, 2 Dec 2024](https://risingkashmir.com/avoid-powering-on-all-heating-gadgets-together-ce-distribution-kpdcl-to-consumers)), and that 1,043 distribution transformers were damaged in November 2024 alone ([Rising Kashmir, 3 Dec 2024](https://risingkashmir.com/1043-dts-damaged-in-nov-1035-restored)).

| The street, today vs Baari | One family's phone |
|---|---|
| ![Landing page with the live 3D street](web/shots/home.png) | ![For homes: the phone screen for one house](web/shots/for-homes.png) |

**Every street, home and result here is simulated** and labelled `source: "sim"`. The real inputs are observed Srinagar weather (Open-Meteo, December 2024) and phones that join through the Telegram bot (`source: "real"`).

## Who it is for
| Who | What they get | Where |
|---|---|---|
| A family on the street | Their turn on the phone, in English and Hindi with a voice note: wait, heater on, heater off and why | Telegram bot, and the **For homes** page |
| The lineman restoring the feeder | Before closing the switch: "will this street trip?" for all-at-once vs Baari | **Evidence → Check a transformer** |
| The smart plug and pole unit (the original hardware design) | Turns handed out from the transformer's measured headroom, with a fallback if the pole unit goes silent | **Try it** (the model street lab) |

## AWS services and why
| Service | Its one job here |
|---|---|
| AWS Lambda | Runs the simulator (one shared copy, as a layer) for every what-if, restore check, live tick and bot message |
| AWS Step Functions | The live clock (one tick a second) and the 1,000-evening study as a Distributed Map |
| AWS IoT Core | Streams each tick's street state and turn events to the browser over MQTT |
| Amazon API Gateway | The public HTTP API behind the site and the bot webhook (throttled) |
| Amazon DynamoDB | Runs, events, study results and the homes that joined (KMS encrypted) |
| Amazon S3 | Per-evening study results; the website (CloudFront HTTPS is in the template behind `EnableCdn`, waiting on AWS account verification) |
| Amazon Polly | The Hindi voice note on every turn message |
| Amazon Translate | The lineman's end-of-evening report in Urdu, J&K's official language, numbers checked against the run. *Built and deployed; the submission account's Translate subscription is still pending, so today the API returns `translationSkipped` with AWS's error.* |
| Amazon Cognito | Guest, subscribe-only access to the live MQTT topics |
| AWS Systems Manager, CloudWatch | The bot token as a SecureString; latency dashboards and alarms |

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
**One real night first.** Srinagar's coldest December 2024 evening was 13 Dec: -6.1 °C average from 6 to 10 PM (Open-Meteo observed readings, `data/srinagar-2024-12.json`). Replaying that night on a simulated street of 80 homes and a 100 kVA transformer, after a 3 h cut (`POST /restore-check` with `scenario: "srinagar-night"`, read 20 Dec 2026):

> All at once: load reaches 157.8% and the transformer trips at minute 2; 80 homes go dark again (9440 home-minutes without power). With Baari: peak 92.4%, no trip, 105.8 kWh of heat delivered vs 3.9; longest wait 40 min.

The weather is observed; the street, the homes and the cut length are simulated, and the response says so (`provenance`).

**Then 1,000 simulated evenings.** From the Monte Carlo study `mc-2026-12-19`, read from `GET /evidence` on 19 Dec 2026. Rerun the study and these numbers change with it.

> Across 240 simulated winter evenings with 30% of homes following Baari, the transformer tripped in 72.1% of evenings when everyone switched on at once and in 1.2% with Baari.

**What it costs**, from the same study:

> With Baari the load was above rating for 107.2 min on average, but the cold air kept the hot-spot near 59.2 °C (trip rule 140 °C); on average 18.3 homes that followed turns got no heat.

**Assumptions that matter**, all stated in [`infra/ARCHITECTURE.md`](infra/ARCHITECTURE.md#honest-limits):
- In the study, a tripped transformer stays off for the rest of the 2-hour window. The 3D street instead recloses after 20 minutes (an assumption) to show it tripping again.
- Round robin is open loop, so at 30% adoption it trips like everyone at once.
- At 30% adoption, Baari avoids the trip mostly by keeping its followers off: it doesn't create capacity.
- At 60% adoption, round robin delivers more heat than Baari (161.6 vs 113.9 kWh per evening), but it runs the transformer above its rating for 114.9 minutes of the 120, against Baari's 16.6. Round robin never reads the meter. Baari keeps the load inside the rating it measures and gives up some heat to do it.

We show the cost on purpose. Baari runs the transformer warm instead of letting it trip. At partial adoption, the homes that ignore their turns take the headroom, and some homes that wait their turn go without heat. The dashboard puts trips, minutes above rating and homes left without heat side by side, so no policy can look good on one number alone.

**Can you trust the model?** `GET /validation` runs the engine against 10 checks on every request. They cover the IEC 60076-7 transformer values, room energy balance, cold-load pickup against published work, and determinism. The dashboard lists each check with its reference, including one known limit that is shown but not scored.

## See it
| Where | What |
|---|---|
| Street story (the default view) | One street, five steps: a normal evening, the cut, power returns today (trip), power returns with Baari (turns), the result |
| Model street lab (`#lab`) | The hardware demo in software: cut, restore, today vs Baari, unplug the pole unit, oxygen concentrators, event log |
| Dashboard (`#dashboard`) | Study headline and costs, a **restore check** for any street ("if I close the switch now, does it trip?"), adoption charts, the model checks |
| Telegram bot | `/join DT-07` puts your phone in a live run as a real home |

## From the hardware design to the software (the model street lab)
Baari started as a 12 V model street with ESP32 smart plugs and a pole unit. The entry is software only, so every part
of that design now runs in the simulator, and judges can drive it at **`#lab`** on the live site: cut the power, restore
it, watch today and Baari side by side, and unplug the pole unit mid-evening. Every number on that page comes from one
`POST /whatif` response, labelled `source: "sim"`.

![Model street lab](web/shots/lab.png)

| Hardware design | In the software |
|---|---|
| Six houses with 12 V lamps or heaters | 12 or 80 homes, each with a room heat model and a 1 to 2 kW heater (`sim/home.py`) |
| Power resistor for feeder sag and heat | Shared street cable that drops 6% at the far end at rated load (assumed, modelled), plus the IEC 60076-7 transformer model |
| MOSFET cutoff and PTC fuse (safe trip) | Trip rule: over 150% for 2 min or a 140 °C hot-spot; optional reclose |
| Pole unit: INA219, DS18B20, grants from measured headroom | The Baari scheduler: meter-based budget derated by hot-spot, coldest first, turns rotate, newest grants revoked on overload |
| Heartbeat over ESP-NOW; fallback when it stops | `poleOfflineAtMin` / `poleBackAtMin`: plugs fall back to AIMD on their own voltage against their own normal (after nPlug) |
| "Baari fallback only" policy | `baari_fallback`, on request in `/whatif` |
| Fan standing in for an oxygen concentrator (P0) | `priorityHomes`: a registered 0.3 kW device Baari never delays; metrics `p0StartMin`, `p0DarkMin` |
| LED ring with place in line | Queue position per home per minute (`homeFrames`), drawn as `#1`, `#2` over each waiting house |
| Event log in a database | The engine's events (grant, release, revoke, trip, heartbeat, back-off) in the lab, DynamoDB and MQTT for live runs |
| Jain's fairness index on waits | `jainWait`, shown next to `meanWaitMin`, because everyone waiting in the dark is also "equal" |
| Adoption at 30, 60, 100% | The lab's adoption switch and the 1,000-seed study |

Not modelled: radio loss on the mesh, message signing (HMAC), grant verification against a faulty plug, and the
"I need it now" button.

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
- `sim/`: home thermal model, IEC 60076-7 transformer, four restoration policies plus the plugs' fallback (pure Python + NumPy, deterministic per seed)
- `lambdas/`, `statemachines/`, `infra/`: AWS backend (SAM)
- `web/`: street story (three.js), model street lab and dashboard (React, Recharts)
- `data/`: observed Srinagar weather, December 2024
- `docs/`: contracts, video script
