import { WWA } from "./wwa_main";
import { type BattleTurnResult, Coord, Status, WWAConsts } from "./wwa_data";
import { Monster } from "./wwa_monster";

class EstimateDisplayElements {
    public elem: HTMLElement;

    public imgElem: HTMLDivElement;
    public statusElem: HTMLDivElement;

    public energyElem: HTMLDivElement;
    public strengthElem: HTMLDivElement;
    public defenceElem: HTMLDivElement;
    public damageElem: HTMLDivElement;
    public energyDispElem: HTMLSpanElement;
    public strengthDispElem: HTMLSpanElement;
    public defenceDispElem: HTMLSpanElement;
    public damageDispElem: HTMLSpanElement;

    constructor(public id: number, public imgFileName: string, public parent: HTMLDivElement) {
        this.elem = document.createElement("div");
        this.elem.classList.add("est");
        this.elem.setAttribute("id", "wwa-est-" + id);

        this.imgElem = document.createElement("div");
        this.imgElem.classList.add("est-img-wrapper");
        this.imgElem.style.backgroundImage = "url(" + this.imgFileName.replace("(", "\\(").replace(")", "\\)") + ")";

        this.statusElem = document.createElement("div");
        this.statusElem.classList.add("est-status-wrapper");

        this.energyElem = document.createElement("div");
        this.energyElem.classList.add("est-energy");
        this.energyDispElem = document.createElement("span");
        this.energyDispElem.classList.add("est-energy-disp");
        this.energyElem.appendChild(this.energyDispElem);
        this.statusElem.appendChild(this.energyElem);

        this.strengthElem = document.createElement("div");
        this.strengthElem.classList.add("est-strength");
        this.strengthDispElem = document.createElement("span");
        this.strengthDispElem.classList.add("est-strength-disp");
        this.strengthElem.appendChild(this.strengthDispElem);
        this.statusElem.appendChild(this.strengthElem);

        this.defenceElem = document.createElement("div");
        this.defenceElem.classList.add("est-defence");
        this.defenceDispElem = document.createElement("span");
        this.defenceDispElem.classList.add("est-defence-disp");
        this.defenceElem.appendChild(this.defenceDispElem);
        this.statusElem.appendChild(this.defenceElem);

        this.damageElem = document.createElement("div");
        this.damageElem.classList.add("est-damage");
        this.damageDispElem = document.createElement("span");
        this.damageDispElem.classList.add("est-damage-disp");
        this.damageElem.appendChild(this.damageDispElem);
        this.statusElem.appendChild(this.damageElem);

        this.elem.appendChild(this.imgElem);
        this.elem.appendChild(this.statusElem);
    }

    public hide(): void {
        this.elem.style.display = "none";
    }

    public show(): void {
        this.elem.style.display = "block";
    }

    public setResult(enemyImgPos: Coord, enemyStatus: Status, result: EstimatedBattleResult): void {
        this.imgElem.style.backgroundPosition = "-" + enemyImgPos.x + "px -" + enemyImgPos.y + "px";
        this.energyDispElem.textContent = "生命力 " + enemyStatus.energy;
        this.strengthDispElem.textContent = "攻撃力 " + enemyStatus.strength;
        this.defenceDispElem.textContent = "防御力 " + enemyStatus.defence;
        if (result.cannotDamageMonster) {
            this.damageDispElem.textContent = "攻撃無効";
        } else if (result.noSettled) {
            this.damageDispElem.textContent = "勝負がつきません";
        } else if (result.isOverMaxTurn) {
            this.damageDispElem.textContent = "長期戦が予想されます";
        } else {
            this.damageDispElem.textContent = "予測ダメージ " + result.estimatedDamage;
        }
    }
}

export class BattleEstimateWindow {
    private _element: HTMLDivElement;
    private _edes: EstimateDisplayElements[];
    public constructor(private _wwa: WWA, private _imgFileName: string, private _parent: HTMLElement) {
        var ede: EstimateDisplayElements;
        this._element = document.createElement("div");
        this._element.setAttribute("id", "wwa-battle-estimate");
        this._element.style.display = "none";
        this._edes = [];

        for (var i = 0; i < WWAConsts.BATTLE_ESTIMATE_MONSTER_TYPE_MAX; i++) {
            ede = new EstimateDisplayElements(i, this._imgFileName, this._element);
            this._edes.push(ede);
            this._element.appendChild(ede.elem);
        }
        this._element.addEventListener("click", () => {
            this._wwa.hideBattleEstimateWindow();
        });
        this._parent.appendChild(this._element);
    }

