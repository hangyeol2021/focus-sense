#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
TASK_REGION="${AWS_REGION:-ap-northeast-2}"
TASK_STACK="study-cloud-demo"
echo "Region: $TASK_REGION / Stack: $TASK_STACK"
aws sts get-caller-identity --query '{Account:Account,Arn:Arn}' --output table
echo 'This creates billable AWS resources: HTTP API, Lambda, DynamoDB, and logs.'
echo 'Existing stack with this name will be updated. Read README before continuing.'
read -r -p 'Type DEPLOY to continue: ' TASK_CONFIRM
if [[ "$TASK_CONFIRM" != DEPLOY ]]; then exit 0; fi
read -r -s -p 'Choose a private access password (32-128 letters, digits, _ or -): ' TASK_TOKEN
echo
if [[ ! "$TASK_TOKEN" =~ ^[a-zA-Z0-9_-]{32,128}$ ]]; then echo 'Invalid password length or characters.'; exit 1; fi
read -r -p 'Browser origin [http://localhost:8080]: ' TASK_ORIGIN
TASK_ORIGIN="${TASK_ORIGIN:-http://localhost:8080}"
umask 077
TASK_PARAMS=$(mktemp)
trap 'rm -f -- "$TASK_PARAMS"; unset TASK_TOKEN' EXIT
export TASK_TOKEN TASK_ORIGIN
python3 - "$TASK_PARAMS" <<'PY'
import json, os, sys
with open(sys.argv[1], 'w') as stream:
    json.dump([{'ParameterKey':'AccessToken','ParameterValue':os.environ['TASK_TOKEN']},
               {'ParameterKey':'AllowedOrigin','ParameterValue':os.environ['TASK_ORIGIN']}], stream)
PY
unset TASK_TOKEN
aws cloudformation validate-template --region "$TASK_REGION" --template-body file://cloudformation.json >/dev/null
aws cloudformation deploy --region "$TASK_REGION" --stack-name "$TASK_STACK" --template-file cloudformation.json \
  --capabilities CAPABILITY_IAM --parameter-overrides "file://$TASK_PARAMS" --no-fail-on-empty-changeset
aws cloudformation describe-stacks --region "$TASK_REGION" --stack-name "$TASK_STACK" --query 'Stacks[0].Outputs' --output table
