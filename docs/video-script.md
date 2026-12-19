# Video script (target 2:45, hard limit 3:00)

Shabnam is an illustration (say so in the on-screen caption); the quote and the figure are real and cited.

Rule: **never say or type a number that isn't on screen.** Read every figure off the dashboard, the API or the
console at recording time. If the study is rerun, the numbers change and the script still holds.
Shots marked AWS come from `infra/SHOTS.md`; record them in one demo run so the `runId` matches.

Shape (from the judging lessons): a person, a moment and one real number with its source in the first 15 s;
the product by 0:30; one loop end to end; AWS running by 1:30; what it will not do; the link. One loop, not a tour:
the lab, walk mode and the other tabs stay out of the video.

| Time | On screen | Voice-over |
|---|---|---|
| 0:00-0:15 | Black, then the KPDCL quote and "1,043 transformers damaged in November 2024" with the Rising Kashmir source line, over the 3D street at dusk | "A January night in Pulwama. Shabnam's father sleeps on an oxygen concentrator, and the power has been off for three hours. Kashmir's own power utility says the line snaps again within 15 or 20 minutes because every heater switches on at once. One month, over a thousand transformers." |
| 0:15-0:30 | Landing page, then story step 3: power returns, the meter jumps past 150%, TRIPPED | "This is what happens today. Power comes back, every heater starts in the same second, and the transformer trips. The street goes dark again." |
| 0:30-1:00 | Story step 4: Baari turns, the meter holds below 100%, windows light in turns | "Baari gives homes turns, coldest first. It only grants what the transformer can carry, and takes back the newest turn before anything trips." |
| 1:00-1:25 | For homes page at phone size: "You're #3 in line", then "Your heater is on"; then a real phone (AWS shots 1 and 4): Telegram "Your turn" with the Hindi voice note | "For a family, nothing new to learn. The plug switches the heater; the phone says where they are in line and why. Without a plug, the same turns arrive on Telegram, in Hindi too. This phone is a real home inside a simulated street." |
| 1:25-2:05 | AWS shots 2, 3, 5: Step Functions graph ticking, MQTT messages scrolling, DynamoDB events | "Step Functions is the live clock: every tick is a Lambda running our simulation. Every tick goes out over IoT Core, every turn is stored in DynamoDB, and Polly reads the turn in Hindi." |
| 2:05-2:25 | Evidence, question 1: the hero number, then the cost tiles | "Across simulated winter evenings with only some homes following Baari, trips drop from *[read hero left]* to *[read hero right]*. And the cost, shown on purpose: the transformer runs warm for longer, and some homes that waited got no heat." |
| 2:25-2:45 | Evidence, Check a transformer on the Srinagar preset; then How it's built, "What this does not claim" | "For the lineman: if I close this switch now, will it trip? Srinagar's coldest evening of December 2024, real weather. What Baari is not: every street here is simulated, and it does not create capacity. It decides who goes first." |
| 2:45-2:55 | Landing page with the live link and @WinterBaariBot | "Baari. Homes take turns, and the street stays on. Try it at the link below." |

## Before recording
- Run `python infra/smoke.py "$API"`; every line should say ok.
- Open the live site in a fresh tab, so the story starts at step 1.
- Check the verdict on the Srinagar preset first. If it isn't "Everyone at once trips… With Baari it holds", say what the screen says instead.
- Crop the AWS account ID out of console shots. Never show the Telegram token.
