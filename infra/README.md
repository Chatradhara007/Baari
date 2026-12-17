# Deploying the Baari backend

Everything runs in `ap-south-1` from one SAM stack (`baari-dev`).

## 1. One-time setup

```bash
aws configure                      # region ap-south-1
pip install aws-sam-cli            # or the installer from AWS
```

Telegram bot (skip if you only need /whatif and the live view):

```bash
# token from @BotFather; the secret is any random string you make up
aws ssm put-parameter --name /baari/dev/telegram-token  --type SecureString --value '<bot token>'
aws ssm put-parameter --name /baari/dev/telegram-secret --type SecureString --value "$(openssl rand -hex 24)"
```

## 2. Deploy

### Recommended: from GitHub Actions (works from any laptop, no local Python 3.12 needed)

Once, from your laptop (creates an IAM role that only workflows on `main` of this repo can assume; no AWS keys go into GitHub):

```bash
aws cloudformation deploy --template-file infra/github-deploy-role.yaml \
  --stack-name baari-github-oidc --capabilities CAPABILITY_NAMED_IAM --region ap-south-1
```

If it fails because the GitHub OIDC provider already exists, add `--parameter-overrides CreateOidcProvider=false`.

After that, every merge to `main` that touches `infra/`, `sim/`, `lambdas/` or `statemachines/` deploys `baari-dev`.
To deploy by hand: GitHub, Actions tab, "deploy", Run workflow. The last step prints the stack outputs.

### Alternative: from your laptop

Needs Python 3.12 on PATH (the Lambda runtime) and `make` (for the sim layer), so on Windows use WSL.

```bash
cd infra
sam build && sam deploy --config-env dev
```

The outputs print `ApiUrl`, `TelegramWebhookUrl`, the table name and the state machine ARN.

## 3. Point Telegram at the webhook (once per deploy URL)

```bash
TOKEN=$(aws ssm get-parameter --name /baari/dev/telegram-token --with-decryption --query Parameter.Value --output text)
SECRET=$(aws ssm get-parameter --name /baari/dev/telegram-secret --with-decryption --query Parameter.Value --output text)
curl -s "https://api.telegram.org/bot$TOKEN/setWebhook" \
  --data-urlencode "url=<TelegramWebhookUrl>" --data-urlencode "secret_token=$SECRET"
```

## 4. Smoke test

```bash
curl -s -X POST "<ApiUrl>/whatif" -d '{"tempC": -5, "cutHours": 4}' | head -c 300
curl -s -X POST "<ApiUrl>/live/start" -d '{"timeScale": 40}'          # -> {"runId": "r-..."}
curl -s "<ApiUrl>/runs/<runId>"                                         # metrics once the run finishes (~3 min)
```

Watch a live run in the IoT Core console's MQTT test client by subscribing to `baari/#`,
and in the Step Functions console (`baari-restore-dt-dev`).

## 5. Monte Carlo evidence study

1,000 simulated evenings (seeds 1..1000; temperature, cut length, heater mix, adoption
0/30/60/100 % and ignore share drawn by `sim/montecarlo.py`), all four policies on each.
The execution name becomes the `studyId`:

```bash
aws stepfunctions start-execution --state-machine-arn <MonteCarloStateMachineArn> --name mc-2026-12-18
curl -s "<ApiUrl>/evidence"                         # latest study; or ?studyId=mc-2026-12-18
```

Each seed's metrics land in `s3://<EvidenceBucketName>/mc/<studyId>/seed-NNNN.json`; the
mean/p05/p95 table goes to DynamoDB `MC#<studyId>` / `SUMMARY`. Reproduce one seed locally with
`python -c "from sim.montecarlo import run_seed; print(run_seed(17))"`.

## Cost guard

Set an AWS Budgets alarm at $20 before the demo. A live run is about 180 Step Functions
transitions and 180 short Lambda calls. A Monte Carlo study is about 1,000 Lambda calls of
under a second each plus 1,000 Express child executions: a few cents.
