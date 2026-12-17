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

## Cost guard

Set an AWS Budgets alarm at $20 before the demo. A live run is about 180 Step Functions
transitions and 180 short Lambda calls.