    public update(
        playerStatus: Status,
        monsters: Monster[],
        estimate: (playerStatus: Status, monster: Monster) => EstimatedBattleResult
    ): void {
        // モンスターの種類が8種類を超える場合は、先頭の8種類のみ処理
        for (let i = 0; i < WWAConsts.BATTLE_ESTIMATE_MONSTER_TYPE_MAX; i++) {
            if (i >= monsters.length) {
                // 非表示処理
                this._edes[i].hide()
                continue;
            }
            const imgx = this._wwa.getObjectAttributeById(monsters[i].partsID, WWAConsts.ATR_X);
            const imgy = this._wwa.getObjectAttributeById(monsters[i].partsID, WWAConsts.ATR_Y);
            const imgPos = new Coord(imgx, imgy);
            const eng = this._wwa.getObjectAttributeById(monsters[i].partsID, WWAConsts.ATR_ENERGY);
            const str = this._wwa.getObjectAttributeById(monsters[i].partsID, WWAConsts.ATR_STRENGTH);
            const def = this._wwa.getObjectAttributeById(monsters[i].partsID, WWAConsts.ATR_DEFENCE);
            const enemyStatus = new Status(eng, str, def, 0);
            const result = estimate(playerStatus, monsters[i]);
            this._edes[i].setResult(imgPos, enemyStatus, result);

            this._edes[i].show();

        }
    }

    public show() {
        this._element.style.display = "block";
    }

    public hide() {
        this._element.style.display = "none";
    }
}

export interface EstimatedBattleResult {
  noSettled?: boolean,
  isOverMaxTurn?: boolean,
  cannotDamageMonster?: boolean,
  estimatedDamage: number
}

/** 戦闘結果予測で「長期戦が予想されます」と判定するターン数 (プレイヤー・敵の攻撃を 1 ターンずつ数える) */
const ESTIMATE_MAX_TURN_LENGTH = 20000;

// 戦闘結果を予測します。プレイヤーの生命力は考慮されない点に注意してください。
export function estimateBattleResult(
    playerStatus: Status,
    monster: Monster,
    calcPlayerTurnResult: (playerStatus: Status, monster: Monster) => BattleTurnResult,
    calcEnemyTurnResult: (monster: Monster, playerStatus: Status) => BattleTurnResult,
    usingDefaultDamageFunction: boolean
 ): EstimatedBattleResult {
    return runToCompletion(estimateBattleResultIterator(
        playerStatus, monster, calcPlayerTurnResult, calcEnemyTurnResult, usingDefaultDamageFunction
    ));
}

/** 中断・再開可能な計算 (1 ステップごとに yield し、最後に結果を return する) */
export type EstimationIterator<T> = Generator<void, T, void>;

/**
 * 中断・再開可能な計算を最後まで同期的に実行して結果を返します。
 */
export function runToCompletion<T>(iterator: EstimationIterator<T>): T {
    let step = iterator.next();
    while (!step.done) {
        step = iterator.next();
    }
    return step.value;
}

/**
 * estimateBattleResult の中断・再開可能版。1 ターン (プレイヤーと敵の攻撃 1 回ずつ) ごとに yield します。
 */
