# Focus Sense · AI Study Tracker

[한국어](README.ko.md) | [日本語](README.md) | [English](README.en.md)

Webカメラを用いた姿勢認識により学習時間を自動で計測し、Googleログインのアカウントごとに学習記録をAWSクラウドへ保存するWebサービスです。

## Demo

運用コストのため、デプロイ環境（AWS）は現在停止しています。実装内容は以下の構成とソースコードでご確認いただけます。

## 主な機能

- Googleアカウントによるログイン
- Teachable Machineを用いた学習姿勢の認識
- 学習姿勢が一定時間続くと自動で計測を開始
- 席を離れた場合や姿勢が不確かな場合は自動で一時停止
- カメラを使えない場合の手動タイマー
- 学習科目と時間をAmazon DynamoDBへ保存
- ログインユーザーごとの最近の学習記録を表示
- カメラ映像はサーバーへ送信せず、ブラウザ内で処理

## アーキテクチャ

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

デプロイ用ファイルの転送にはAmazon S3を使用しています。

## 認証

ユーザーはGoogleアカウントでログインします。Google OAuth認証はAmazon Cognitoと連携しており、フロントエンドではOAuth 2.0 Authorization Code Flow + PKCEを使用します。

ログイン後に発行されたCognito JWTを、APIリクエストの`Authorization: Bearer <token>`ヘッダーで送信します。API GatewayのJWT Authorizerがトークンを検証してからLambdaを呼び出し、Lambdaは検証済みJWTのCognito `sub`をユーザー識別子として使用します。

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

そのため、学習記録はDynamoDBでユーザーごとに分離されます。

## 学習時間の計測

姿勢認識モデルは次の状態を区別します。

- `studying`
- `standing`
- `off / uncertain`

学習姿勢の予測確率が85%以上で約1秒間継続すると、自動で学習時間の計測を開始します。学習姿勢ではない場合、または姿勢を安定して認識できない場合はタイマーを一時停止します。

カメラを利用しにくい場合には、手動タイマーも使用できます。

## プライバシー

Webカメラの映像をサーバーへ送信・保存することはありません。姿勢認識はブラウザ内で実行され、AWSには以下の学習記録のみを保存します。

- 記録ID
- 科目
- 計測時間
- 計測開始時刻
- 計測方式
- 保存時刻
- Cognitoユーザー識別子

## 使用AWSサービス

- **Amazon EC2**: UbuntuサーバーおよびNginxによる静的Web配信
- **Amazon CloudFront**: HTTPSによるWeb配信、EC2 Originとの接続
- **Amazon S3**: Webプロジェクトのデプロイ用ファイル転送
- **Amazon Cognito**: Google OAuthログイン、ユーザー認証、JWT発行
- **Amazon API Gateway**: HTTP APIおよびCognito JWT Authorizer
- **AWS Lambda**: 学習記録の入力検証、DynamoDBへの保存・取得
- **Amazon DynamoDB**: ユーザー別の学習記録保存と最近の記録の取得
- **AWS IAM**: LambdaのDynamoDBアクセス権限、EC2のS3オブジェクト読み取り権限
- **Amazon CloudWatch**: Lambda実行ログおよびエラーの確認

## プロジェクト構成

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

## フロントエンド

フロントエンドはHTML、CSS、JavaScriptで実装しています。AI姿勢認識にはGoogle Teachable Machine PoseモデルとTensorFlow.jsを使用しています。

## バックエンド

APIは次の2つのエンドポイントを使用し、どちらもCognito JWT認証が必要です。

```text
GET  /sessions
POST /sessions
```

### GET /sessions

現在ログインしているユーザーの最近の学習記録を取得します。

### POST /sessions

現在ログインしているユーザーの学習記録を保存します。クライアントが`owner`を直接指定することはなく、LambdaがAPI Gatewayで検証済みのJWTから`sub`を使用します。

## DynamoDB

各学習記録には、ユーザー識別のための`owner`を保存します。

```text
owner = Cognito JWT sub
```

`BySavedAt` Global Secondary Indexにより、現在のユーザーの最近の記録を時系列で取得します。

## セキュリティ

- Google Client Secretをフロントエンドコードに保存しません。
- CognitoのSPA App ClientではClient Secretを使用しません。
- API GatewayでJWTを検証します。
- LambdaでもJWT claimの`sub`の存在を確認します。
- DynamoDBのユーザーIDをブラウザが直接指定することはできません。
- EC2用PEMキーや環境変数ファイルはGitリポジトリに含めません。
- カメラ映像をサーバーへ送信しません。

## 開発の経緯

当初はシンプルな個人用学習記録の仕組みとして開発を始めました。その後、実際のWebサービスとして、EC2 + NginxによるWeb配信、CloudFront HTTPS、S3を介したデプロイ用ファイル転送、Google OAuth + Amazon Cognitoログイン、API Gateway JWT Authorizer、CognitoユーザーごとのDynamoDBデータ分離を追加しました。

## 現在の状態

現在AWSへ実際にデプロイし、次のフローを確認しています。

```text
Google Login
→ Cognito authentication
→ CloudFront web application
→ API Gateway JWT authorization
→ Lambda
→ DynamoDB study record storage
```

姿勢認識および手動タイマーによる学習時間の計測と、クラウド保存機能を利用できます。

## 今後の改善

- 日別・週別の学習時間統計
- ユーザー間の学習時間ランキング
- 学習目標時間の設定
- 連続学習日数（streak）
- モバイルUIの改善
- ユーザーごとの統計ダッシュボード
- 姿勢認識モデルの精度改善

## 参考資料

- Google Teachable Machine Pose
- TensorFlow.js
- Amazon Web Services
- Stopwatch Tutorial: https://github.com/JamieMcGibbon/TechnicalCafe/tree/master/Misc%20Tutorials/Stopwatch%20Tutorial

## 注記

AI姿勢認識は集中力そのものを判定する機能ではなく、Webカメラで検出された姿勢をもとに学習時間の計測を補助する機能です。
