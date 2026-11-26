# Focus Sense · AI Study Tracker

[한국어](README.ko.md) | [日本語](README.md) | [English](README.en.md)

A web service that automatically measures study time through webcam-based pose recognition and stores study records in AWS Cloud for each Google account.

## Demo

The deployed service (AWS) is currently shut down to save operating costs. The architecture and source code below show how it was built.

## Key Features

- Google account sign-in
- Study-pose recognition using Teachable Machine
- Automatically starts tracking when a study pose is maintained
- Automatically pauses when the user stands up or the pose is uncertain
- Manual timer available without a camera
- Stores subjects and study time in Amazon DynamoDB
- Displays recent study records for the signed-in user
- Processes webcam video only in the browser; it is never uploaded to the server

## Architecture

```text
User
 │
 │ HTTPS
 ▼
Amazon CloudFront
 │
 ▼
Amazon EC2 + Nginx
 │
 ▼
Browser Web App
 ├─ Teachable Machine Pose Detection
 └─ Google Login
        │
        ▼
   Amazon Cognito
        │
        │ JWT
        ▼
Amazon API Gateway
        │
        ▼
AWS Lambda
        │
        ▼
Amazon DynamoDB
```

Amazon S3 is used to transfer deployment files.

## Authentication

Users sign in with their Google account. Google OAuth is integrated with Amazon Cognito, and the frontend uses the OAuth 2.0 Authorization Code Flow with PKCE.

After sign-in, the Cognito JWT is sent in the API request header as `Authorization: Bearer <token>`. API Gateway's JWT Authorizer validates the token before invoking Lambda. Lambda uses the Cognito `sub` from the validated JWT as the user identifier.

```text
Google Account
      ↓
Amazon Cognito
      ↓ JWT
API Gateway JWT Authorizer
      ↓
Lambda
      ↓
owner = Cognito sub
```

Study records are therefore separated by user in DynamoDB.

## Study Tracking

The pose-recognition model distinguishes these states:

- `studying`
- `standing`
- `off / uncertain`

Tracking starts automatically when the predicted probability of the study pose is at least 85% for approximately one second. The timer pauses when the user is not in a study pose or the pose cannot be recognized reliably.

A manual timer is also available when using a camera is difficult.

## Privacy

Webcam video is neither transmitted to nor stored on a server. Pose recognition runs in the browser, while AWS stores only the following study-record data:

- Record ID
- Subject
- Measured duration
- Start time
- Tracking method
- Saved time
- Cognito user identifier

## AWS Services

- **Amazon EC2**: Ubuntu server and Nginx static web hosting
- **Amazon CloudFront**: HTTPS web delivery and EC2 origin connection
- **Amazon S3**: Transfer of web-project deployment files
- **Amazon Cognito**: Google OAuth sign-in, user authentication, and JWT issuance
- **Amazon API Gateway**: HTTP API and Cognito JWT Authorizer
- **AWS Lambda**: Input validation, DynamoDB storage, and record retrieval
- **Amazon DynamoDB**: Per-user study-record storage and recent-record lookup
- **AWS IAM**: Lambda DynamoDB permissions and EC2 S3 read permissions
- **Amazon CloudWatch**: Lambda execution logs and error monitoring

## Project Structure

```text
study-cloud/
├─ backend/
│  └─ index.js
├─ public/
│  ├─ index.html
│  ├─ app.js
│  ├─ timer.js
│  ├─ style.css
│  └─ my_model/
├─ scripts/
├─ tests/
├─ cloudformation.json
├─ deploy.sh
├─ package.json
└─ README.md
```

## Frontend

The frontend is implemented with HTML, CSS, and JavaScript. It uses a Google Teachable Machine Pose model and TensorFlow.js for AI pose recognition.

## Backend

The API provides the following endpoints, both of which require Cognito JWT authentication.

```text
GET  /sessions
POST /sessions
```

### GET /sessions

Retrieves recent study records for the currently signed-in user.

### POST /sessions

Saves a study record for the currently signed-in user. The client cannot set an `owner` value directly; Lambda uses the `sub` from the JWT validated by API Gateway.

## DynamoDB

Each study record stores an `owner` for user identification.

```text
owner = Cognito JWT sub
```

The `BySavedAt` Global Secondary Index retrieves the current user's recent records in chronological order.

## Security

- Google Client Secret is not stored in frontend code.
- The Cognito SPA App Client does not use a Client Secret.
- API Gateway validates JWTs.
- Lambda also confirms that the JWT claim includes `sub`.
- The browser cannot directly specify the DynamoDB user ID.
- EC2 PEM keys and environment-variable files are excluded from the Git repository.
- Webcam video is never sent to the server.

## Development Notes

The project began as a simple personal study-recording tool. It was then expanded into a web service with EC2 + Nginx hosting, CloudFront HTTPS, S3 deployment-file transfer, Google OAuth + Amazon Cognito sign-in, an API Gateway JWT Authorizer, and per-user DynamoDB data separation using Cognito identities.

## Current Status

The application is deployed on AWS, and the following flow has been verified:

```text
Google Login
→ Cognito authentication
→ CloudFront web application
→ API Gateway JWT authorization
→ Lambda
→ DynamoDB study record storage
```

Study-time measurement through pose recognition or the manual timer, as well as cloud storage, are available.

## Future Improvements

- Daily and weekly study-time statistics
- Study-time ranking between users
- Study-time goals
- Consecutive-study-day streaks
- Improved mobile UI
- Per-user statistics dashboard
- Improved pose-recognition accuracy

## References

- Google Teachable Machine Pose
- TensorFlow.js
- Amazon Web Services
- Stopwatch Tutorial: https://github.com/JamieMcGibbon/TechnicalCafe/tree/master/Misc%20Tutorials/Stopwatch%20Tutorial

## Note

AI pose recognition does not judge concentration itself. It assists study-time tracking based on poses detected through a webcam.