export function* estimateBattleResultIterator(
    playerStatus: Status,
    monster: Monster,
    calcPlayerTurnResult: (playerStatus: Status, monster: Monster) => BattleTurnResult,
    calcEnemyTurnResult: (monster: Monster, playerStatus: Status) => BattleTurnResult,
    usingDefaultDamageFunction: boolean
): EstimationIterator<EstimatedBattleResult> {
    const clonedMonster = monster.clone();
    const clonedPlayerStatus = playerStatus.clone();

    let estimatedDamage = 0;
    let turnLength = 0;
    let noDamageTurnLength = 0;
    const playerEnergyBeforeBattle = playerStatus.energy;

    // デフォルトダメージ関数を使っている場合の攻撃無効判定
    // プレイヤーが敵にダメージを与えられない場合は、攻撃無効と判定する。
    // 以下の 2 パターンが含まれる。
    // 1. 一方的に敵からプレイヤーにダメージが入り、プレイヤー生命力が 0 になってしまう場合
    // 2. 敵もプレイヤーにダメージを与えられず、戦闘が開始できない場合（システムメッセージ CANNOT_DAMAGE_MONSTER が出る）
    //
    // 注) カスタムダメージ関数を使っている場合は、1ターン目の結果でダメージ量の予測ができないため、攻撃無効判定はせずに必ずシミュレーションを行う。
    if (
        usingDefaultDamageFunction &&
        clonedPlayerStatus.strength <= clonedMonster.status.defence 
    ) {
        return { cannotDamageMonster: true, estimatedDamage: 0 }
    }

    // FIXME: プレイヤー生命力などのステータスが計算式に入っている場合に正しく戦闘結果予測が動作しない
    // 生命力をシミュレーションする環境構築が必要
    // 根本的には、ダメージ関数については参照できる変数などのシンボルに制約を入れることになりそう
    while (1) {
        if (turnLength > 0) {
            yield;
        }
        turnLength++;
        const playerTurnResult = calcPlayerTurnResult(clonedPlayerStatus, clonedMonster);
        clonedMonster.status.energy -= playerTurnResult.damage;

        if (playerTurnResult.damage === 0) {
            noDamageTurnLength++;
        } else {
            noDamageTurnLength = 0;
        }
        if (clonedMonster.status.energy <= 0) {
            return { estimatedDamage };
        } else if (noDamageTurnLength > WWAConsts.FIGHT_DRAW_TURN || playerTurnResult.aborted)  {
            // プレイヤー生命力が負になってもダメージシミュレーションは継続するため、中断が呼ばれた時にプレイヤーがゲームオーバーなら勝負がついているので注意
            // ただし、戦闘開始前にプレイヤー生命力が 0 (以下) だった場合は、初手で中断を食らってもゲームオーバー判定にならないので勝負がつかない判定となる
            return { noSettled: (playerEnergyBeforeBattle <= 0 || clonedPlayerStatus.energy > 0) && clonedMonster.status.energy > 0, estimatedDamage }
        } else if (turnLength > ESTIMATE_MAX_TURN_LENGTH) {
            return { isOverMaxTurn: true, estimatedDamage: 0 };
        }
        turnLength++;
        const enemyTurnResult = calcEnemyTurnResult(clonedMonster, clonedPlayerStatus);
        const damageEnemyToPlayer = Math.max(enemyTurnResult.damage, 0)
        if (damageEnemyToPlayer === 0) {
            noDamageTurnLength++;
        } else {
            noDamageTurnLength = 0;
        }
        estimatedDamage += damageEnemyToPlayer;
        clonedPlayerStatus.energy = Math.max(clonedPlayerStatus.energy - damageEnemyToPlayer, 0);
        if (noDamageTurnLength > WWAConsts.FIGHT_DRAW_TURN || enemyTurnResult.aborted)  {
            return { noSettled: (playerEnergyBeforeBattle <= 0 || clonedPlayerStatus.energy > 0) && clonedMonster.status.energy > 0, estimatedDamage }
        } else if (turnLength > ESTIMATE_MAX_TURN_LENGTH) {
            return { isOverMaxTurn: true, estimatedDamage: 0 };
        }
    }
}

export interface EstimatedDamageLabel {
    text: string;
    /** 描画色 (CSS カラー文字列) */
    color: string;
}

export const EstimatedDamageColor = {
    /** ダメージなし (D <= 0) */
    NO_DAMAGE: "#11FF11",
    /** D < HP / 3 */
    LOW: "#FFFFFF",
    /** HP / 3 <= D < HP * 2 / 3 */
    MIDDLE: "#FFFF00",
    /** HP * 2 / 3 <= D < HP */
    HIGH: "#FF9933",
    /** D >= HP, または攻撃無効・勝負がつかない・長期戦 */
    LETHAL: "#FF2222",
} as const;

/**
 * マップ上に描画する予測ダメージのラベルを生成します。
 * 攻撃無効・勝負がつかない・長期戦の場合は "???" となります。
 * @param result 戦闘結果予測
 * @param playerEnergy 現在のプレイヤー生命力
 */
