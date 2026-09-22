import { StudyTimer, formatTime } from './timer.js';


/* =========================================================
   기본 설정
========================================================= */

const $ = id => document.getElementById(id);

const timer = new StudyTimer();

let session = null;
let pendingRecord = null;
let busy = false;

let preparingCamera = false;
let cameraOn = false;

let webcam;
let model;


/* =========================================================
   AWS / Cognito 설정
========================================================= */

const API_ENDPOINT =
    'https://qadrhy17n9.execute-api.ap-northeast-2.amazonaws.com';

const COGNITO_DOMAIN =
    'https://ap-northeast-2zowprkiui.auth.ap-northeast-2.amazoncognito.com';

const CLIENT_ID =
    '2lfcs1b5rmc0t9eqjf0iijgdkp';

const REDIRECT_URI =
    'https://dd0vak8p8f011.cloudfront.net';


let accessToken =
    sessionStorage.getItem('cognito.access_token') || '';

let idToken =
    sessionStorage.getItem('cognito.id_token') || '';


const message = text => {
    $('message').textContent = text;
};


/* =========================================================
   OAuth / PKCE
========================================================= */

function randomString(length = 64) {

    const alphabet =
        'ABCDEFGHIJKLMNOPQRSTUVWXYZ' +
        'abcdefghijklmnopqrstuvwxyz' +
        '0123456789-._~';

    const bytes = new Uint8Array(length);

    crypto.getRandomValues(bytes);

    return Array.from(
        bytes,
        value => alphabet[value % alphabet.length]
    ).join('');
}


async function sha256(value) {

    return crypto.subtle.digest(
        'SHA-256',
        new TextEncoder().encode(value)
    );

}


function base64UrlEncode(buffer) {

    const bytes = new Uint8Array(buffer);

    let binary = '';

    for (const byte of bytes) {
        binary += String.fromCharCode(byte);
    }

    return btoa(binary)
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/, '');

}


/* =========================================================
   Google 로그인
========================================================= */

async function login() {

    const verifier = randomString(64);
    const state = randomString(32);

    const challenge =
        base64UrlEncode(
            await sha256(verifier)
        );

    sessionStorage.setItem(
        'oauth.verifier',
        verifier
    );

    sessionStorage.setItem(
        'oauth.state',
        state
    );


    const params = new URLSearchParams({

        client_id: CLIENT_ID,

        response_type: 'code',

        scope: 'openid email profile',

        redirect_uri: REDIRECT_URI,

        code_challenge_method: 'S256',

        code_challenge: challenge,

        state,

        identity_provider: 'Google'

    });


    location.assign(
        `${COGNITO_DOMAIN}/oauth2/authorize?${params.toString()}`
    );

}


/* =========================================================
   Cognito callback 처리
========================================================= */

