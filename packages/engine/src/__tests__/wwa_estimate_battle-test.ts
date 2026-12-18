import { EstimatedBattleResultCache, EstimatedDamageColor, formatEstimatedDamageLabel, formatEstimatedDamageValue } from "../wwa_estimate_battle";
import { Status } from "../wwa_data";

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
});
