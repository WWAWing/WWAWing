import {
    EstimatedBattleResultCache, EstimatedDamageColor, EstimationJobScheduler, type EstimationIterator, estimateBattleResult, estimateBattleResultByDefaultFormula, estimateBattleResultIterator, estimateRequiredStrengthIncrease,
    estimateRequiredStrengthIncreaseByDefaultFormula, formatEstimatedDamageLabel, formatEstimatedDamageValue, formatStrengthIncrease
} from "../wwa_estimate_battle";
import { Coord, Status } from "../wwa_data";
import { Monster } from "../wwa_monster";

describe("wwa_estimate_battle", () => {
    describe("formatEstimatedDamageLabel", () => {
        it("攻撃無効の場合は ??? (赤) になる", () => {
            expect(formatEstimatedDamageLabel({ cannotDamageMonster: true, estimatedDamage: 0 }, 300))
                .toEqual({ text: "???", color: EstimatedDamageColor.LETHAL });
        });
        it("長期戦が予想される場合は ??? (赤) になる", () => {
            expect(formatEstimatedDamageLabel({ isOverMaxTurn: true, estimatedDamage: 0 }, 300))
                .toEqual({ text: "???", color: EstimatedDamageColor.LETHAL });
        });
        it("勝負がつかない場合は ??? (赤) になる", () => {
            expect(formatEstimatedDamageLabel({ noSettled: true, estimatedDamage: 30 }, 300))
                .toEqual({ text: "???", color: EstimatedDamageColor.LETHAL });
        });
        it("D <= 0 は緑", () => {
            expect(formatEstimatedDamageLabel({ estimatedDamage: 0 }, 300))
                .toEqual({ text: "0", color: EstimatedDamageColor.NO_DAMAGE });
            // 生命力 0 でもダメージ 0 なら緑
            expect(formatEstimatedDamageLabel({ estimatedDamage: 0 }, 0).color).toBe(EstimatedDamageColor.NO_DAMAGE);
        });
        it("D < HP / 3 は白", () => {
            expect(formatEstimatedDamageLabel({ estimatedDamage: 1 }, 300).color).toBe(EstimatedDamageColor.LOW);
            expect(formatEstimatedDamageLabel({ estimatedDamage: 99 }, 300).color).toBe(EstimatedDamageColor.LOW);
        });
        it("HP / 3 <= D < HP * 2 / 3 は黄", () => {
            expect(formatEstimatedDamageLabel({ estimatedDamage: 100 }, 300).color).toBe(EstimatedDamageColor.MIDDLE);
            expect(formatEstimatedDamageLabel({ estimatedDamage: 199 }, 300).color).toBe(EstimatedDamageColor.MIDDLE);
        });
        it("HP * 2 / 3 <= D < HP は橙", () => {
            expect(formatEstimatedDamageLabel({ estimatedDamage: 200 }, 300).color).toBe(EstimatedDamageColor.HIGH);
            expect(formatEstimatedDamageLabel({ estimatedDamage: 299 }, 300).color).toBe(EstimatedDamageColor.HIGH);
        });
        it("D >= HP は赤", () => {
            expect(formatEstimatedDamageLabel({ estimatedDamage: 300 }, 300))
                .toEqual({ text: "300", color: EstimatedDamageColor.LETHAL });
            expect(formatEstimatedDamageLabel({ estimatedDamage: 500 }, 300).color).toBe(EstimatedDamageColor.LETHAL);
        });
        it("HP が 3 で割り切れない場合も境界が正しい", () => {
            // HP = 10: HP/3 = 3.33..., HP*2/3 = 6.66...
            expect(formatEstimatedDamageLabel({ estimatedDamage: 3 }, 10).color).toBe(EstimatedDamageColor.LOW);
            expect(formatEstimatedDamageLabel({ estimatedDamage: 4 }, 10).color).toBe(EstimatedDamageColor.MIDDLE);
            expect(formatEstimatedDamageLabel({ estimatedDamage: 6 }, 10).color).toBe(EstimatedDamageColor.MIDDLE);
            expect(formatEstimatedDamageLabel({ estimatedDamage: 7 }, 10).color).toBe(EstimatedDamageColor.HIGH);
        });
    });
    describe("formatEstimatedDamageValue", () => {
        it("10万未満はそのまま", () => {
            expect(formatEstimatedDamageValue(0)).toBe("0");
            expect(formatEstimatedDamageValue(12345)).toBe("12345");
            expect(formatEstimatedDamageValue(99999)).toBe("99999");
        });
        it("10万以上は k 表記で切り上げ", () => {
            expect(formatEstimatedDamageValue(100000)).toBe("100k");
            expect(formatEstimatedDamageValue(100001)).toBe("101k");
            expect(formatEstimatedDamageValue(123456)).toBe("124k");
            expect(formatEstimatedDamageValue(999000)).toBe("999k");
        });
        it("切り上げで 1000 に達したら次の接頭辞に繰り上げる", () => {
            expect(formatEstimatedDamageValue(999001)).toBe("1M");
            expect(formatEstimatedDamageValue(999999)).toBe("1M");
            expect(formatEstimatedDamageValue(999999999)).toBe("1G");
        });
        it("M, G, T, P 表記", () => {
            expect(formatEstimatedDamageValue(1000000)).toBe("1M");
            expect(formatEstimatedDamageValue(1000001)).toBe("2M");
            expect(formatEstimatedDamageValue(1000000000)).toBe("1G");
            expect(formatEstimatedDamageValue(1000000000000)).toBe("1T");
            expect(formatEstimatedDamageValue(1000000000000000)).toBe("1P");
        });
        it("MAX_SAFE_INTEGER まで正しく切り上げられる", () => {
            // 9007199254740991 = 9.007...P → 10P
            expect(formatEstimatedDamageValue(Number.MAX_SAFE_INTEGER)).toBe("10P");
            expect(formatEstimatedDamageValue(9000000000000000)).toBe("9P");
            expect(formatEstimatedDamageValue(9000000000000001)).toBe("10P");
            expect(formatEstimatedDamageValue(8999999999999999)).toBe("9P");
        });
        it("小数のダメージは整数に切り上げてから変換する", () => {
            expect(formatEstimatedDamageValue(100000.5)).toBe("101k");
        });
    });
    describe("EstimatedBattleResultCache", () => {
        const player = (e: number) => new Status(e, 10, 10, 0);
        const enemy = (e: number) => new Status(e, 20, 5, 0);

        it("同じステータスの組み合わせでは再計算しない", () => {
            const cache = new EstimatedBattleResultCache(10);
            const calculate = jest.fn(() => ({ estimatedDamage: 42 }));
            expect(cache.getOrCalculate(player(100), enemy(50), calculate)).toEqual({ estimatedDamage: 42 });
            expect(cache.getOrCalculate(player(100), enemy(50), calculate)).toEqual({ estimatedDamage: 42 });
            expect(calculate).toHaveBeenCalledTimes(1);
        });
        it("ステータスが異なれば再計算する", () => {
            const cache = new EstimatedBattleResultCache(10);
            const calculate = jest.fn(() => ({ estimatedDamage: 1 }));
            cache.getOrCalculate(player(100), enemy(50), calculate);
            cache.getOrCalculate(player(99), enemy(50), calculate);
            cache.getOrCalculate(player(100), enemy(51), calculate);
            expect(calculate).toHaveBeenCalledTimes(3);
            expect(cache.size).toBe(3);
        });
        it("上限を超えたら最も長く使われていないものから破棄する", () => {
            const cache = new EstimatedBattleResultCache(2);
            const calculate = jest.fn(() => ({ estimatedDamage: 1 }));
            cache.getOrCalculate(player(1), enemy(1), calculate); // A
            cache.getOrCalculate(player(2), enemy(1), calculate); // B
            cache.getOrCalculate(player(1), enemy(1), calculate); // A を再利用 (キャッシュヒット)
            cache.getOrCalculate(player(3), enemy(1), calculate); // C 追加で B が破棄される
            expect(calculate).toHaveBeenCalledTimes(3);
            expect(cache.size).toBe(2);
            cache.getOrCalculate(player(1), enemy(1), calculate); // A は残っている
            expect(calculate).toHaveBeenCalledTimes(3);
            cache.getOrCalculate(player(2), enemy(1), calculate); // B は再計算
            expect(calculate).toHaveBeenCalledTimes(4);
        });
    });
    describe("攻撃力の増加量", () => {
        const defaultDamage = (offence: Status, defence: Status) => Math.max(offence.strength - defence.defence, 0);
        /** デフォルト計算式で、シミュレーションにより戦闘結果を予測する */
        const simulate = (player: Status, enemy: Status) => estimateBattleResult(
            player,
            new Monster(1, new Coord(0, 0), new Coord(0, 0), enemy.clone(), "", 0),
            (p, m) => ({ damage: defaultDamage(p, m.status) }),
            (m, p) => ({ damage: defaultDamage(m.status, p) }),
            true
        );
        /** 計算式を使わず、探索で求める (カスタムダメージ関数と同じ経路) */
        const search = (player: Status, enemy: Status) =>
            estimateRequiredStrengthIncrease(player, enemy, (status) => simulate(status, enemy), false);

        it("予測ダメージを減らす最小の増加量を求められる", () => {
            // 敵 HP 100, 与ダメ 10 → 10 回攻撃 (被ダメ 9 回)。9 回にするには 1 回 12 ダメージ (100/9 = 11.1...) 必要
            const player = new Status(1000, 15, 5, 0);
            const enemy = new Status(100, 20, 5, 0);
            expect(estimateRequiredStrengthIncreaseByDefaultFormula(player, enemy)).toBe(2);
            expect(search(player, enemy)).toBe(2);
        });
        it("攻撃無効の場合はダメージを与えられるようになる増加量", () => {
            const player = new Status(1000, 5, 5, 0);
            const enemy = new Status(100, 20, 8, 0);
            expect(estimateRequiredStrengthIncreaseByDefaultFormula(player, enemy)).toBe(4);
            expect(search(player, enemy)).toBe(4);
        });
        it("予測ダメージが既に 0 なら 0", () => {
            // 一撃で倒せる
            expect(estimateRequiredStrengthIncreaseByDefaultFormula(new Status(1000, 200, 5, 0), new Status(100, 20, 5, 0))).toBe(0);
            // 敵の攻撃が通らない
            expect(estimateRequiredStrengthIncreaseByDefaultFormula(new Status(1000, 10, 50, 0), new Status(100, 20, 5, 0))).toBe(0);
            expect(search(new Status(1000, 10, 50, 0), new Status(100, 20, 5, 0))).toBe(0);
        });
        it("長期戦の場合は数値で予測できるようになる増加量", () => {
            // 敵 HP 100000, 与ダメ 1 → 長期戦。10001 回以内に倒すには 1 回 10 ダメージ必要
            const player = new Status(1000, 6, 5, 0);
            const enemy = new Status(100000, 20, 5, 0);
            expect(simulate(player, enemy).isOverMaxTurn).toBe(true);
            expect(estimateRequiredStrengthIncreaseByDefaultFormula(player, enemy)).toBe(9);
            expect(search(player, enemy)).toBe(9);
        });
        it("計算式と探索の結果が一致する", () => {
            for (let enemyEnergy = 0; enemyEnergy <= 60; enemyEnergy += 7) {
                for (let strength = 0; strength <= 30; strength += 3) {
                    for (const enemyStrength of [5, 12, 30]) {
                        const player = new Status(100, strength, 10, 0);
                        const enemy = new Status(enemyEnergy, enemyStrength, 6, 0);
                        const expected = search(player, enemy);
                        expect([enemyEnergy, strength, enemyStrength, estimateRequiredStrengthIncreaseByDefaultFormula(player, enemy)])
                            .toEqual([enemyEnergy, strength, enemyStrength, expected]);
                        // 求めた増加量で実際に予測が改善し、1 少ない増加量では改善しないこと
                        if (expected > 0) {
                            const before = simulate(player, enemy);
                            const improved = player.clone(); improved.strength += expected;
                            const notImproved = player.clone(); notImproved.strength += expected - 1;
                            const after = simulate(improved, enemy);
                            const afterMinus1 = simulate(notImproved, enemy);
                            if (!before.cannotDamageMonster) {
                                expect(after.estimatedDamage).toBeLessThan(before.estimatedDamage);
                                expect(afterMinus1.estimatedDamage).toBe(before.estimatedDamage);
                            } else {
                                expect(after.cannotDamageMonster).toBeFalsy();
                                expect(afterMinus1.cannotDamageMonster).toBe(true);
                            }
                        }
                    }
                }
            }
        });
        it("どれだけ上げても改善しない場合は 0", () => {
            const player = new Status(100, 10, 10, 0);
            const enemy = new Status(100, 20, 5, 0);
            expect(estimateRequiredStrengthIncrease(player, enemy, () => ({ noSettled: true, estimatedDamage: 0 }), false)).toBe(0);
        });
        it("表記", () => {
            expect(formatStrengthIncrease(0)).toBe("0");
            expect(formatStrengthIncrease(5)).toBe("5");
            expect(formatStrengthIncrease(123456)).toBe("124k");
        });
    });
    describe("EstimationJobScheduler", () => {
        /** 1 ステップごとに時計を 1ms 進める、n ステップで完了するジョブ */
        const createClock = () => {
            let time = 0;
            return { now: () => time, advance: (ms: number) => { time += ms; } };
        };
        function* countUp(n: number, onStep: () => void): EstimationIterator<number> {
            for (let i = 0; i < n; i++) {
                onStep();
                yield;
            }
            return n;
        }

        it("時間予算の範囲でジョブを少しずつ進め、完了したら onComplete を呼ぶ", () => {
            const clock = createClock();
            const scheduler = new EstimationJobScheduler(clock.now);
            const onComplete = jest.fn();
            let frames = 0;
            while (frames < 100) {
                frames++;
                scheduler.beginFrame();
                scheduler.request("a", () => countUp(10, () => clock.advance(1)), onComplete);
                scheduler.run(3);
                if (onComplete.mock.calls.length > 0) {
                    break;
                }
            }
            expect(onComplete).toHaveBeenCalledTimes(1);
            expect(onComplete.mock.calls[0][0]).toBe(10);
            // 10 ステップを 1 フレーム約 3ms (= 3 ステップ) ずつ進めるので、複数フレームかかる
            expect(frames).toBeGreaterThan(1);
            expect(scheduler.pendingJobCount).toBe(0);
        });
        it("同じキーのジョブは 1 つにまとめられる", () => {
            const clock = createClock();
            const scheduler = new EstimationJobScheduler(clock.now);
            const createIterator = jest.fn(() => countUp(100, () => clock.advance(1)));
            scheduler.beginFrame();
            scheduler.request("a", createIterator, () => {});
            scheduler.request("a", createIterator, () => {});
            scheduler.run(3);
            scheduler.beginFrame();
            scheduler.request("a", createIterator, () => {});
            scheduler.run(3);
            expect(createIterator).toHaveBeenCalledTimes(1);
            expect(scheduler.pendingJobCount).toBe(1);
        });
        it("そのフレームで要求されなかったジョブは破棄される", () => {
            const clock = createClock();
            const scheduler = new EstimationJobScheduler(clock.now);
            const onComplete = jest.fn();
            scheduler.beginFrame();
            scheduler.request("a", () => countUp(100, () => clock.advance(1)), onComplete);
            scheduler.run(3);
            expect(scheduler.pendingJobCount).toBe(1);
            scheduler.beginFrame();
            scheduler.run(3);
            expect(scheduler.pendingJobCount).toBe(0);
            expect(onComplete).not.toHaveBeenCalled();
        });
        it("戦闘予測の途中経過を中断・再開しても、同期実行と同じ結果になる", () => {
            const clock = createClock();
            const scheduler = new EstimationJobScheduler(clock.now);
            const defaultDamage = (offence: Status, defence: Status) => Math.max(offence.strength - defence.defence, 0);
            const player = new Status(1000, 15, 5, 0);
            const monster = new Monster(1, new Coord(0, 0), new Coord(0, 0), new Status(100, 20, 5, 0), "", 0);
            const calcPlayer = (p: Status, m: Monster) => { clock.advance(1); return { damage: defaultDamage(p, m.status) }; };
            const calcEnemy = (m: Monster, p: Status) => ({ damage: defaultDamage(m.status, p) });
            const expected = estimateBattleResult(player, monster, calcPlayer, calcEnemy, false);
            let actual: unknown;
            for (let frame = 0; frame < 100 && actual === undefined; frame++) {
                scheduler.beginFrame();
                scheduler.request(
                    "battle",
                    () => estimateBattleResultIterator(player, monster, calcPlayer, calcEnemy, false),
                    (result) => { actual = result; }
                );
                scheduler.run(2);
            }
            expect(actual).toEqual(expected);
            expect(expected).toEqual({ estimatedDamage: 135 });
        });
    });
    describe("estimateBattleResultByDefaultFormula", () => {
        const defaultDamage = (offence: Status, defence: Status) => Math.max(offence.strength - defence.defence, 0);
        const simulate = (player: Status, enemy: Status) => estimateBattleResult(
            player,
            new Monster(1, new Coord(0, 0), new Coord(0, 0), enemy.clone(), "", 0),
            (p, m) => ({ damage: defaultDamage(p, m.status) }),
            (m, p) => ({ damage: defaultDamage(m.status, p) }),
            true
        );

        it("シミュレーションと同じ結果になる", () => {
            for (const enemyEnergy of [-5, 0, 1, 7, 50, 99, 100, 101]) {
                for (const strength of [0, 5, 6, 7, 10, 30, 200]) {
                    for (const enemyStrength of [0, 5, 12, 30]) {
                        for (const playerEnergy of [0, 1, 100]) {
                            const player = new Status(playerEnergy, strength, 10, 0);
                            const enemy = new Status(enemyEnergy, enemyStrength, 6, 0);
                            expect([player, enemy, estimateBattleResultByDefaultFormula(player, enemy)])
                                .toEqual([player, enemy, simulate(player, enemy)]);
                        }
                    }
                }
            }
        });
        it("長期戦の境界がシミュレーションと一致する", () => {
            const player = new Status(100, 7, 0, 0); // 与ダメ 1
            for (const enemyEnergy of [10000, 10001, 10002, 10003]) {
                const enemy = new Status(enemyEnergy, 3, 6, 0);
                expect([enemyEnergy, estimateBattleResultByDefaultFormula(player, enemy)])
                    .toEqual([enemyEnergy, simulate(player, enemy)]);
            }
            expect(estimateBattleResultByDefaultFormula(player, new Status(10001, 3, 6, 0))).toEqual({ estimatedDamage: 30000 });
            expect(estimateBattleResultByDefaultFormula(player, new Status(10002, 3, 6, 0)).isOverMaxTurn).toBe(true);
        });
    });
});
