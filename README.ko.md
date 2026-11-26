# Focus Sense · AI Study Tracker

[한국어](README.ko.md) | [日本語](README.md) | [English](README.en.md)

웹캠 기반 자세 인식으로 공부 시간을 자동 측정하고, Google 로그인 계정별로 공부 기록을 AWS 클라우드에 저장하는 웹 서비스입니다.

## Demo

운영 비용 문제로 배포 서버(AWS)는 현재 내려둔 상태입니다. 아래 구조와 소스 코드로 구현 내용을 확인하실 수 있습니다.

## 주요 기능

- Google 계정 로그인
- Teachable Machine 기반 공부 자세 인식
- 공부 자세가 일정 시간 유지되면 자동 측정 시작
- 자리에서 일어나거나 자세가 불확실하면 자동 일시정지
- 카메라 없이 수동 타이머 사용 가능
- 공부 과목과 시간을 Amazon DynamoDB에 저장
- 로그인한 사용자별 최근 공부 기록 조회
- 영상은 서버에 업로드하지 않고 브라우저에서만 처리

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

배포 파일 전달 과정에는 Amazon S3를 사용했습니다.

## Authentication

사용자는 Google 계정으로 로그인합니다. Google OAuth 인증은 Amazon Cognito와 연동되어 있으며, 프론트엔드는 OAuth 2.0 Authorization Code Flow + PKCE를 사용합니다.

로그인 후 발급된 Cognito JWT를 API 요청의 `Authorization: Bearer <token>` 헤더에 전달합니다. API Gateway의 JWT Authorizer가 토큰을 검증한 뒤 Lambda를 호출하며, Lambda는 검증된 JWT의 Cognito `sub` 값을 사용자 식별자로 사용합니다.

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

따라서 사용자의 공부 기록은 DynamoDB에서 사용자별로 구분됩니다.

## Study Tracking

자세 인식 모델은 다음 상태를 구분합니다.

- `studying`
- `standing`
- `off / uncertain`

공부 자세의 예측 확률이 85% 이상으로 약 1초 유지되면 자동으로 공부 시간 측정을 시작합니다. 공부 자세가 아니거나 자세를 안정적으로 인식하지 못하면 타이머를 일시정지합니다.

카메라 사용이 어려운 경우 수동 타이머도 사용할 수 있습니다.

## Privacy

웹캠 영상은 서버로 전송하거나 저장하지 않습니다. 자세 인식은 브라우저에서 실행되며 AWS에는 다음 공부 기록만 저장합니다.

- 기록 ID
- 과목
- 측정 시간
- 측정 시작 시각
- 측정 방식
- 저장 시각
- Cognito 사용자 식별자

## AWS Services

- **Amazon EC2**: Ubuntu 서버와 Nginx 정적 웹 서비스
- **Amazon CloudFront**: HTTPS 웹 서비스 제공 및 EC2 Origin 연결
- **Amazon S3**: 웹 프로젝트 배포 파일 전달
- **Amazon Cognito**: Google OAuth 로그인, 사용자 인증 및 JWT 발급
- **Amazon API Gateway**: HTTP API 및 Cognito JWT Authorizer
- **AWS Lambda**: 공부 기록 입력 검증, DynamoDB 저장 및 조회
- **Amazon DynamoDB**: 사용자별 공부 기록 저장 및 최근 기록 조회
- **AWS IAM**: Lambda의 DynamoDB 접근 권한과 EC2의 S3 객체 읽기 권한
- **Amazon CloudWatch**: Lambda 실행 로그 및 오류 확인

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

프론트엔드는 HTML, CSS, JavaScript로 구현했습니다. AI 자세 인식에는 Google Teachable Machine Pose 모델과 TensorFlow.js를 사용합니다.

## Backend

API는 다음 두 경로를 사용하며, 모두 Cognito JWT 인증이 필요합니다.

```text
GET  /sessions
POST /sessions
```

### GET /sessions

현재 로그인한 사용자의 최근 공부 기록을 조회합니다.

### POST /sessions

현재 로그인한 사용자의 공부 기록을 저장합니다. 클라이언트가 사용자의 `owner` 값을 직접 지정하지 않으며, Lambda가 API Gateway에서 검증된 JWT의 `sub` 값을 사용합니다.

## DynamoDB

각 공부 기록에는 사용자 식별을 위한 `owner`가 저장됩니다.

```text
owner = Cognito JWT sub
```

`BySavedAt` Global Secondary Index를 이용해 현재 사용자의 최근 기록을 시간순으로 조회합니다.

## Security

- Google Client Secret은 프론트엔드 코드에 저장하지 않습니다.
- Cognito SPA App Client에는 Client Secret을 사용하지 않습니다.
- API Gateway에서 JWT를 검증합니다.
- Lambda에서도 JWT claim의 `sub` 존재 여부를 확인합니다.
- DynamoDB의 사용자 ID는 브라우저가 직접 지정하지 않습니다.
- EC2용 PEM 키와 환경변수 파일은 Git 저장소에 포함하지 않습니다.
- 카메라 영상은 서버로 전송하지 않습니다.

## Development Notes

처음에는 단순한 개인용 학습 기록 구조로 시작했습니다. 이후 실제 웹 서비스 형태로 확장하면서 EC2 + Nginx 웹 배포, CloudFront HTTPS, S3를 통한 배포 파일 전달, Google OAuth + Amazon Cognito 로그인, API Gateway JWT Authorizer, Cognito 사용자별 DynamoDB 데이터 분리를 추가했습니다.

## Current Status

현재 AWS에 실제 배포되어 다음 흐름을 확인했습니다.

```text
Google Login
→ Cognito authentication
→ CloudFront web application
→ API Gateway JWT authorization
→ Lambda
→ DynamoDB study record storage
```

자세 인식 및 수동 타이머를 이용한 공부 시간 측정과 클라우드 저장 기능을 사용할 수 있습니다.

## Future Improvements

- 일간 / 주간 공부시간 통계
- 사용자 간 공부시간 랭킹
- 목표 공부시간 설정
- 연속 공부일(streak)
- 모바일 UI 개선
- 사용자별 통계 대시보드
- 자세 인식 모델 정확도 개선

## References

- Google Teachable Machine Pose
- TensorFlow.js
- Amazon Web Services
- 기존 Stopwatch Tutorial 참고: https://github.com/JamieMcGibbon/TechnicalCafe/tree/master/Misc%20Tutorials/Stopwatch%20Tutorial

## Note

AI 자세 인식은 집중력 자체를 판단하는 기능이 아니라 웹캠에서 감지된 자세를 기반으로 공부 시간 측정을 보조하는 기능입니다.
