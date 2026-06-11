import React, {
    FC,
    MouseEventHandler,
    ReactNode,
    SetStateAction,
    useEffect,
    useRef,
    useState,
} from 'react';
import { get } from 'lodash';

import './App.scss';
import {
    parsePathCustomThemeId,
    parsePathThemeName,
    randomString,
    waitTimeout,
} from './utils';
import { shuoshuoTheme } from './themes/shuoshuo';
import { Icon, Theme } from './themes/interface';
import dayjs, { Dayjs } from 'dayjs';
import API, { GAME_BOARD_KEY } from './api';
import duration from 'dayjs/plugin/duration';
import { PersonalInfo } from './components/PersonalInfo';
dayjs.extend(duration);

// 最大关卡
const maxLevel = 20;

interface MySymbol {
    id: string;
    status: number; // 0->1->2
    isCover: boolean;
    x: number;
    y: number;
    icon: Icon;
}

type Scene = MySymbol[];

// 8*8网格  4*4->8*8
const makeScene: (level: number, icons: Icon[]) => Scene = (level, icons) => {
    const curLevel = Math.min(maxLevel, level);
    const iconPool = icons.slice(0, 2 * curLevel);
    const offsetPool = [0, 25, -25, 50, -50].slice(0, 1 + curLevel);

    const scene: Scene = [];

    const range = [
        [2, 6],
        [1, 6],
        [1, 7],
        [0, 7],
        [0, 8],
    ][Math.min(4, curLevel - 1)];

    const randomSet = (icon: Icon) => {
        const offset =
            offsetPool[Math.floor(offsetPool.length * Math.random())];
        const row =
            range[0] + Math.floor((range[1] - range[0]) * Math.random());
        const column =
            range[0] + Math.floor((range[1] - range[0]) * Math.random());
        scene.push({
            isCover: false,
            status: 0,
            icon,
            id: randomString(6),
            x: column * 100 + offset,
            y: row * 100 + offset,
        });
    };

    // 大于5级别增加icon池
    let compareLevel = curLevel;
    while (compareLevel > 0) {
        iconPool.push(
            ...iconPool.slice(0, Math.min(10, 2 * (compareLevel - 5)))
        );
        compareLevel -= 5;
    }

    for (const icon of iconPool) {
        for (let i = 0; i < 6; i++) {
            randomSet(icon);
        }
    }

    return scene;
};

// o(n) 时间复杂度的洗牌算法
const fastShuffle: <T = any>(arr: T[]) => T[] = (arr) => {
    const res = arr.slice();
    for (let i = 0; i < res.length; i++) {
        const idx = (Math.random() * res.length) >> 0;
        [res[i], res[idx]] = [res[idx], res[i]];
    }
    return res;
};

// 洗牌
const washScene: (level: number, scene: Scene) => Scene = (level, scene) => {
    const updateScene = fastShuffle(scene);
    const offsetPool = [0, 25, -25, 50, -50].slice(0, 1 + level);
    const range = [
        [2, 6],
        [1, 6],
        [1, 7],
        [0, 7],
        [0, 8],
    ][Math.min(4, level - 1)];

    const randomSet = (symbol: MySymbol) => {
        const offset =
            offsetPool[Math.floor(offsetPool.length * Math.random())];
        const row =
            range[0] + Math.floor((range[1] - range[0]) * Math.random());
        const column =
            range[0] + Math.floor((range[1] - range[0]) * Math.random());
        symbol.x = column * 100 + offset;
        symbol.y = row * 100 + offset;
        symbol.isCover = false;
    };

    for (const symbol of updateScene) {
        if (symbol.status !== 0) continue;
        randomSet(symbol);
    }

    return updateScene;
};

interface SymbolProps extends MySymbol {
    onClick: MouseEventHandler;
}

