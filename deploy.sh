#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

TASK_REGION="${AWS_REGION:-ap-northeast-2}"
TASK_STACK="${STACK_NAME:-study-cloud-demo}"

echo "Region: $TASK_REGION / Stack: $TASK_STACK"
aws sts get-caller-identity --query '{Account:Account,Arn:Arn}' --output table

echo 'This deploys/updates billable AWS resources: HTTP API, Lambda, DynamoDB, IAM, and logs.'
echo 'It expects an existing Amazon Cognito User Pool and SPA App Client.'
echo 'Do not run this against the live stack unless you intend to update AWS resources.'

read -r -p 'Type DEPLOY to continue: ' TASK_CONFIRM
if [[ "$TASK_CONFIRM" != "DEPLOY" ]]; then
  exit 0
fi

read -r -p 'Cognito User Pool ID: ' TASK_USER_POOL_ID
if [[ -z "$TASK_USER_POOL_ID" ]]; then
  echo 'User Pool ID is required.'
  exit 1
fi

read -r -p 'Cognito App Client ID: ' TASK_APP_CLIENT_ID
if [[ -z "$TASK_APP_CLIENT_ID" ]]; then
  echo 'App Client ID is required.'
  exit 1
fi

read -r -p 'Browser origin [https://dd0vak8p8f011.cloudfront.net]: ' TASK_ORIGIN
TASK_ORIGIN="${TASK_ORIGIN:-https://dd0vak8p8f011.cloudfront.net}"
TASK_ORIGIN="${TASK_ORIGIN%/}"

aws cloudformation validate-template   --region "$TASK_REGION"   --template-body file://cloudformation.json >/dev/null

aws cloudformation deploy   --region "$TASK_REGION"   --stack-name "$TASK_STACK"   --template-file cloudformation.json   --capabilities CAPABILITY_IAM   --parameter-overrides     AllowedOrigin="$TASK_ORIGIN"     UserPoolId="$TASK_USER_POOL_ID"     AppClientId="$TASK_APP_CLIENT_ID"   --no-fail-on-empty-changeset

aws cloudformation describe-stacks   --region "$TASK_REGION"   --stack-name "$TASK_STACK"   --query 'Stacks[0].Outputs'   --output table