export function formatEstimatedDamageLabel(result: EstimatedBattleResult, playerEnergy: number): EstimatedDamageLabel {
    if (result.cannotDamageMonster || result.isOverMaxTurn || result.noSettled) {
        return { text: "???", color: EstimatedDamageColor.LETHAL };
    }
    const damage = result.estimatedDamage;
    return { text: formatEstimatedDamageValue(damage), color: getEstimatedDamageColor(damage, playerEnergy) };
}

/** SI 接頭辞表記に切り替えるダメージ量の下限 */
const SI_PREFIX_THRESHOLD = 100000;
const SI_PREFIXES = ["", "k", "M", "G", "T", "P"] as const;

/**
 * 予測ダメージ量を描画用の文字列にします。
 * 10万以上の場合は SI 接頭辞 (k, M, G, ...) を使い、小数点以下を切り上げて表記します。
 * 例: 100000 → "100k", 123456 → "124k", 999999 → "1M", 1000000 → "1M", 1000001 → "2M"
 * Number.MAX_SAFE_INTEGER までの整数で正確に計算できます。
 */
export function formatEstimatedDamageValue(damage: number): string {
    if (damage < SI_PREFIX_THRESHOLD) {
        return String(damage);
    }
    const value = Math.ceil(damage);
    // 1 以上となる最大の接頭辞を選ぶ
    let prefixIndex = 0;
    while (prefixIndex < SI_PREFIXES.length - 1 && value >= 1000 ** (prefixIndex + 1)) {
        prefixIndex++;
    }
    let scaled = ceilDiv(value, 1000 ** prefixIndex);
    // 切り上げで 1000 に達した場合は次の接頭辞に繰り上げる (例: 999999 → 1000k → 1M)
    if (scaled >= 1000 && prefixIndex < SI_PREFIXES.length - 1) {
        prefixIndex++;
        scaled = ceilDiv(value, 1000 ** prefixIndex);
    }
    return scaled + SI_PREFIXES[prefixIndex];
}

/**
 * 正の整数同士の除算を切り上げで行います。
 * 浮動小数点の丸めで商がずれる場合があるため、剰余を整数演算で求めて補正します。
 */
function ceilDiv(dividend: number, divisor: number): number {
    let quotient = Math.floor(dividend / divisor);
    let remainder = dividend - quotient * divisor;
    if (remainder < 0) {
        quotient--;
        remainder += divisor;
    } else if (remainder >= divisor) {
        quotient++;
        remainder -= divisor;
    }
    return remainder > 0 ? quotient + 1 : quotient;
}

/**
 * 予測ダメージ量とプレイヤー生命力から描画色を決定します。
 * 浮動小数点誤差を避けるため、HP / 3 などとの比較は両辺に 3 を掛けて行います。
 */
function getEstimatedDamageColor(damage: number, playerEnergy: number): string {
    if (damage <= 0) {
        return EstimatedDamageColor.NO_DAMAGE;
    } else if (damage >= playerEnergy) {
        return EstimatedDamageColor.LETHAL;
    } else if (damage * 3 < playerEnergy) {
        return EstimatedDamageColor.LOW;
    } else if (damage * 3 < playerEnergy * 2) {
        return EstimatedDamageColor.MIDDLE;
    }
    return EstimatedDamageColor.HIGH;
}

/**
 * 戦闘結果予測のキャッシュ (LRU)。
 * プレイヤーとモンスターのステータス (生命力・攻撃力・防御力) が同じなら予測結果も同じとみなします。
 *
 * 注) WWA Script のダメージ計算関数 (CALC_PLAYER_TO_ENEMY_DAMAGE, CALC_ENEMY_TO_PLAYER_DAMAGE) は
 * ゲームプレイ中に書き換わらないため、ステータスのみをキーにしています。
 * ダメージ計算関数がステータス以外 (変数など) を参照している場合はキャッシュ結果が古くなりますが、
 * そのような場合はそもそも正しい戦闘予測ができないため考慮しません。
 */
export class EstimatedBattleResultCache<T = EstimatedBattleResult> {
    private _entries = new Map<string, T>();

    public constructor(private readonly _maxSize: number = 1000) {}

    public get size(): number {
        return this._entries.size;
    }