async function handleLoginCallback() {

    const params =
        new URLSearchParams(location.search);


    const oauthError =
        params.get('error');

    if (oauthError) {

        const description =
            params.get('error_description') ||
            oauthError;

        history.replaceState(
            {},
            '',
            location.pathname
        );

        throw new Error(
            `로그인 실패: ${description}`
        );

    }


    const code =
        params.get('code');

    if (!code) {
        return false;
    }


    const returnedState =
        params.get('state');

    const expectedState =
        sessionStorage.getItem('oauth.state');

    const verifier =
        sessionStorage.getItem('oauth.verifier');


    if (
        !expectedState ||
        returnedState !== expectedState ||
        !verifier
    ) {

        throw new Error(
            '로그인 확인 정보가 일치하지 않습니다.'
        );

    }


    const response =
        await fetch(
            `${COGNITO_DOMAIN}/oauth2/token`,
            {

                method: 'POST',

                headers: {
                    'Content-Type':
                        'application/x-www-form-urlencoded'
                },

                body: new URLSearchParams({

                    grant_type:
                        'authorization_code',

                    client_id:
                        CLIENT_ID,

                    code,

                    redirect_uri:
                        REDIRECT_URI,

                    code_verifier:
                        verifier

                })

            }
        );


    if (!response.ok) {

        let detail = '';

        try {

            const body =
                await response.json();

            detail =
                body.error_description ||
                body.error ||
                '';

        } catch {
            // JSON이 아닌 응답이면 무시
        }

        throw new Error(
            detail
                ? `Cognito 로그인 실패: ${detail}`
                : 'Cognito 토큰 발급에 실패했습니다.'
        );

    }


    const tokens =
        await response.json();


    accessToken =
        tokens.access_token || '';

    idToken =
        tokens.id_token || '';


    if (!accessToken) {

        throw new Error(
            '로그인 토큰을 받지 못했습니다.'
        );

    }


    sessionStorage.setItem(
        'cognito.access_token',
        accessToken
    );

    if (idToken) {

        sessionStorage.setItem(
            'cognito.id_token',
            idToken
        );

    }


    sessionStorage.removeItem(
        'oauth.state'
    );

    sessionStorage.removeItem(
        'oauth.verifier'
    );


    history.replaceState(
        {},
        '',
        location.pathname
    );


    return true;

}


/* =========================================================
   JWT 읽기
========================================================= */

function decodeJwt(token) {

    if (!token) {
        return null;
    }


    try {

        const parts =
            token.split('.');

        if (parts.length !== 3) {
            return null;
        }


        let payload =
            parts[1]
                .replace(/-/g, '+')
                .replace(/_/g, '/');


        while (
            payload.length % 4
        ) {

            payload += '=';

        }


        const binary =
            atob(payload);

        const bytes =
            Uint8Array.from(
                binary,
                character =>
                    character.charCodeAt(0)
            );


        return JSON.parse(
            new TextDecoder()
                .decode(bytes)
        );

    } catch {

        return null;

    }

}


/* =========================================================
   로그인 상태
========================================================= */

function tokenExpired(token) {

    const payload =
        decodeJwt(token);

    if (
        !payload ||
        typeof payload.exp !== 'number'
    ) {

        return true;

    }


    return (
        Date.now() >=
        payload.exp * 1000
    );

}


function clearAuth() {

    accessToken = '';
    idToken = '';

    sessionStorage.removeItem(
        'cognito.access_token'
    );

    sessionStorage.removeItem(
        'cognito.id_token'
    );

}


function renderAuth() {

    if (
        accessToken &&
        tokenExpired(accessToken)
    ) {

        clearAuth();

    }


    const user =
        decodeJwt(idToken);


    if (
        accessToken &&
        user
    ) {

        const displayName =
            user.name ||
            user.email ||
            'Google 사용자';


        $('auth-state').textContent =
            `${displayName} 계정으로 로그인했어요.`;

        $('login').hidden =
            true;

        $('logout').hidden =
            false;

        $('refresh').disabled =
            false;

        return;

    }


    $('auth-state').textContent =
        'Google 계정으로 로그인해주세요.';

    $('login').hidden =
        false;

    $('logout').hidden =
        true;

    $('refresh').disabled =
        true;

}


/* =========================================================
   로그인 / 로그아웃 버튼
========================================================= */

$('login').onclick =
    async () => {

        try {

            await login();

        } catch (error) {

            $('auth-state').textContent =
                error.message;

        }

    };


$('logout').onclick =
    () => {

        clearAuth();


        const params =
            new URLSearchParams({

                client_id:
                    CLIENT_ID,

                logout_uri:
                    REDIRECT_URI

            });


        location.assign(
            `${COGNITO_DOMAIN}/logout?${params.toString()}`
        );

    };


/* =========================================================
   공부 타이머
========================================================= */

function start(mode) {

    if (!session) {

        session = {

            id:
                crypto.randomUUID(),

            startedAt:
                new Date()
                    .toISOString(),

            mode

        };

    }


    if (
        mode === 'pose'
    ) {

        session.mode =
            'pose';

    }


    timer.start();

    render();

}


