# Video script (target 2:45, hard limit 3:00)

Rule: **never say or type a number that isn't on screen.** Read every figure off the dashboard, the API or the
console at recording time. If the study is rerun, the numbers change and the script still holds.
Shots marked AWS come from `infra/SHOTS.md`; record them in one demo run so the `runId` matches.

| Time | On screen | Voice-over |
|---|---|---|
| 0:00-0:15 | Live site, story step 1: the street at night, lit windows, chimney smoke | "This is a street in Kashmir on a winter evening. One pole transformer, and every home keeping warm with an electric heater." |
| 0:15-0:30 | Story step 2: the cut, windows go dark, smoke from every chimney | "Then the power is cut. That happens a lot here in winter. The homes get colder, and every heater is left switched on." |
| 0:30-0:50 | Story step 3: power returns, the meter jumps past 150%, TRIPPED | "When the power comes back, every heater starts in the same second. The transformer sees far more than it's rated for, and it trips. The street goes dark again. Nobody did anything wrong; they all just started at once." |
| 0:50-1:15 | Story step 4: Baari turns, the meter holds below 100%, homes light up in turns | "Baari gives homes turns, coldest first. It watches the transformer's load and its internal temperature and only grants as much as the transformer can carry. If the load creeps up, it takes back the newest turn before anything trips." |
| 1:15-1:35 | Phone (AWS shots 1 and 4): the warning, then "Your turn", Hindi voice note | "A real home joins through a Telegram bot. It gets a warning before power returns, then its turn, in Hindi as well. This phone is a real home inside a simulated street." |
| 1:35-1:55 | AWS shots 2, 3, 5: Step Functions graph ticking, MQTT messages scrolling, DynamoDB events | "Under the hood, Step Functions is the live clock: every tick is a Lambda running our simulation engine. Every tick goes out over IoT Core, and every turn is stored in DynamoDB." |
| 1:55-2:20 | Dashboard section 1: the hero number, then the two trade-off tiles and the Honest limits card | "Does it work? We simulated hundreds of winter evenings on Step Functions. With only some homes following Baari, the trip rate drops from *[read hero left]* to *[read hero right]*. And here's the cost, which we show on purpose: the transformer runs warm for longer, and some homes that waited their turn got no heat." |
| 2:20-2:40 | Dashboard section 2: choose "Srinagar, coldest evening of Dec 2024", press Check this street, verdict and load chart appear | "For a lineman, this is the question: if I close this switch now, will it trip? Here's Srinagar's coldest evening of December 2024, real observed weather. Everyone at once trips it. With Baari, it holds." |
| 2:40-2:55 | Dashboard section 4: "10 / 10 model checks pass", scroll the references | "And the model is checked against the transformer standard and published work every time it runs. Everything here is simulated, and labelled that way. Baari: homes take turns, and the street stays on." |

## Before recording
- Run `python infra/smoke.py "$API"`; every line should say ok.
- Open the live site in a fresh tab, so the story starts at step 1.
- Check the verdict on the Srinagar preset first. If it isn't "Everyone at once trips… With Baari it holds", say what the screen says instead.
- Crop the AWS account ID out of console shots. Never show the Telegram token.
