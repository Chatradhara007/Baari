# Demo video script (target 2:50, hard limit 3:00)

One person, one moment, one loop, then AWS running, then the proof and its limits. The lab and the other tabs
stay out of the video: one feature that runs beats five that almost do. The walk view is used only as moving
footage under the opening and closing lines.

**Rules while recording**
- Never say or type a number that isn't on screen. Read every figure off the site, the API or the console. If the study is rerun, the numbers change and the script still holds.
- Shabnam is an illustration: put "illustration" in her caption. The KPDCL quote and the 1,043 figure are real; show the source line.
- Crop the AWS account ID out of every console shot. Never show the Telegram token or SSM values.
- Polly voice notes: show them only if they actually arrive on the phone during the run. If they don't, drop "and Polly reads it in Hindi" from 1:00 and 1:25.

## Setup (15 minutes before)
1. `python infra/smoke.py "$API"`: every line should say ok.
2. Phone: open @WinterBaariBot, send `/join DT-07`, pick 20 °C.
3. Open these tabs in a fresh browser window at 1440x900, zoom 100%. Hide the bookmarks bar and record at 60 fps.
   - Live site, `/?view=walk` (eye level in the lane; hold W or the up arrow to walk slowly, A/D or left/right to turn)
   - Live site, landing (`/`): the framed window drifts slowly down the lane on its own
   - Live site, `#homes`
   - Live site, `#dashboard`
   - Step Functions console → `RestoreDT` state machine
   - IoT Core → MQTT test client, subscribed to `baari/dt/DT-07/#`
   - DynamoDB → the baari table → Explore items
4. Start the demo run (30 s warning, then a slow evening the phone can keep up with), and note the `runId`:
   `curl -X POST "$API/live/start" -H 'content-type: application/json' -d '{"preset": "demo"}'`
5. Record the console and phone shots (1:00-1:55) during that run. Record the browser shots separately, then cut together.

## Shots
| Time | On screen | Voice-over (about 350 words in total) |
|---|---|---|
| 0:00-0:15 | Walk footage: a slow walk down the snowy lane under the lamps. Over it, the KPDCL quote, then "1,043 distribution transformers damaged in November 2024", with the Rising Kashmir source line. Caption: "Shabnam (illustration)" | "A January night in Pulwama. Shabnam's father sleeps on an oxygen concentrator, and the power has been off for three hours. Kashmir's own power utility says the line snaps again within fifteen or twenty minutes, because every heater switches on at once. In one month, over a thousand transformers were damaged." |
| 0:15-0:30 | Landing → **Watch the 1-minute story** → Next to step 3, "Power returns: what happens today". The meter jumps past 150%, then TRIPPED | "This is what happens today. Power comes back, every heater starts in the same second, and the transformer trips. The whole street is dark again, and colder than before." |
| 0:30-1:00 | Next to step 4, "Power returns: with Baari". The meter holds below 100%, windows light in turns, and blue ones wait | "Baari gives the homes on one transformer turns, coldest home first. It reads the transformer's load and heat, only grants what it can carry, and takes back the newest turn before anything trips. Same street, same cold, and the lights stay on." |
| 1:00-1:25 | `#homes`: keep the default house and press play: "You're #3 in line", then "Your heater is on". Tap house 7 (O₂) to show the concentrator card. Then the real phone: Telegram "Power returns soon", then "Your turn" | "For a family there's nothing new to learn. A plug behind the heater does the switching, and the phone says where they are in line and why. Shabnam's concentrator is registered, so Baari never switches it off. Without a plug, the same turns arrive on Telegram, in English and Hindi. This phone is a real home inside a simulated street." |
| 1:25-1:55 | AWS: the `RestoreDT` graph with Tick looping; the MQTT test client scrolling telemetry and grant events; DynamoDB items for the run (`EVT#…`, grant / revoke) | "Under the hood it all runs on AWS in Mumbai. Step Functions is the live clock: every tick is a Lambda running our simulator. Each tick goes out over IoT Core to the browser and the phone, and every turn is stored in DynamoDB." |
| 1:55-2:10 | Step Functions: the Monte Carlo state machine's Distributed Map, 1,000 child runs succeeded | "And the evidence isn't one lucky evening. A Distributed Map runs a thousand simulated winter evenings in parallel, on a model that's checked against the transformer standard every time it runs." |
| 2:10-2:30 | `#dashboard`, question 1: the hero trip numbers, then the cost tiles | "With only thirty percent of homes following Baari, trips drop from *[read left]* to *[read right]*. And we show the cost on purpose: the transformer runs warm for longer, and some homes that waited got no heat." |
| 2:30-2:45 | `#dashboard` → **Check a transformer** → the Srinagar preset, verdict on screen | "For the lineman: if I close this switch now, will it trip? Here's Srinagar's coldest evening of December 2024, with real weather. Everyone at once trips; with Baari it holds. Every street here is simulated, and Baari doesn't create capacity. It decides who goes first." |
| 2:45-2:55 | Landing (let the window drift for a few seconds), then a card with the live link and @WinterBaariBot | "Baari. Homes take turns, and the street stays on. Try it yourself at the link below." |

## Before you record (optional, 10 minutes)
- Rerun the study so Evidence has the fairness numbers: Step Functions → `baari-mc-dev` → Start execution, name it `mc-2026-12-20`, leave the input as it is. Wait for it to succeed (about 3 minutes), then reload `#dashboard`. Record the dashboard shots after this, because the numbers change, and tell Claude so the README numbers get updated to match.

## If something goes wrong
- The run doesn't start (429): three runs are already going. Wait three minutes and try again.
- The phone gets nothing: send `/status`. If it says "not joined", send `/join DT-07` again before starting the run.
- A number on screen differs from a previous take: say what the screen says. The script has no fixed numbers.