    /**
     * キャッシュから予測結果を取得し、なければ calculate で計算してキャッシュします。
     */
    public getOrCalculate(
        playerStatus: Status,
        enemyStatus: Status,
        calculate: () => T
    ): T {
        const cached = this.get(playerStatus, enemyStatus);
        if (cached !== undefined) {
            return cached;
        }
        const result = calculate();
        this.set(playerStatus, enemyStatus, result);
        return result;
    }

    /**
     * キャッシュから予測結果を取得します。なければ undefined を返します。
     */
    public get(playerStatus: Status, enemyStatus: Status): T | undefined {
        const key = EstimatedBattleResultCache.makeKey(playerStatus, enemyStatus);
        const cached = this._entries.get(key);
        if (cached !== undefined) {
            // 最近使ったものとして末尾に移動
            this._entries.delete(key);
            this._entries.set(key, cached);
        }
        return cached;
    }

    /**
     * 予測結果をキャッシュします。
     */
    public set(playerStatus: Status, enemyStatus: Status, value: T): void {
        const key = EstimatedBattleResultCache.makeKey(playerStatus, enemyStatus);
        this._entries.delete(key);
        if (this._entries.size >= this._maxSize) {
            // Map は挿入順を保持するため、先頭が最も長く使われていないエントリ
            const oldestKey = this._entries.keys().next().value;
            if (oldestKey !== undefined) {
                this._entries.delete(oldestKey);
            }
        }
        this._entries.set(key, value);
    }

    public clear(): void {
        this._entries.clear();
    }

    public static makeKey(playerStatus: Status, enemyStatus: Status): string {
        return [
            playerStatus.energy, playerStatus.strength, playerStatus.defence,
            enemyStatus.energy, enemyStatus.strength, enemyStatus.defence,
        ].join(",");
    }
}

/**
 * 予測結果が数値として表示できる (攻撃無効・勝負がつかない・長期戦のいずれでもない) かどうか
 */
function isSettledEstimate(result: EstimatedBattleResult): boolean {
    return !(result.cannotDamageMonster || result.isOverMaxTurn || result.noSettled);
}

/**
 * 予測結果 after が before より改善しているかどうか。
 * 「???」から数値になった場合、または予測ダメージが減った場合に改善とみなします。
 */
function isImprovedEstimate(before: EstimatedBattleResult, after: EstimatedBattleResult): boolean {
    if (!isSettledEstimate(after)) {
        return false;
    }
    if (!isSettledEstimate(before)) {
        return true;
    }
    return after.estimatedDamage < before.estimatedDamage;
}

/**
 * プレイヤーの攻撃力をいくつ上げると予測結果が改善する (予測ダメージが減る、または「???」でなくなる) かを求めます。
 * 改善の余地がない場合 (予測ダメージが既に 0、または攻撃力をいくら上げても改善しない場合) は 0 を返します。
 *
 * デフォルトのダメージ計算式の場合は計算式で求めます。
 * カスタムダメージ関数の場合は「攻撃力を上げても予測ダメージは増えない」と仮定し、指数探索 + 二分探索で求めます。
 *
 * @param playerStatus プレイヤーのステータス
 * @param enemyStatus モンスターのステータス
 * @param estimate 指定したプレイヤーステータスで戦闘結果を予測する関数
 * @param usingDefaultDamageFunction デフォルトのダメージ計算式を使っているか
 */
export function estimateRequiredStrengthIncrease(
    playerStatus: Status,
    enemyStatus: Status,
    estimate: (playerStatus: Status) => EstimatedBattleResult,
    usingDefaultDamageFunction: boolean
): number {
    return runToCompletion(estimateRequiredStrengthIncreaseIterator(
        playerStatus,
        enemyStatus,
        function* (status: Status) { return estimate(status); },
        usingDefaultDamageFunction
    ));
}

/**
 * estimateRequiredStrengthIncrease の中断・再開可能版。
 * estimate も中断・再開可能な計算として受け取り、その途中経過をそのまま yield します。
 */