/* =========================================================
   화면 상태
========================================================= */

function render() {

    $('time').textContent =
        formatTime(
            timer.seconds()
        );


    $('toggle').textContent =
        timer.running &&
            !cameraOn

            ? '수동 측정 멈추기'

            : '수동 측정 시작';


    $('state').textContent =

        preparingCamera

            ? '카메라 준비 중'

            : busy

                ? '저장 중'

                : cameraOn

                    ? (
                        timer.running

                            ? '자동 측정 중'

                            : '자세 확인 중'
                    )

                    : timer.running

                        ? '수동 측정 중'

                        : session

                            ? '일시 정지'

                            : '카메라 대기';


    $('toggle').disabled =
        busy ||
        cameraOn ||
        !!pendingRecord;


    $('save').disabled =
        busy;


    $('reset').disabled =
        busy;


    $('camera').disabled =
        busy ||
        !!pendingRecord;


    $('subject').disabled =
        busy ||
        !!pendingRecord;

}


setInterval(
    render,
    200
);


/* =========================================================
   수동 측정
========================================================= */

$('toggle').onclick =
    () => {

        if (
            timer.running
        ) {

            timer.pause();

            message(
                '수동 측정을 잠시 멈췄어요.'
            );

        } else {

            start(
                'manual'
            );

            message(
                '수동으로 측정하고 있어요. 공부를 마치면 저장해주세요.'
            );

        }


        render();

    };


/* =========================================================
   카메라 종료
========================================================= */

function stopCamera() {

    cameraOn =
        false;


    webcam?.stop();


    timer.pause();


    $('canvas').hidden =
        true;


    $('camera-placeholder').hidden =
        false;


    $('camera').textContent =
        '자동 측정 시작';


    $('pose-state').textContent =
        '공부 자세일 때 측정하고, 일어서면 멈춰요.';


    render();

}


/* =========================================================
   초기화
========================================================= */

$('reset').onclick =
    () => {

        if (
            session &&
            !confirm(
                '아직 저장하지 않은 시간을 초기화할까요?'
            )
        ) {

            return;

        }


        stopCamera();

        timer.clear();

        session =
            null;

        pendingRecord =
            null;


        render();


        message(
            '새로운 공부를 시작할 수 있어요.'
        );

    };


/* =========================================================
   API 요청
========================================================= */

async function request(
    path,
    options = {}
) {

    if (
        !accessToken
    ) {

        throw new Error(
            'Google 로그인이 필요합니다.'
        );

    }


    if (
        tokenExpired(accessToken)
    ) {

        clearAuth();

        renderAuth();

        throw new Error(
            '로그인 세션이 만료되었습니다. 다시 로그인해주세요.'
        );

    }


    const response =
        await fetch(
            API_ENDPOINT + path,
            {

                ...options,

                headers: {

                    'Content-Type':
                        'application/json',

                    Authorization:
                        `Bearer ${accessToken}`,

                    ...(options.headers || {})

                },

                signal:
                    AbortSignal.timeout(
                        15000
                    )

            }
        );


    let body = {};

    try {

        body =
            await response.json();

    } catch {
        // 빈 응답 등
    }


    if (
        response.status === 401
    ) {

        clearAuth();

        renderAuth();

        throw new Error(
            '로그인이 만료되었거나 인증에 실패했습니다. 다시 로그인해주세요.'
        );

    }


    if (
        !response.ok
    ) {

        throw new Error(
            body.error ||
            `요청 실패 (${response.status})`
        );

    }


    return body;

}


/* =========================================================
   공부 기록 조회
========================================================= */

