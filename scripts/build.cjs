const fs = require('node:fs');
const path = require('node:path');
const ref = name => ({ Ref: name }), attr = (name, key) => ({ 'Fn::GetAtt': [name, key] });
const sub = value => ({ 'Fn::Sub': value });
const template = {
  AWSTemplateFormatVersion: '2010-09-09', Description: 'Personal study timer API: Lambda + DynamoDB + HTTP API',
  Parameters: {
    AccessToken: { Type: 'String', NoEcho: true, MinLength: 32, MaxLength: 128, AllowedPattern: '[a-zA-Z0-9_-]+' },
    AllowedOrigin: { Type: 'String', Default: 'http://localhost:8080', Description: 'Exact browser origin, without trailing slash' }
  },
  Resources: {
    Table: { Type: 'AWS::DynamoDB::Table', Properties: {
      BillingMode: 'PAY_PER_REQUEST', AttributeDefinitions: [{ AttributeName: 'id', AttributeType: 'S' }, { AttributeName: 'owner', AttributeType: 'S' }, { AttributeName: 'savedAt', AttributeType: 'S' }],
      KeySchema: [{ AttributeName: 'id', KeyType: 'HASH' }],
      GlobalSecondaryIndexes: [{ IndexName: 'BySavedAt', KeySchema: [{ AttributeName: 'owner', KeyType: 'HASH' }, { AttributeName: 'savedAt', KeyType: 'RANGE' }], Projection: { ProjectionType: 'ALL' } }]
    } },
    Role: { Type: 'AWS::IAM::Role', Properties: {
      AssumeRolePolicyDocument: { Version: '2012-10-17', Statement: [{ Effect: 'Allow', Principal: { Service: 'lambda.amazonaws.com' }, Action: 'sts:AssumeRole' }] },
      Policies: [{ PolicyName: 'study-records-only', PolicyDocument: { Version: '2012-10-17', Statement: [
        { Effect: 'Allow', Action: ['dynamodb:PutItem'], Resource: attr('Table', 'Arn') },
        { Effect: 'Allow', Action: ['dynamodb:Query'], Resource: sub('${Table.Arn}/index/BySavedAt') },
        { Effect: 'Allow', Action: ['logs:CreateLogStream', 'logs:PutLogEvents'], Resource: attr('LogGroup', 'Arn') }
      ] } }]
    } },
    LogGroup: { Type: 'AWS::Logs::LogGroup', Properties: { LogGroupName: sub('/aws/lambda/${AWS::StackName}-api'), RetentionInDays: 7 } },
    Function: { Type: 'AWS::Lambda::Function', Properties: {
      FunctionName: sub('${AWS::StackName}-api'), Runtime: 'nodejs22.x', Handler: 'index.handler', Timeout: 10, MemorySize: 128,
      Role: attr('Role', 'Arn'), Environment: { Variables: { TABLE_NAME: ref('Table'), ACCESS_TOKEN: ref('AccessToken') } },
      Code: { ZipFile: fs.readFileSync(path.join(__dirname, '../backend/index.js'), 'utf8') }
    } },
    Api: { Type: 'AWS::ApiGatewayV2::Api', Properties: { Name: sub('${AWS::StackName}-http'), ProtocolType: 'HTTP',
      CorsConfiguration: { AllowOrigins: [ref('AllowedOrigin')], AllowMethods: ['GET', 'POST'], AllowHeaders: ['authorization', 'content-type'], MaxAge: 300 } } },
    Integration: { Type: 'AWS::ApiGatewayV2::Integration', Properties: { ApiId: ref('Api'), IntegrationType: 'AWS_PROXY', IntegrationUri: attr('Function', 'Arn'), PayloadFormatVersion: '2.0' } },
    GetRoute: { Type: 'AWS::ApiGatewayV2::Route', Properties: { ApiId: ref('Api'), RouteKey: 'GET /sessions', Target: sub('integrations/${Integration}') } },
    PostRoute: { Type: 'AWS::ApiGatewayV2::Route', Properties: { ApiId: ref('Api'), RouteKey: 'POST /sessions', Target: sub('integrations/${Integration}') } },
    Stage: { Type: 'AWS::ApiGatewayV2::Stage', Properties: { ApiId: ref('Api'), StageName: '$default', AutoDeploy: true,
      DefaultRouteSettings: { ThrottlingBurstLimit: 5, ThrottlingRateLimit: 2 } } },
    Invoke: { Type: 'AWS::Lambda::Permission', Properties: { FunctionName: ref('Function'), Action: 'lambda:InvokeFunction', Principal: 'apigateway.amazonaws.com', SourceArn: sub('arn:${AWS::Partition}:execute-api:${AWS::Region}:${AWS::AccountId}:${Api}/*/*/sessions') } }
  },
  Outputs: { ApiUrl: { Value: attr('Api', 'ApiEndpoint') }, TableName: { Value: ref('Table') }, FunctionName: { Value: ref('Function') } }
};
fs.writeFileSync(path.join(__dirname, '../cloudformation.json'), JSON.stringify(template, null, 2) + '\n');
console.log('cloudformation.json generated');
