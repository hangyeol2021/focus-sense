const crypto = require('node:crypto');


/*
 * API Gateway HTTP API + Cognito JWT Authorizer가
 * 검증한 사용자의 sub 값을 가져옵니다.
 */
function getUserId(event) {
    const claims =
        event?.requestContext?.authorizer?.jwt?.claims;

    const sub = claims?.sub;

    if (
        typeof sub !== 'string' ||
        !sub.trim()
    ) {
        return null;
    }

    return sub.trim();
}


/*
 * 테스트 가능하도록 실제 AWS 저장소와
 * HTTP 처리 로직을 분리합니다.
 */
function makeHandler({
    store,
    now = () => new Date()
}) {

    const reply = (statusCode, data) => ({
        statusCode,

        headers: {
            'content-type':
                'application/json; charset=utf-8',

            'cache-control':
                'no-store'
        },

        body:
            JSON.stringify(data)
    });


    return async event => {

        /*
         * JWT Authorizer가 정상 적용되었다면
         * API Gateway가 이미 JWT를 검증합니다.
         *
         * 그래도 Lambda에서도 sub가 있는지
         * 한 번 더 확인해서 fail-closed 처리합니다.
         */
        const owner =
            getUserId(event);


        if (!owner) {

            return reply(
                401,
                {
                    error:
                        '로그인이 필요합니다.'
                }
            );

        }


        try {

            /*
             * 최근 공부 기록 조회
             */
            if (
                event.routeKey ===
                'GET /sessions'
            ) {

                const items =
                    await store.list(owner);


                return reply(
                    200,
                    { items }
                );

            }


            /*
             * 지원하지 않는 경로
             */
            if (
                event.routeKey !==
                'POST /sessions'
            ) {

                return reply(
                    404,
                    {
                        error:
                            '없는 경로입니다.'
                    }
                );

            }


            /*
             * 요청 Body 읽기
             */
            const raw =
                event.isBase64Encoded

                    ? Buffer
                        .from(
                            event.body || '',
                            'base64'
                        )
                        .toString()

                    : event.body || '';


            /*
             * 과도하게 큰 요청 차단
             */
            if (
                Buffer.byteLength(raw) >
                2048
            ) {

                return reply(
                    413,
                    {
                        error:
                            '요청이 너무 큽니다.'
                    }
                );

            }


            let data;


            try {

                data =
                    JSON.parse(raw);

            } catch {

                return reply(
                    400,
                    {
                        error:
                            'JSON 형식이 올바르지 않습니다.'
                    }
                );

            }


            if (
                !data ||
                Array.isArray(data) ||
                typeof data !== 'object'
            ) {

                return reply(
                    400,
                    {
                        error:
                            '기록 형식이 잘못되었습니다.'
                    }
                );

            }


            const {
                id,
                subject,
                durationSeconds,
                startedAt,
                mode
            } = data;


            /*
             * 입력값 검증
             */
            const validId =
                typeof id === 'string' &&
                /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
                    .test(id);


            const validSubject =
                typeof subject === 'string' &&
                !!subject.trim() &&
                subject.trim().length <= 60;


            const validDuration =
                Number.isInteger(
                    durationSeconds
                ) &&
                durationSeconds >= 1 &&
                durationSeconds <= 86400;


            const validStartedAt =
                typeof startedAt ===
                'string' &&
                Number.isFinite(
                    Date.parse(startedAt)
                );


            const validMode =
                ['manual', 'pose']
                    .includes(mode);


            if (
                !validId ||
                !validSubject ||
                !validDuration ||
                !validStartedAt ||
                !validMode
            ) {

                return reply(
                    400,
                    {
                        error:
                            '과목, 시간 또는 기록 형식이 올바르지 않습니다.'
                    }
                );

            }


            /*
             * DB에 저장할 공부 기록
             *
             * owner는 브라우저가 보내지 않습니다.
             * 로그인된 Cognito 사용자의 sub를
             * 서버에서 직접 사용합니다.
             */
            const item = {

                id,

                subject:
                    subject.trim(),

                durationSeconds,

                startedAt:
                    new Date(
                        startedAt
                    ).toISOString(),

                mode,

                savedAt:
                    now().toISOString()

            };


            try {

                await store.put(
                    owner,
                    item
                );

            } catch (error) {

                /*
                 * 같은 UUID 저장을 다시 시도한 경우
                 * 중복 데이터 생성 방지
                 */
                if (
                    error.name ===
                    'ConditionalCheckFailedException'
                ) {

                    return reply(
                        200,
                        {
                            id,
                            duplicate: true
                        }
                    );

                }


                throw error;

            }


            return reply(
                201,
                { item }
            );


        } catch (error) {

            console.error(
                'Storage failure:',
                error.name
            );


            return reply(
                500,
                {
                    error:
                        '저장소 연결에 실패했습니다. 잠시 후 다시 시도해주세요.'
                }
            );

        }

    };

}


/*
 * Lambda 실제 실행 부분
 */
let liveHandler;


exports.handler =
    async event => {

        if (!liveHandler) {

            const {
                DynamoDBClient
            } =
                require(
                    '@aws-sdk/client-dynamodb'
                );


            const {
                DynamoDBDocumentClient,
                PutCommand,
                QueryCommand
            } =
                require(
                    '@aws-sdk/lib-dynamodb'
                );


            const db =
                DynamoDBDocumentClient.from(
                    new DynamoDBClient({})
                );


            const TableName =
                process.env.TABLE_NAME;


            liveHandler =
                makeHandler({

                    store: {

                        /*
                         * Cognito 사용자 sub를
                         * owner로 저장
                         */
                        put: (
                            owner,
                            item
                        ) =>
                            db.send(
                                new PutCommand({

                                    TableName,

                                    Item: {
                                        ...item,
                                        owner
                                    },

                                    ConditionExpression:
                                        'attribute_not_exists(id)'

                                })
                            ),


                        /*
                         * 로그인한 사용자의
                         * 기록만 조회
                         */
                        list:
                            async owner => {

                                const result =
                                    await db.send(
                                        new QueryCommand({

                                            TableName,

                                            IndexName:
                                                'BySavedAt',

                                            KeyConditionExpression:
                                                '#owner = :owner',

                                            ExpressionAttributeNames: {
                                                '#owner':
                                                    'owner'
                                            },

                                            ExpressionAttributeValues: {
                                                ':owner':
                                                    owner
                                            },

                                            ScanIndexForward:
                                                false,

                                            Limit:
                                                50

                                        })
                                    );


                                /*
                                 * owner 값은 클라이언트에
                                 * 다시 보낼 필요 없음
                                 */
                                return (
                                    result.Items || []
                                ).map(
                                    ({
                                        owner,
                                        ...item
                                    }) => item
                                );

                            }

                    }

                });

        }


        return liveHandler(
            event
        );

    };


exports.makeHandler =
    makeHandler;

exports.getUserId =
    getUserId;