const Symbol: FC<SymbolProps> = ({ x, y, icon, isCover, status, onClick }) => {
    return (
        <div
            className="symbol"
            style={{
                transform: `translateX(${x}%) translateY(${y}%)`,
                backgroundColor: isCover ? '#999' : 'white',
                opacity: status < 2 ? 1 : 0,
            }}
            onClick={onClick}
        >
            <div
                className="symbol-inner"
                draggable="false"
                style={{ opacity: isCover ? 0.4 : 1 }}
            >
                {typeof icon.content === 'string' ? (
                    icon.content.startsWith('http') ? (
                        /*图片外链*/
                        <img src={icon.content} alt="" draggable="false" />
                    ) : (
                        /*字符表情*/
                        <i draggable="false">{icon.content}</i>
                    )
                ) : (
                    /*ReactNode*/
                    icon.content
                )}
            </div>
        </div>
    );
};

export interface RankDiffOptionsType {
    [key: number]: any;
}

// 上榜显名模式：real=实名(用账户昵称)，anonymous=匿名(XX蟹)
type DisplayMode = 'real' | 'anonymous';

// 生成会话 ID（优先浏览器原生 UUID，降级用随机串）
const genSessionId = (): string => {
    if (
        typeof crypto !== 'undefined' &&
        typeof crypto.randomUUID === 'function'
    ) {
        return crypto.randomUUID();
    }
    return `${randomString(8)}-${randomString(4)}-${randomString(
        4
    )}-${randomString(12)}`;
};
// 配置排位难度
const RankDiffOptions: RankDiffOptionsType = {
    1: { levels: [1, 2, 3], range: 1, pop: 0, wash: 1, undo: 1 },
    2: { levels: [3, 4, 5], range: 6, pop: 0, wash: 3, undo: 20 },
    3: { levels: [6, 7, 8, 9], range: 9, pop: 0, wash: 3, undo: 30 },
    4: { levels: [16, 17, 18, 19], range: 12, pop: 0, wash: 0, undo: 0 },
};