export function* estimateRequiredStrengthIncreaseIterator(
    playerStatus: Status,
    enemyStatus: Status,
    estimate: (playerStatus: Status) => EstimationIterator<EstimatedBattleResult>,
    usingDefaultDamageFunction: boolean
): EstimationIterator<number> {
    if (usingDefaultDamageFunction) {
        return estimateRequiredStrengthIncreaseByDefaultFormula(playerStatus, enemyStatus);
    }
    const current = yield* estimate(playerStatus);
    if (isSettledEstimate(current) && current.estimatedDamage <= 0) {
        return 0;
    }
    const isImprovedBy = function* (increase: number): EstimationIterator<boolean> {
        const status = playerStatus.clone();
        status.strength += increase;
        return isImprovedEstimate(current, yield* estimate(status));
    };
    const maxIncrease = Number.MAX_SAFE_INTEGER - Math.max(playerStatus.strength, 0);
    // 指数探索: 改善する増加量の上限を見つける
    let ng = 0;
    let ok = 1;
    while (!(yield* isImprovedBy(ok))) {
        if (ok >= maxIncrease) {
            return 0;
        }
        ng = ok;
        ok = Math.min(ok * 2, maxIncrease);
    }
    // 二分探索: ng では改善せず、ok では改善する
    while (ok - ng > 1) {
        const mid = ng + Math.floor((ok - ng) / 2);
        if (yield* isImprovedBy(mid)) {
            ok = mid;
        } else {
            ng = mid;
        }
    }
    return ok;
}

/**
 * デフォルトのダメージ計算式 (攻撃側攻撃力 - 防御側防御力) における戦闘結果予測。
 * estimateBattleResult のシミュレーションと同じ結果を、ターン数によらず O(1) で計算します。
 *
 * - プレイヤーの攻撃力 <= 敵の防御力 の場合は攻撃無効
 * - 1 回の与ダメージ a、倒すまでの攻撃回数 n = ceil(敵生命力 / a) (最低 1 回)
 * - プレイヤーの n 回目の攻撃で倒すまでに敵は n - 1 回攻撃するので、予測ダメージ = (n - 1) * max(敵攻撃力 - プレイヤー防御力, 0)
 * - n が「長期戦」の上限を超える場合は長期戦
 * - プレイヤーの攻撃は毎ターン必ず通るため、「勝負がつかない」にはならない
 */
export function estimateBattleResultByDefaultFormula(playerStatus: Status, enemyStatus: Status): EstimatedBattleResult {
    const damageToEnemy = playerStatus.strength - enemyStatus.defence;
    if (damageToEnemy <= 0) {
        return { cannotDamageMonster: true, estimatedDamage: 0 };
    }
    const playerAttackCount = Math.max(ceilDiv(Math.max(enemyStatus.energy, 0), damageToEnemy), 1);
    if (playerAttackCount > MAX_PLAYER_ATTACK_COUNT_TO_SETTLE) {
        return { isOverMaxTurn: true, estimatedDamage: 0 };
    }
    const damageToPlayer = Math.max(enemyStatus.strength - playerStatus.defence, 0);
    return { estimatedDamage: (playerAttackCount - 1) * damageToPlayer };
}

/**
 * 「長期戦」にならずに倒せる最大の攻撃回数。
 * プレイヤーの n 回目の攻撃で倒す場合、シミュレーション上のターン数は 2n - 1 (敵の攻撃は n - 1 回) となる。
 */
const MAX_PLAYER_ATTACK_COUNT_TO_SETTLE = Math.floor(ESTIMATE_MAX_TURN_LENGTH / 2) + 1;

/**
 * デフォルトのダメージ計算式 (攻撃側攻撃力 - 防御側防御力) における、予測結果を改善するのに必要な攻撃力の増加量。
 * estimateBattleResult のシミュレーションと同じ結果になるように計算します。
 */
export function estimateRequiredStrengthIncreaseByDefaultFormula(playerStatus: Status, enemyStatus: Status): number {
    const enemyEnergy = enemyStatus.energy;
    const damageToEnemy = playerStatus.strength - enemyStatus.defence;
    // 「長期戦」にならないために必要な、1 回あたりの最小ダメージ
    const minDamageToSettle = Math.max(ceilDiv(Math.max(enemyEnergy, 0), MAX_PLAYER_ATTACK_COUNT_TO_SETTLE), 1);

    if (damageToEnemy < minDamageToSettle) {
        // 攻撃無効、または長期戦 (???) → 数値で予測できるようになるまで上げる
        return minDamageToSettle - damageToEnemy;
    }
    const damageToPlayer = Math.max(enemyStatus.strength - playerStatus.defence, 0);
    const playerAttackCount = Math.max(ceilDiv(Math.max(enemyEnergy, 0), damageToEnemy), 1);
    if (damageToPlayer === 0 || playerAttackCount <= 1) {
        // 予測ダメージが既に 0
        return 0;
    }
    // 攻撃回数を 1 回減らすのに必要な 1 回あたりのダメージ
    const requiredDamageToEnemy = ceilDiv(enemyEnergy, playerAttackCount - 1);
    return requiredDamageToEnemy - damageToEnemy;
}

