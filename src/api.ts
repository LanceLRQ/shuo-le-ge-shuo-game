import axios from 'axios';

// 开放平台游戏标识（shuoshuo-crystal）
export const GAME_CLIENT_ID = 'shuo-le-ge-shuo';
export const GAME_BOARD_KEY = 'default';

const apiFactory = axios.create({
    timeout: 30000,
    headers: { 'Content-Type': 'application/json' },
    baseURL:
        process.env.NODE_ENV === 'production'
            ? 'https://shuoshuo.sikong.ren/'
            : '/',
    withCredentials: true,
});

// 开放平台成功响应统一为 { code: 0, data }，失败为 { code: 非0, message }
const ApiCall = (config = {}) => {
    const options = {
        method: 'get',
        ...config,
    };
    return new Promise<any>((resolve, reject) => {
        apiFactory(options)
            .then((cliResp) => {
                const resp = cliResp.data;
                if (resp && resp.code === 0) {
                    resolve(resp.data);
                } else {
                    reject({ message: (resp && resp.message) || '请求失败' });
                }
            })
            .catch((e) => {
                const message =
                    e?.response?.data?.message || '网络错误，请重试';
                reject({ message, error: e });
            });
    });
};

const createApiClient =
    (config = {}) =>
    ({ ...args }) =>
        ApiCall({ ...config, ...args });

export default {
    // 检测主站登录态（同域 cookie），未登录返回 { login: false, account: null }
    CheckLogin: createApiClient({
        url: '/api/login',
    }),
    // 开会话：传 { board_key, display_mode, session_id, started_at, client_version? }
    BeginSession: createApiClient({
        url: `/api/game/${GAME_CLIENT_ID}/sessions`,
        method: 'post',
    }),
    // 提交成绩：传 { board_key, session_id, session_token, display_mode, metrics, ended_at, event? }
    SubmitScore: createApiClient({
        url: `/api/game/${GAME_CLIENT_ID}/submissions`,
        method: 'post',
    }),
    // 拉排行榜：返回 { list, around }
    GetLeaderboard: createApiClient({
        url: `/api/game/${GAME_CLIENT_ID}/leaderboard`,
        params: { board: GAME_BOARD_KEY, top: 20 },
    }),
};
