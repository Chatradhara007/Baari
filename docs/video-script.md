# Demo video: click-by-click script (2:55, hard limit 3:00)

The order is one person, one moment, one loop, then AWS running, then the proof and its limits.

- **Site:** http://baari-dev-webbucket-m3ng1iehqmfr.s3-website.ap-south-1.amazonaws.com (called SITE below)
- **API:** https://jd6jwz5uuj.execute-api.ap-south-1.amazonaws.com (called API below)

## Rules
- Read every number off the screen. Never say a number that isn't showing. If the study is rerun, the numbers change and the script still holds.
- Caption Shabnam as "illustration". The KPDCL quote and the 1,043 figure are real, so show their source line.
- Crop the AWS account ID out of every console shot. Never show the Telegram token or any SSM value.
- Polly: say "voice note" only if one actually arrives on the phone during the run. If none arrives, cut the words in [brackets].

## Part A. Set up (20 minutes before)

1. **Optional, about 10 minutes: rerun the study.**
   1. AWS console → Step Functions → State machines → `baari-mc-dev` → **Start execution**.
   2. Name it `mc-2026-12-20`, leave the input as it is, then click **Start execution**.
   3. Wait for **Succeeded** (about 3 minutes).
   4. Tell Claude, so the README numbers get updated to match.
2. **Check the API.** In a terminal, run `python infra/smoke.py "$API"`. The last line must say `all checks passed`.
3. **Phone.**
   1. Open Telegram → `@WinterBaariBot`.
   2. Send `/join DT-07`, then tap **20 °C**.
   3. Turn on Do Not Disturb for other apps and set the screen brightness high.
4. **Browser.**
   1. Open a new window at 1440x900, zoom 100%, with the bookmarks bar hidden.
   2. Open these tabs, in this order:
      1. `SITE/?view=walk`
      2. `SITE/` (the landing page)
      3. `SITE/#homes`
      4. `SITE/#dashboard`
      5. Step Functions → `baari-restore-dt-dev` (the live clock): leave it on the Executions list.
      6. IoT Core → **MQTT test client** → Subscribe to a topic → `baari/dt/DT-07/#` → **Subscribe**.
      7. DynamoDB → Tables → the `baari-dev` table → **Explore table items**.
      8. Step Functions → `baari-mc-dev` → open the latest succeeded execution → **Map Run** tab.
5. **Screen recorder:** 60 fps, cursor highlight on, and record the system audio off. Record the voice separately or after.

## Part B. Record the browser shots (record each shot as its own clip)

| # | Time | Tab | What to click and when | What you say |
|---|---|---|---|---|
| 1 | 0:00-0:15 | `?view=walk` | Click once on the street to focus it. Hold **W** (or the up arrow) to walk slowly down the lane for about 12 s. Tap **A** or **D** once to turn a little toward the lamps. Do not touch the mouse. Add on top in editing: the KPDCL quote, then "1,043 distribution transformers damaged in November 2024 (Rising Kashmir)", then the caption "Shabnam (illustration)". | "A January night in Pulwama. Shabnam's father sleeps on an oxygen concentrator, and the power has been off for three hours. Kashmir's own power utility says the line snaps again within fifteen or twenty minutes, because every heater switches on at once. In one month, over a thousand transformers were damaged." |
| 2 | 0:15-0:30 | landing `/` | Let the window drift for 2 s. Click **Watch the 1-minute story**. Click **Next** twice, then wait on step 3, "Power returns: what happens today", until the meter passes 150% and shows TRIPPED. | "This is what happens today. Power comes back, every heater starts in the same second, and the transformer trips. The whole street is dark again, and colder than before." |
| 3 | 0:30-1:00 | same | Click **Next** once to reach step 4, "Power returns: with Baari". Let it play without clicking: the meter stays below 100%, windows turn orange in turns, and blue windows wait. Then click **Next** once more to show step 5, "Does it work?", for 3 s. | "Baari gives the homes on one transformer turns, coldest home first. It reads the transformer's load and heat, only grants what it can carry, and takes back the newest turn before anything trips. Same street, same cold, and the lights stay on." |
| 4 | 1:00-1:15 | `#homes` | The page starts playing on its own, with house 1 selected. Wait for "You're #3 in line", then "Your heater is on". Click **7 O₂** in "Your house" and hold for 3 s on the concentrator card. Click **Telegram bot** at the top of the phone for 2 s. | "For a family there's nothing new to learn. A plug behind the heater does the switching, and the phone says where they are in line and why. Shabnam's concentrator is registered, so Baari never switches it off." |
| 5 | 2:10-2:30 | `#dashboard` | It opens on **1 What changes**. Hold on the big trip numbers for 4 s. Then move the mouse slowly across the four cards under "What it saves, and what it costs". | "With only thirty percent of homes following Baari, trips drop from *[read the left number]* to *[read the right number]*. And we show the cost on purpose: the transformer runs warm for longer, and some homes that waited got no heat." |
| 6 | 2:30-2:45 | same | Click **Check a transformer** (top right of the tabs). Click the preset **Srinagar, coldest evening of Dec 2024**. Wait for the verdict and the two load lines to appear. | "For the lineman: if I close this switch now, will it trip? Here's Srinagar's coldest evening of December 2024, with real weather. Everyone at once trips; with Baari it holds. Every street here is simulated, and Baari doesn't create capacity. It decides who goes first." |
| 7 | 2:45-2:55 | landing `/` | Reload the landing page and let the window drift for 5 s, without clicking. In editing, add an end card with SITE and `@WinterBaariBot`. | "Baari. Homes take turns, and the street stays on. Try it yourself at the link below." |