async function refresh() {

    const {
        items
    } =
        await request(
            '/sessions'
        );


    $('records')
        .replaceChildren();


    if (
        !items.length
    ) {

        const li =
            document.createElement(
                'li'
            );

        li.className =
            'empty';

        li.textContent =
            '첫 공부 기록을 남겨보세요.';

        $('records')
            .append(li);

    }


    for (
        const item
        of items
    ) {

        const li =
            document.createElement(
                'li'
            );


        const title =
            document.createElement(
                'strong'
            );


        const meta =
            document.createElement(
                'span'
            );


        title.textContent =
            `${item.subject} · ${formatTime(item.durationSeconds)}`;


        meta.textContent =
            `${new Date(item.startedAt).toLocaleString('ko-KR')} · ${item.mode === 'pose'
                ? '자세 인식'
                : '수동 측정'
            }`;


        li.append(
            title,
            meta
        );


        $('records')
            .append(li);

    }

}


/* =========================================================
   새로고침
========================================================= */

$('refresh').onclick =
    async () => {

        try {

            await refresh();

        } catch (error) {

            message(
                error.message
            );

        }

    };


/* =========================================================
   공부 기록 저장
========================================================= */

$('save').onclick =
    async () => {

        if (
            !accessToken
        ) {

            return message(
                '먼저 Google 계정으로 로그인해주세요.'
            );

        }


        if (
            !session ||
            timer.seconds() < 1
        ) {

            return message(
                '최소 1초 이상 측정한 후 저장해주세요.'
            );

        }


        if (
            !$('subject')
                .value
                .trim()
        ) {

            return message(
                '과목을 입력해주세요.'
            );

        }


        stopCamera();

        timer.pause();

        busy =
            true;


        render();


        message(
            '클라우드에 기록을 저장하고 있어요…'
        );


        try {

            pendingRecord ||=
            {

                ...session,

                subject:
                    $('subject')
                        .value
                        .trim(),

                durationSeconds:
                    timer.seconds()

            };


            await request(
                '/sessions',
                {

                    method:
                        'POST',

                    body:
                        JSON.stringify(
                            pendingRecord
                        )

                }
            );


            timer.clear();

            session =
                null;

            pendingRecord =
                null;


            message(
                '클라우드에 저장했어요.'
            );


            try {

                await refresh();

            } catch {

                message(
                    '저장은 완료됐어요. 목록은 새로고침으로 다시 불러와주세요.'
                );

            }

        } catch (error) {

            message(
                `${error.message} 측정 기록은 유지되어 있어요. 다시 저장할 수 있어요.`
            );

        } finally {

            busy =
                false;

            render();

        }

    };


/* =========================================================
   외부 스크립트 로딩
========================================================= */

async function loadScript(src) {

    return new Promise(
        (
            resolve,
            reject
        ) => {

            const script =
                document.createElement(
                    'script'
                );


            script.src =
                src;


            script.onload =
                resolve;


            script.onerror =
                () => {

                    script.remove();

                    reject(
                        new Error(
                            '자세 인식 라이브러리를 불러오지 못했어요.'
                        )
                    );

                };


            document.head
                .append(script);

        }
    );

}


/* =========================================================
   자세 인식
========================================================= */