/**
 * 攻撃力の増加量を描画用の文字列にします。
 * 改善の余地がない場合 (0) は "0"、それ以外は "5" や "100k" のように表記します。
 */
export function formatStrengthIncrease(increase: number): string {
    if (increase <= 0) {
        return "0";
    }
    return formatEstimatedDamageValue(increase);
}

export interface EstimationJobStats {
    /** 計算に使った時間の合計 (ms) */
    busyMs: number;
    /** 計算に要したフレーム数 */
    frames: number;
    /** 実行したステップ数 */
    steps: number;
}

interface EstimationJob {
    iterator: EstimationIterator<unknown>;
    onComplete: (value: unknown, stats: EstimationJobStats) => void;
    stats: EstimationJobStats;
}

/**
 * 中断・再開可能な計算 (ジョブ) を、1 フレームあたりの時間予算の範囲で少しずつ進めるスケジューラ。
 *
 * 使い方 (毎フレーム):
 * 1. beginFrame() を呼ぶ
 * 2. 必要な計算を request() で要求する (同じキーのジョブは 1 つにまとめられる)
 * 3. run() で時間予算の範囲でジョブを進める。そのフレームで要求されなかったジョブは破棄される
 */
export class EstimationJobScheduler {
    private _jobs = new Map<string, EstimationJob>();
    private _requestedKeys = new Set<string>();

    public constructor(private readonly _now: () => number = () => performance.now()) {}

    /** 実行待ちのジョブ数 */
    public get pendingJobCount(): number {
        return this._jobs.size;
    }

    public beginFrame(): void {
        this._requestedKeys.clear();
    }

    /**
     * 計算を要求します。同じキーのジョブが既にあれば、新たには作りません。
     * @param key ジョブを識別するキー
     * @param createIterator ジョブを新たに作る場合に呼ばれる、計算を生成する関数
     * @param onComplete 計算が完了したときに呼ばれる関数
     */
    public request<T>(
        key: string,
        createIterator: () => EstimationIterator<T>,
        onComplete: (value: T, stats: EstimationJobStats) => void
    ): void {
        this._requestedKeys.add(key);
        if (this._jobs.has(key)) {
            return;
        }
        this._jobs.set(key, {
            iterator: createIterator(),
            onComplete: onComplete as (value: unknown, stats: EstimationJobStats) => void,
            stats: { busyMs: 0, frames: 0, steps: 0 }
        });
    }

    /**
     * 時間予算の範囲でジョブを要求順に進めます。
     * そのフレームで要求されなかったジョブは、もう不要になったものとして破棄します。
     * @param budgetMs 1 フレームあたりの時間予算 (ms)
     */
    public run(budgetMs: number): void {
        for (const key of Array.from(this._jobs.keys())) {
            if (!this._requestedKeys.has(key)) {
                this._jobs.get(key)?.iterator.return(undefined);
                this._jobs.delete(key);
            }
        }
        const frameStart = this._now();
        for (const [key, job] of Array.from(this._jobs.entries())) {
            const jobStart = this._now();
            if (jobStart - frameStart >= budgetMs) {
                return;
            }
            job.stats.frames++;
            let now = jobStart;
            let step = job.iterator.next();
            job.stats.steps++;
            while (!step.done) {
                now = this._now();
                if (now - frameStart >= budgetMs) {
                    break;
                }
                step = job.iterator.next();
                job.stats.steps++;
            }
            job.stats.busyMs += (step.done ? this._now() : now) - jobStart;
            if (step.done) {
                this._jobs.delete(key);
                job.onComplete(step.value, job.stats);
            } else {
                return;
            }
        }
    }

    /** すべてのジョブを破棄します。 */
    public clear(): void {
        for (const job of this._jobs.values()) {
            job.iterator.return(undefined);
        }
        this._jobs.clear();
        this._requestedKeys.clear();
    }
}