## Part C. Record the live AWS shots (one take, during one run)

1. In the terminal, start the run:
   `curl -X POST "$API/live/start" -H 'content-type: application/json' -d '{"preset": "demo"}'`
   It replies with a `runId`. A 30 s warning goes out first, then a slow evening the phone can keep up with.
2. Start recording the phone (another phone, or the phone's own screen recorder) and the screen together.

| # | Time | Where | What to click and when | What you say |
|---|---|---|---|---|
| 8 | 1:15-1:25 | the phone | Show "Power returns soon", then "Your turn" arriving. Tap the message once [and play the voice note]. | "Without a plug, the same turns arrive on Telegram, in English and Hindi [with a voice note]. This phone is a real home inside a simulated street." |
| 9 | 1:25-1:40 | Step Functions `baari-restore-dt-dev` | Click the newest **Running** execution. The **Graph view** shows Tick looping. Hold for 5 s. | "Under the hood it all runs on AWS in Mumbai. Step Functions is the live clock: every tick is a Lambda running our simulator." |
| 10 | 1:40-1:48 | IoT Core MQTT test client | Messages are already scrolling under `baari/dt/DT-07/#`. Click one message to expand it for 2 s. | "Each tick goes out over IoT Core to the browser and the phone..." |
| 11 | 1:48-1:55 | DynamoDB | Click **Run** (Scan). Show items for the run with `EVT#` keys (grant, revoke). | "...and every turn is stored in DynamoDB." |
| 12 | 1:55-2:10 | Step Functions `baari-mc-dev` Map Run | Show the Distributed Map with 1,000 child runs succeeded. Move the mouse slowly over the counts. | "And the evidence isn't one lucky evening. A Distributed Map runs a thousand simulated winter evenings in parallel, on a model that's checked against the transformer standard every time it runs." |

## Part D. Edit
- Put the clips in time order: 1, 2, 3, 4, 8, 9, 10, 11, 12, 5, 6, 7.
- Before exporting, check the account ID is cropped in shots 9 to 12.
- Keep it under 3:00. If it runs long, shorten shot 3 first, then shot 12.
- Upload it to YouTube as Unlisted or Public, and send the link to Claude for the README.

## If something goes wrong
- **The run doesn't start (429):** three runs are already going. Wait 3 minutes and try again.
- **The phone gets nothing:** send `/status`. If it says "not joined", send `/join DT-07` again, then start a new run.
- **A number differs from an earlier take:** say what the screen says. The script has no fixed numbers.
- **The walk view shows a help bar at the bottom:** crop it out, or keep it. It only shows the keys.
