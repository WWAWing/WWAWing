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

// 戦闘結果を予測します。プレイヤーの生命力は考慮されない点に注意してください。
export function estimateBattleResult(
    playerStatus: Status,
    monster: Monster,
    calcPlayerTurnResult: (playerStatus: Status, monster: Monster) => BattleTurnResult,
    calcEnemyTurnResult: (monster: Monster, playerStatus: Status) => BattleTurnResult,
    usingDefaultDamageFunction: boolean
 ): EstimatedBattleResult {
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
        } else if (turnLength > 20000) {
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
        } else if (turnLength > 20000) {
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
export class EstimatedBattleResultCache {
    private _entries = new Map<string, EstimatedBattleResult>();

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
        calculate: () => EstimatedBattleResult
    ): EstimatedBattleResult {
        const key = EstimatedBattleResultCache.makeKey(playerStatus, enemyStatus);
        const cached = this._entries.get(key);
        if (cached !== undefined) {
            // 最近使ったものとして末尾に移動
            this._entries.delete(key);
            this._entries.set(key, cached);
            return cached;
        }
        const result = calculate();
        if (this._entries.size >= this._maxSize) {
            // Map は挿入順を保持するため、先頭が最も長く使われていないエントリ
            const oldestKey = this._entries.keys().next().value;
            if (oldestKey !== undefined) {
                this._entries.delete(oldestKey);
            }
        }
        this._entries.set(key, result);
        return result;
    }

    public clear(): void {
        this._entries.clear();
    }

    private static makeKey(playerStatus: Status, enemyStatus: Status): string {
        return [
            playerStatus.energy, playerStatus.strength, playerStatus.defence,
            enemyStatus.energy, enemyStatus.strength, enemyStatus.defence,
        ].join(",");
    }
}
