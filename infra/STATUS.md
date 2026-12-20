# Baari status (19 Dec 2026). Deadline: Sun 20 Dec midnight IST; submit by 9 PM.

## The pitch (one line, use everywhere)
When power returns after a Kashmir winter cut, every heater switches on at once and the transformer trips again.
Baari gives homes turns, coldest first. Users: the lineman restoring the feeder (restore check, console) and the
households on it (Telegram). The 3D street is the explainer for judges, not the product.

## DONE (live and verified)
- sim engine, 4 policies, voltage model (labelled modelled), srinagar-night scenario
- API: /whatif, live evening (Step Functions + IoT), failed-run marking, /config (guest subscribe-only Cognito),
  /evidence, /validation, throttle + concurrent run cap
- Telegram bot @WinterBaariBot (real turns + Hindi voice), demo preset 5x, turn length in real minutes
- 3D street wired to the engine; web hosted on S3
- API: https://jd6jwz5uuj.execute-api.ap-south-1.amazonaws.com

## DONE 18 Dec, Person 1 (merged and deployed 19 Dec; verified with infra/smoke.py)
- Metrics `darkHomeMin`, `heatDeliveredKwh`, `homesNeverHeated` (what a trip costs; see docs/contracts.md)
- `POST /restore-check` and `python -m sim.cli restore`: all at once vs Baari, verdict + summary from the metrics
- Demo preset now warns phones 30 s before power returns (`restore_soon`, Hindi voice); default runs unchanged

## DONE 19 Dec, Person 1 (in review)
- /evidence `headline`: trip rate at 30% adoption, with a `caveat` (time above rating, hot-spot, homes left without heat)
- Corrected docs: at 60% Baari is above rating for a small fraction of the evening, not zero
- GET /runs now shows `timeScale`, `leadSeconds`, `preset`
- infra/smoke.py (post-deploy check) and infra/SHOTS.md (AWS shot list)

## LEFT: Person 1
1. After the 19 Dec PR merges and deploys: rerun the 1,000-seed study (infra/README.md section 5), then
   `python infra/smoke.py "$API"` until every line is ok
2. Place data/srinagar-2024-12.json (Open-Meteo) so srinagar-night works; then `pytest -q`
3. Full rehearsal: phone joins, `{"preset": "demo"}`, warning, turn, video of the phone
4. AWS shots: follow infra/SHOTS.md (one demo run, read numbers off the screen)
5. The lineman report is the template plus Urdu from Amazon Translate (Bedrock access for Anthropic models was never granted)
6. Sun: AWS Builder Center profile, public repo, `main` default branch, YouTube <3 min, list AI tools, submit
7. Rotate the Telegram bot token LAST (after the video)

## LEFT: Person 2 (web/, story)
1. Street: hide debug HUD, B1-B12 labels, extra camera buttons, most of the legend (keep behind `?debug`)
2. Today vs Baari side by side on one clock; transformer gauge with a 100% line; trip = sparks + street dark
3. One caption line from the run's events; end card with three numbers from the run
4. Same scale: run the street on the default 80 homes / 100 kVA (drop the street12 `homes`/`ratedKva`
   overrides; panes already map one per home) and label it "showing 12 buildings, 80 homes"
5. Landing: the pitch line + /evidence `headline.line`, with `headline.caveat` right under it (both generated)
6. Lineman panel: `POST /restore-check` verdict + summary (and the load vs limit chart if time)
7. Evidence: show `trips`, `overloadMin100`, `darkHomeMin`, `homesNeverHeated` together; move the what-if panel here.
   Add the three new metric names to web/src/data/api.ts; regenerate mocks with the commands in docs/contracts.md
8. README story (one person, one evening, a Hindi line) and the video script

## If behind, cut in this order
Smart-plug shot, then the lineman console (keep the restore-check panel), then the warning, then same scale.
Never cut: honest metrics, Today vs Baari, the phone moment, labels.

## Rules
Never hard-code results; label sim data; don't claim Baari beats round robin at 100% adoption; at partial
adoption say that some cooperating homes wait (homesNeverHeated); never paste tokens in chat.