$('camera').onclick =
    async () => {

        if (
            cameraOn
        ) {

            return stopCamera();

        }


        busy =
            true;

        preparingCamera =
            true;


        render();


        $('pose-state').textContent =
            '모델을 준비하고 있어요. 카메라 권한을 허용해주세요.';


        try {

            if (
                !window.tf
            ) {

                await loadScript(
                    'https://cdn.jsdelivr.net/npm/@tensorflow/tfjs@1.3.1/dist/tf.min.js'
                );

            }


            if (
                !window.tmPose
            ) {

                await loadScript(
                    'https://cdn.jsdelivr.net/npm/@teachablemachine/pose@0.8/dist/teachablemachine-pose.min.js'
                );

            }


            model ||=
                await tmPose.load(
                    './my_model/model.json',
                    './my_model/metadata.json'
                );


            webcam =
                new tmPose.Webcam(
                    240,
                    240,
                    true
                );


            await webcam.setup();

            await webcam.play();


            cameraOn =
                true;


            timer.pause();


            $('canvas').hidden =
                false;


            $('camera-placeholder').hidden =
                true;


            $('camera').textContent =
                '자동 측정 멈추기';


            message(
                '공부 자세가 인식되면 자동으로 측정해요. 영상은 업로드하지 않아요.'
            );


            let candidate =
                '';

            let stableSince =
                performance.now();


            const loop =
                async () => {

                    if (
                        !cameraOn
                    ) {

                        return;

                    }


                    try {

                        webcam.update();


                        const {
                            pose,
                            posenetOutput
                        } =
                            await model.estimatePose(
                                webcam.canvas
                            );


                        const predictions =
                            await model.predict(
                                posenetOutput
                            );


                        if (
                            !cameraOn
                        ) {

                            return;

                        }


                        const top =
                            predictions.reduce(
                                (
                                    a,
                                    b
                                ) =>
                                    a.probability >
                                        b.probability

                                        ? a

                                        : b
                            );


                        const state =

                            pose &&
                                pose.score >= 0.3 &&
                                top.probability >= 0.85

                                ? top.className

                                : 'uncertain';


                        if (
                            candidate !== state
                        ) {

                            candidate =
                                state;

                            stableSince =
                                performance.now();

                        }


                        if (
                            state !== 'studying'
                        ) {

                            timer.pause();

                        } else if (
                            performance.now() -
                            stableSince >= 1000
                        ) {

                            start(
                                'pose'
                            );

                        }


                        $('pose-state').textContent =

                            state === 'studying'

                                ? '공부 자세 인식 중'

                                : state === 'standing'

                                    ? '자리에서 일어남 · 측정 정지'

                                    : '자세 확인 중 · 측정 정지';


                        const ctx =
                            $('canvas')
                                .getContext(
                                    '2d'
                                );


                        ctx.drawImage(
                            webcam.canvas,
                            0,
                            0
                        );


                        if (
                            pose
                        ) {

                            tmPose.drawKeypoints(
                                pose.keypoints,
                                0.5,
                                ctx
                            );


                            tmPose.drawSkeleton(
                                pose.keypoints,
                                0.5,
                                ctx
                            );

                        }


                        requestAnimationFrame(
                            loop
                        );

                    } catch (error) {

                        stopCamera();


                        message(
                            `자세 인식 오류: ${error.message}`
                        );

                    }

                };


            requestAnimationFrame(
                loop
            );

        } catch (error) {

            webcam?.stop();


            $('pose-state').textContent =
                `카메라를 시작하지 못했어요: ${error.message}`;

        } finally {

            busy =
                false;

            preparingCamera =
                false;

            render();

        }

    };


/* =========================================================
   화면 벗어날 때 카메라 정지
========================================================= */

document.addEventListener(
    'visibilitychange',
    () => {

        if (
            document.hidden &&
            cameraOn
        ) {

            stopCamera();


            message(
                '화면을 벗어나 자세 측정을 멈췄어요. 돌아오면 다시 켜주세요.'
            );

        }

    }
);


/* =========================================================
   저장 안 한 기록 경고
========================================================= */

window.addEventListener(
    'beforeunload',
    event => {

        if (
            session &&
            timer.seconds() > 0
        ) {

            event.preventDefault();

            event.returnValue =
                '';

        }

    }
);


/* =========================================================
   앱 시작
========================================================= */

(async function initialize() {

    try {

        await handleLoginCallback();


        renderAuth();


        if (
            accessToken
        ) {

            try {

                await refresh();

            } catch (error) {

                message(
                    error.message
                );

            }

        }

    } catch (error) {

        console.error(
            error
        );


        clearAuth();

        renderAuth();


        $('auth-state').textContent =
            error.message;

    }


    render();

})();