const App: FC = () => {
    const [curTheme, setCurTheme] = useState<Theme<any>>(shuoshuoTheme);

    const [scene, setScene] = useState<Scene>(makeScene(1, curTheme.icons));
    const [level, setLevel] = useState<number>(1);
    const [queue, setQueue] = useState<MySymbol[]>([]);
    const [sortedQueue, setSortedQueue] = useState<
        Record<MySymbol['id'], number>
    >({});
    const [finished, setFinished] = useState<boolean>(false);
    const [rankDialogVis, setRankDialogVis] = useState<boolean>(false);
    const [rankDialogList, setRankDialogList] = useState<any[]>([]);
    // 我的排名区（登录用户自身附近 ±5 名，含 is_me 标记）
    const [rankDialogAround, setRankDialogAround] = useState<any[]>([]);
    const [rankDialogLoadingTip, setRankDialogLoadingTip] =
        useState<string>('');
    const [tipText, setTipText] = useState<string>('');
    const [rankTipText, setRankTipText] = useState<ReactNode>(null);
    const [animating, setAnimating] = useState<boolean>(false);

    const [gameMode, setGameMode] = useState<number>(0); // 0 - 待选择 ； 1 - 排行模式； 2 - 自定义模式
    const gameTimer = useRef<SetStateAction<any>>(null);
    const [gameTimeText, setGameTimeText] = useState<string>('');
    const gameTimeUseRef = useRef<any>({ start: dayjs(), end: dayjs() });
    const [score, setScore] = useState<number>(0);
    const [gameLevels, setGameLevels] = useState<number[]>([]);
    const [gameLevelsCur, setGameLevelsCur] = useState<number>(0);
    const [gameScoreRange, setGameScoreRange] = useState<number>(1);
    const [gamePopTimesRemain, setGamePopTimesRemain] = useState<number>(0);
    const [gameWashTimesRemain, setGameWashTimesRemain] = useState<number>(0);
    const [gameUndoTimesRemain, setGameUndoTimesRemain] = useState<number>(0);
    // 会话 token（开放平台 session_token）
    const [gameToken, setGameToken] = useState<string>('');
    // 本局会话信息（开局时生成，提交时使用，用 ref 锁定避免中途变更）
    const sessionRef = useRef<{
        sessionId: string;
        startedAt: number;
        displayMode: DisplayMode;
    }>({ sessionId: '', startedAt: 0, displayMode: 'anonymous' });

    // 登录态与上榜显名模式
    const [isLogin, setIsLogin] = useState<boolean>(false);
    const [displayMode, setDisplayMode] = useState<DisplayMode>('anonymous');

    // 音效
    const soundRefMap = useRef<Record<string, HTMLAudioElement>>({});

    // 第一次点击时播放bgm
    const bgmRef = useRef<HTMLAudioElement>(null);
    const [bgmOn, setBgmOn] = useState<boolean>(false);
    // const [once, setOnce] = useState<boolean>(false);
    const [userName, setUserName] = useState<string>('');

    useEffect(() => {
        // 初始化：检测主站登录态，取昵称
        API.CheckLogin({})
            .then((resp) => {
                const login = !!get(resp, 'login');
                setIsLogin(login);
                if (login) {
                    setUserName(get(resp, 'account.nick_name') || '');
                    // 已登录默认实名上榜，玩家可在开局前切换
                    setDisplayMode('real');
                } else {
                    setUserName('');
                    setDisplayMode('anonymous');
                }
            })
            .catch((e) => {
                console.error(e.message);
            });
    }, []);

    useEffect(() => {
        if (!bgmRef.current) return;
        if (bgmOn) {
            bgmRef.current.volume = 0.5;
            bgmRef.current.play();
        } else {
            bgmRef.current?.pause();
        }
    }, [bgmOn]);

    // 队列区排序
    useEffect(() => {
        const cache: Record<string, MySymbol[]> = {};
        // 加上索引，避免以id字典序来排
        const idx = 0;
        for (const symbol of queue) {
            if (cache[idx + symbol.icon.name]) {
                cache[idx + symbol.icon.name].push(symbol);
            } else {
                cache[idx + symbol.icon.name] = [symbol];
            }
        }
        const temp = [];
        for (const symbols of Object.values(cache)) {
            temp.push(...symbols);
        }
        const updateSortedQueue: typeof sortedQueue = {};
        let x = 50;
        for (const symbol of temp) {
            updateSortedQueue[symbol.id] = x;
            x += 100;
        }
        setSortedQueue(updateSortedQueue);
    }, [queue]);

    // 初始化覆盖状态
    useEffect(() => {
        checkCover(scene);
    }, []);

    const brokeGame = () => {
        if (!confirm('确定要结束游戏吗？分数将被提交')) return;
        setTipText('游戏结束');
        if (gameTimer.current) {
            clearTimeout(gameTimer.current);
            gameTimer.current = null;
        }
        setFinished(true);
        reportGame();
    };

    const reportGame = () => {
        const timeUsed = Math.ceil(
            gameTimeUseRef.current.end.diff(gameTimeUseRef.current.start) / 1000
        );
        // 本地预判：用时不足 1 分钟不计入排行榜（后端 gate 同样兜底）
        if (timeUsed <= 60) {
            setRankTipText('游戏时长小于1分钟，不计入排行榜');
            return;
        }
        setRankTipText('正在计算结果...');
        const { sessionId, startedAt, displayMode: sessionMode } =
            sessionRef.current;
        API.SubmitScore({
            data: {
                board_key: GAME_BOARD_KEY,
                session_id: sessionId,
                session_token: gameToken,
                display_mode: sessionMode,
                metrics: { score, timeUsed },
                ended_at: startedAt + timeUsed * 1000,
                event: 'finish',
            },
        })
            .then((resp) => {
                const rank = get(resp, 'rank') * 1;
                const personalBest = !!get(resp, 'personal_best');
                setRankTipText(
                    <>
                        <p>
                            本次得分：{score}({gameTimeText})
                        </p>
                        <p>排第{rank}名</p>
                        {personalBest && <p>🎉 刷新个人最佳！</p>}
                    </>
                );
            })
            .catch((e) => {
                alert(e.message);
                setRankTipText('');
            });
    };

    // 向后检查覆盖
    const checkCover = (scene: Scene) => {
        const updateScene = scene.slice();
        for (let i = 0; i < updateScene.length; i++) {
            // 当前item对角坐标
            const cur = updateScene[i];
            cur.isCover = false;
            if (cur.status !== 0) continue;
            const { x: x1, y: y1 } = cur;
            const x2 = x1 + 100,
                y2 = y1 + 100;

            for (let j = i + 1; j < updateScene.length; j++) {
                const compare = updateScene[j];
                if (compare.status !== 0) continue;

                // 两区域有交集视为选中
                // 两区域不重叠情况取反即为交集
                const { x, y } = compare;

                if (!(y + 100 <= y1 || y >= y2 || x + 100 <= x1 || x >= x2)) {
                    cur.isCover = true;
                    break;
                }
            }
        }
        setScene(updateScene);
    };

    // 弹出
    const pop = () => {
        if (!queue.length) return;
        if (gameMode === 1) {
            if (gamePopTimesRemain <= 0) {
                alert('没有弹出机会了');
                return;
            }
            if (!confirm('是否要使用弹出？')) {
                return;
            }
        }
        const updateQueue = queue.slice();
        const symbol = updateQueue.shift();
        if (!symbol) return;
        if (gameMode === 1) setGamePopTimesRemain(gamePopTimesRemain - 1);
        const find = scene.find((s) => s.id === symbol.id);
        if (find) {
            setQueue(updateQueue);
            find.status = 0;
            find.x = 100 * Math.floor(8 * Math.random());
            find.y = 700;
            checkCover(scene);
            // 音效
            if (soundRefMap.current?.['sound-shift']) {
                soundRefMap.current['sound-shift'].currentTime = 0;
                soundRefMap.current['sound-shift'].play();
            }
        }
    };

    // 撤销
    const undo = () => {
        if (!queue.length) return;
        if (gameMode === 1) {
            if (gameUndoTimesRemain <= 0) {
                alert('没有撤销机会了');
                return;
            }
            if (!confirm('是否要使用撤销？')) {
                return;
            }
        }
        const updateQueue = queue.slice();
        const symbol = updateQueue.pop();
        if (!symbol) return;
        if (gameMode === 1) setGameUndoTimesRemain(gameUndoTimesRemain - 1);
        const find = scene.find((s) => s.id === symbol.id);
        if (find) {
            setQueue(updateQueue);
            find.status = 0;
            checkCover(scene);
            // 音效
            if (soundRefMap.current?.['sound-undo']) {
                soundRefMap.current['sound-undo'].currentTime = 0;
                soundRefMap.current['sound-undo'].play();
            }
        }
    };

    // 洗牌
    const wash = () => {
        if (gameMode === 1) {
            if (gameWashTimesRemain <= 0) {
                alert('没有洗牌机会了');
                return;
            }
            if (!confirm('是否要使用洗牌？')) {
                return;
            }
            setGameWashTimesRemain(gameWashTimesRemain - 1);
        }
        checkCover(washScene(level, scene));
        // 音效
        if (soundRefMap.current?.['sound-wash']) {
            soundRefMap.current['sound-wash'].currentTime = 0;
            soundRefMap.current['sound-wash'].play();
        }
    };

    // 加大难度
    const levelUp = () => {
        let targetLevel = level + 1;
        if (gameMode == 1) {
            if (gameLevelsCur + 1 >= gameLevels.length) {
                return;
            }
            targetLevel = gameLevels[gameLevelsCur] + 1;
            setGameLevelsCur(gameLevelsCur + 1);
        } else {
            if (level >= maxLevel) {
                return;
            }
        }
        setLevel(targetLevel);
        setFinished(false);
        setQueue([]);
        checkCover(makeScene(targetLevel, curTheme.icons));
    };

    // 重开
    const restart = (lv = 1) => {
        setFinished(false);
        setLevel(lv);
        setQueue([]);
        checkCover(makeScene(lv, curTheme.icons));
    };

    // 点击item
    const clickSymbol = async (idx: number) => {
        if (finished || animating) return;

        // if (!once) {
        //     setBgmOn(true);
        //     setOnce(true);
        // }

        // 点击方块才开始计时
        if (gameMode == 1 && !gameTimer.current) {
            gameTimeUseRef.current = {
                start: dayjs(),
                end: dayjs(),
            };
            gameTimer.current = setInterval(() => {
                gameTimeUseRef.current.end = dayjs();
                setGameTimeText(
                    dayjs
                        .duration(
                            gameTimeUseRef.current.end.diff(
                                gameTimeUseRef.current.start
                            )
                        )
                        .format('HH:mm:ss')
                );
            }, 1000);
        }

        const updateScene = scene.slice();
        const symbol = updateScene[idx];
        if (symbol.isCover || symbol.status !== 0) return;
        symbol.status = 1;

        // 点击音效
        if (soundRefMap.current) {
            soundRefMap.current[symbol.icon.clickSound].currentTime = 0;
            soundRefMap.current[symbol.icon.clickSound].play();
        }

        let updateQueue = queue.slice();
        updateQueue.push(symbol);

        setQueue(updateQueue);
        checkCover(updateScene);

        setAnimating(true);
        await waitTimeout(150);

        const filterSame = updateQueue.filter((sb) => sb.icon === symbol.icon);

        // 三连了
        if (filterSame.length === 3) {
            updateQueue = updateQueue.filter((sb) => sb.icon !== symbol.icon);
            for (const sb of filterSame) {
                const find = updateScene.find((i) => i.id === sb.id);
                if (find) {
                    find.status = 2;
                    if (gameMode == 1) {
                        setScore(score + gameScoreRange);
                    }
                    // 三连音效
                    if (soundRefMap.current) {
                        soundRefMap.current[
                            symbol.icon.tripleSound
                        ].currentTime = 0;
                        soundRefMap.current[symbol.icon.tripleSound].play();
                    }
                }
            }
        }

        // 输了
        if (updateQueue.length === 7) {
            setTipText('游戏结束');
            setFinished(true);
            if (gameMode === 1) {
                reportGame();
            }
        }

        if (!updateScene.find((s) => s.status !== 2)) {
            let targetLevel = level + 1;
            // 升级
            if (gameMode == 1) {
                // 胜利
                if (gameLevelsCur + 1 >= gameLevels.length) {
                    setTipText('挑战成功！');
                    if (gameTimer.current) {
                        clearTimeout(gameTimer.current);
                        gameTimer.current = null;
                    }
                    setFinished(true);
                    reportGame();
                    return;
                }
                targetLevel = gameLevels[gameLevelsCur] + 1;
                setGameLevelsCur(gameLevelsCur + 1);
            } else {
                // 胜利
                if (level === maxLevel) {
                    setTipText('完成挑战');
                    setFinished(true);
                    return;
                }
            }
            setLevel(targetLevel);
            setQueue([]);
            checkCover(makeScene(targetLevel, curTheme.icons));
        } else {
            setQueue(updateQueue);
            checkCover(updateScene);
        }

        setAnimating(false);
    };

    const chooseGameMode = (type: number, diff: number) => () => {
        if (type == 1) {
            // 锁定本局会话信息（开局时确定 display_mode，提交时须一致）
            const sessionId = genSessionId();
            const startedAt = Date.now();
            const mode: DisplayMode = isLogin ? displayMode : 'anonymous';
            sessionRef.current = { sessionId, startedAt, displayMode: mode };
            API.BeginSession({
                data: {
                    board_key: GAME_BOARD_KEY,
                    display_mode: mode,
                    session_id: sessionId,
                    started_at: startedAt,
                },
            })
                .then((resp) => {
                    setGameToken(get(resp, 'session_token') + '');
                    setGameMode(1);
                    setScore(0);
                    const opt: any = RankDiffOptions[diff];
                    setGameLevels(opt.levels);
                    setGameScoreRange(opt.range);
                    setGamePopTimesRemain(opt.pop);
                    setGameWashTimesRemain(opt.wash);
                    setGameUndoTimesRemain(opt.undo);
                    setGameLevelsCur(0);
                    setGameTimeText('00:00:00');
                    gameTimeUseRef.current = {
                        start: dayjs(),
                        end: dayjs(),
                    };
                    restart(opt.levels[0]);
                })
                .catch((e) => {
                    alert(e.message);
                });
        } else {
            setGameMode(2);
            restart();
        }
    };

    const restartGame = () => {
        setGameMode(0);
        setFinished(false);
    };

    // 返回主菜单：游戏进行中需确认（会放弃当前对局），并清理计时器
    const backToMenu = () => {
        if (gameMode !== 0 && !finished) {
            if (!confirm('确定要返回主菜单吗？当前对局将不会被记录')) return;
        }
        if (gameTimer.current) {
            clearInterval(gameTimer.current);
            gameTimer.current = null;
        }
        setGameMode(0);
        setFinished(false);
    };

    const showRankList = () => {
        setRankDialogVis(true);
        setRankDialogLoadingTip('载入中...');
        API.GetLeaderboard({})
            .then((resp) => {
                setRankDialogLoadingTip('');
                setRankDialogList((get(resp, 'list') as any[]) || []);
                setRankDialogAround((get(resp, 'around') as any[]) || []);
            })
            .catch((e) => {
                setRankDialogLoadingTip(e.message || '网络异常');
            });
    };

    // 渲染单行榜单条目（is_me 命中时高亮）
    const renderRankRow = (item: any, key: string) => (
        <div
            key={key}
            className={`rank-list-row${item.is_me ? ' is-me' : ''}`}
        >
            <div className="rank-list-col">{item.rank}</div>
            <div className="rank-list-col">
                {item.display_name}
                {item.is_me && <span className="me-tag">我</span>}
            </div>
            <div className="rank-list-col">{get(item, 'metrics.score')}</div>
            <div className="rank-list-col">
                {dayjs
                    .duration(get(item, 'metrics.timeUsed') * 1000)
                    .format('HH:mm:ss')}
            </div>
        </div>
    );

    return (
        <>
            {/*bgm*/}
            {/*<button className="bgm-button" onClick={() => setBgmOn(!bgmOn)}>*/}
            {/*    {bgmOn ? '🔊' : '🔈'}*/}
            {/*    <audio*/}
            {/*        ref={bgmRef}*/}
            {/*        loop*/}
            {/*        src={curTheme?.bgm || '/sound-disco.mp3'}*/}
            {/*    />*/}
            {/*</button>*/}

            <div className="fixed-topbar">
                <div className="left-side">
                    {gameMode !== 0 && (
                        <button className="back-btn" onClick={backToMenu}>
                            ← 返回
                        </button>
                    )}
                </div>
                <div className="player-name">
                    {isLogin ? userName : '匿名玩家'}
                </div>
            </div>
            <div className="title-box">
                <h2>{curTheme.title}</h2>
            </div>
            <h3 className="flex-container flex-center game-status-box">
                {gameMode == 1 ? (
                    <>
                        <div className="game-status-tag">
                            第<span>{gameLevelsCur + 1}</span>关
                        </div>
                        <div className="game-status-tag">
                            用时：
                            <span>{gameTimeText}</span>
                        </div>
                        <div className="game-status-tag">
                            得分: <span>{score}</span>
                        </div>
                    </>
                ) : (
                    <div className="game-status-tag">
                        第<span>{level}</span>关
                    </div>
                )}
            </h3>

            {curTheme.desc}

            <div className="app">
                <div className="scene-container">
                    <div className="scene-inner">
                        {scene.map((item, idx) => (
                            <Symbol
                                key={item.id}
                                {...item}
                                x={
                                    item.status === 0
                                        ? item.x
                                        : item.status === 1
                                        ? sortedQueue[item.id]
                                        : -1000
                                }
                                y={item.status === 0 ? item.y : 895}
                                onClick={() => clickSymbol(idx)}
                            />
                        ))}
                    </div>
                </div>
            </div>
            <div className="queue-container flex-container flex-center" />
            {gameMode == 2 ? (
                <div className="flex-container flex-between">
                    <button className="flex-grow" onClick={pop}>
                        弹出
                    </button>
                    <button className="flex-grow" onClick={undo}>
                        撤销
                    </button>
                    <button className="flex-grow" onClick={wash}>
                        洗牌
                    </button>
                    <button className="flex-grow" onClick={levelUp}>
                        下一关
                    </button>
                </div>
            ) : (
                <div className="flex-container flex-between">
                    {/*<button className="flex-grow" onClick={pop}>*/}
                    {/*    弹出(剩{gamePopTimesRemain}次)*/}
                    {/*</button>*/}
                    <button className="flex-grow" onClick={undo}>
                        撤销(剩{gameUndoTimesRemain}次）
                    </button>
                    <button className="flex-grow" onClick={wash}>
                        洗牌(剩{gameWashTimesRemain}次)
                    </button>
                    <button className="flex-grow" onClick={brokeGame}>
                        什么破游戏！
                    </button>
                </div>
            )}

            {gameMode === 0 && (
                <div className="modal startup-modal">
                    <h2>请选择玩法</h2>
                    {isLogin ? (
                        <div className="display-mode-switch">
                            <span className="display-mode-label">上榜方式</span>
                            <div
                                className="display-mode-seg"
                                role="radiogroup"
                                aria-label="上榜方式"
                            >
                                <button
                                    type="button"
                                    role="radio"
                                    aria-checked={displayMode === 'real'}
                                    className={`display-mode-opt${
                                        displayMode === 'real' ? ' is-active' : ''
                                    }`}
                                    onClick={() => setDisplayMode('real')}
                                >
                                    <span className="opt-title">实名</span>
                                    <span className="opt-sub">{userName}</span>
                                </button>
                                <button
                                    type="button"
                                    role="radio"
                                    aria-checked={displayMode === 'anonymous'}
                                    className={`display-mode-opt${
                                        displayMode === 'anonymous'
                                            ? ' is-active'
                                            : ''
                                    }`}
                                    onClick={() => setDisplayMode('anonymous')}
                                >
                                    <span className="opt-title">匿名</span>
                                    <span className="opt-sub">水晶蟹</span>
                                </button>
                            </div>
                        </div>
                    ) : (
                        <div className="login-hint">
                            <div className="login-hint-icon">🦀</div>
                            <div className="login-hint-body">
                                <p className="login-hint-title">
                                    登录后可实名上榜
                                </p>
                                <p className="login-hint-desc">
                                    不登录则将以匿名「水晶蟹」记录
                                </p>
                            </div>
                            <a
                                className="login-hint-btn"
                                href="/login?redirect=/game/slgs/"
                            >
                                去登录
                            </a>
                        </div>
                    )}
                    <button onClick={chooseGameMode(1, 1)}>排位(简单)</button>
                    <button onClick={chooseGameMode(1, 2)}>排位(中等)</button>
                    <button onClick={chooseGameMode(1, 3)}>排位(困难)</button>
                    <button onClick={chooseGameMode(1, 4)}>
                        排位(极限生存)
                    </button>
                    <button onClick={chooseGameMode(2, 0)}>自定义模式</button>
                    <button onClick={showRankList}>查看排行榜</button>
                </div>
            )}

            {/*提示弹窗*/}
            {finished && (
                <div className="modal">
                    <h1>{tipText}</h1>
                    {gameMode == 1 && (
                        <>
                            <div style={{ marginBottom: '16px' }}>
                                {rankTipText}
                            </div>
                            <button onClick={showRankList}>查看排行榜</button>
                        </>
                    )}
                    <button onClick={restartGame}>再来一把</button>
                </div>
            )}

            {/*排行榜*/}
            {rankDialogVis && (
                <div className="modal rank-list">
                    <h2>排行榜</h2>
                    {rankDialogLoadingTip ? (
                        <div style={{ marginBottom: '16px' }}>
                            {rankDialogLoadingTip}
                        </div>
                    ) : (
                        <>
                            <div className="rank-list-table">
                                {rankDialogList.map((item, index) =>
                                    renderRankRow(
                                        item,
                                        `rank_${item.display_name}_${index}`
                                    )
                                )}
                            </div>
                            {/* 我的排名区：本人未进前 N 名榜单时，单独只展示自己这一条 */}
                            {(() => {
                                const myEntry = rankDialogAround.find(
                                    (i) => i.is_me
                                );
                                if (
                                    !myEntry ||
                                    rankDialogList.some((i) => i.is_me)
                                ) {
                                    return null;
                                }
                                return (
                                    <div className="rank-mine">
                                        <div className="rank-mine-title">
                                            我的排名
                                        </div>
                                        <div className="rank-list-table">
                                            {renderRankRow(myEntry, 'me')}
                                        </div>
                                    </div>
                                );
                            })()}
                        </>
                    )}
                    <button onClick={() => setRankDialogVis(false)}>
                        关闭
                    </button>
                </div>
            )}

            <PersonalInfo />

            {/*音效*/}
            {curTheme.sounds.map((sound) => (
                <audio
                    key={sound.name}
                    ref={(ref) => {
                        if (ref) soundRefMap.current[sound.name] = ref;
                    }}
                    src={sound.src}
                />
            ))}
        </>
    );
};

export default App;
