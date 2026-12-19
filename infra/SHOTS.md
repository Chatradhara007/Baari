# AWS shot list for the video

Record during one demo run, so every shot shows the same `runId`. Every number on screen must come from the run,
the API or CloudWatch; read them off the screen, never type them into the video.

## Before recording
```bash
python infra/smoke.py "$API"                      # every line "ok" (rerun the study first if the headline fails)
```
On the phone: `/join DT-07`, pick 20 °C. Then start the run and note the `runId`:
```bash
curl -X POST "$API/live/start" -H 'content-type: application/json' -d '{"preset": "demo"}'
```

## Shots, in story order (about 3-5 s each)
| # | What | Where | What the viewer should notice |
|---|---|---|---|
| 1 | Phone: "Power returns in about 30 real seconds, don't switch on yet" + Hindi voice | phone | the warning before power returns |
| 2 | `RestoreDT` execution graph, the Lead wait highlighted, then Tick looping | Step Functions console > state machine > the run | Step Functions is the live clock |
| 3 | MQTT test client subscribed to `baari/dt/DT-07/#`, telemetry and grant events scrolling | IoT Core > MQTT test client | every tick is a real IoT message |
| 4 | Phone: "Your turn: about 4 real minutes" + [Switched on] | phone | a real home inside a simulated street |
| 5 | Event items for the run (`EVT#...`, `type` grant / revoke) | DynamoDB > baari table > explore items, query GSI `byRun` with the runId | the decisions are stored |
| 6 | Tick latency p95 and what-if latency widgets | CloudWatch > dashboards > baari | real latency numbers, read off the widget |
| 7 | `mc-...` study: Distributed Map with 1,000 child runs succeeded | Step Functions > the Monte Carlo state machine | the evidence is 1,000 evenings |
| 8 | `GET /evidence` headline `line` and `caveat` | browser or the web Evidence page | the number and its cost, said together |
| 9 | `POST /restore-check` summary | terminal: `python -m sim.cli restore` or curl | the lineman's question, answered |

## Don't show
- The Telegram bot token, SSM parameter values, or the AWS account ID in the console header (crop it).
- The Bedrock report as if Claude wrote it: on this account it is the template and says `generatedBy: "template"`.
