import { convertMapToObject, isPrimitive } from "@wwawing/util";
import { SystemMessage } from "@wwawing/common-interface";
import { BattleEstimateParameters, Coord, Direction, Face, MacroStatusIndex, PartsType, Position, WWAConsts, speedList, MacroImgFrameIndex } from "../wwa_data";
import { WWA } from "../wwa_main";
import { getItem, isValidPlayerDirection } from "../wwa_util";
import * as Wwa from "./wwa";
import { isLowerThanEpsilon, PARTS_TYPE_LIST } from "./utils";
import { evalLengthFunction } from "./functions/length";
import { getPlayerCoordPx, getPlayerCoordPy } from "./symbols";
import { PageAdditionalItem, GameOver } from "./typedef";

const operatorOperationMap: {
  [ KEY in "=" | "+=" | "-=" | "*=" | "/=" ]: (currentValue: number, value: number) => number
} = Object.freeze({
  "=": (_, value) => value,
  "+=": (currentValue, value) => currentValue + value,
  "-=": (currentValue, value) => currentValue - value,
  "*=": (currentValue, value) => currentValue * value,
  "/=": (currentValue, value) => currentValue / value
});


export class EvalCalcWwaNodeGenerator {
  wwa: WWA;
  /** for文上限回数 */
  loop_limit: number;

  state: {
    /** パーツから呼び出した場合ならオブジェクトあり，さもなくば undefined */
    readonly triggerParts?: {
      /** パーツ番号 */
      id?: number,
      /** パーツ種類 */
      type?: PartsType,
      /** 呼び出したパーツの座標 */
      position?: Coord,
    }
    /** アイテム取得時の計算ならオブジェクトあり, さもなくば undefined. */
    readonly earnedItem?: {
      /** 使用・取得したアイテムのID */
      partsId?: number,
      /** 使用・取得したアイテムの位置 */
      itemPos1To12?: number
    }
    /** 戦闘ダメージのための計算ならオブジェクトあり, さもなくば undefined */
    readonly battleDamageCalculation?: {
      /** 計算結果に中断が含まれている */
      aborted?: boolean;
      /**
       * 戦闘予測用パラメータ.
       * 値が設定されている場合、 処理中に HP, AT_TOTAL, DF_TOTAL, GD, ENEMY_HP, ENEMY_AT, ENEMY_DF, ENEMY_GD を読む時はこの値を使用します。
       * なお、戦闘予測中にHPを書き換えた場合は、実際のプレイヤーの生命力が書き換わるので注意してください。
       * undefined の場合は実際の戦闘です。
       */
      estimatingParams?: BattleEstimateParameters;
    }
    /** メッセージの各ページに追加装飾 (FACE 関数のイメージなど) を蓄えておく関数． */
    messagePageAdditionalQueue: PageAdditionalItem[];
  }

  constructor(wwa: WWA) {
    this.wwa = wwa;
    /** 初期処理上限を10万回にする */
    this.loop_limit = 100000;
    this.state = {
      messagePageAdditionalQueue: [],
    };
  }

  public setTriggerParts(partsId: number, partsType: PartsType, position: Coord) {
    this.state = { ...this.state, triggerParts: { id: partsId, type: partsType, position } };
  }

  public clearTemporaryState() {
    this.state = { ...this.state, triggerParts: undefined, messagePageAdditionalQueue: [] };
  }

  /**
   * Item関連のReadOnly値をセットする
   * @param item_id 使用・取得したITEMのID
   * @param item_pos 使用・取得したITEMのID [1,12]
   */
  public setEarnedItem(partsId: number, itemPos1To12: number) {
    this.state = { ...this.state, earnedItem: { partsId, itemPos1To12 } };
  }

  public clearEarnedItem() {
    this.state = { ...this.state, earnedItem: undefined };
  }

  public setBattleDamageCalculationMode(estimatingParams: BattleEstimateParameters) {
    this.state = { ...this.state, battleDamageCalculation: { estimatingParams } }
  }

  public clearBattleDamageCalculationMode() {
    this.state = { ...this.state, battleDamageCalculation: undefined }
  }

  public evalWwaNodes(nodes: Wwa.WWANode[]) {
    try {
      // BlockStatement で囲ってそれを実行
      return this.evalWwaNodeInternal({ type: "BlockStatement", value: nodes });
    } catch (e) {
      if (e instanceof GameOver) {
        return { isGameOver: true, value: e.value };
      }
      throw e;
    }
  }

  public evalWwaNode(node: Wwa.WWANode): { isGameOver: boolean, value: any } {
    try {
      return { isGameOver: false, value: this.evalWwaNodeInternal(node) };
    } catch (e) {
      if (e instanceof GameOver) {
        return { isGameOver: true, value: e.value };
      }
      throw e;
    }
  }

  private evalWwaNodeInternal(node: Wwa.WWANode) {
    if(node.type === "BlockStatement" && Array.isArray(node.value) && node.value.length === 0 ) {
      return;
    }
    try {
      const evalNode = new EvalCalcWwaNode(this);
      return evalNode.evalWwaNode(node);
    } catch (caughtThing) {
      if (caughtThing instanceof ReturnedInformation) {
        return caughtThing.value;
      } else if (caughtThing instanceof ExitInformation) {
        switch(caughtThing.reason) {
          case "ABORT_BATTLE":
          case "EXIT":
            return caughtThing.value;
          case "GAME_OVER":
            throw new GameOver(caughtThing.value);
          default:
            throw new TypeError("ExitInformationのreasonが不正です: "+ (caughtThing.reason satisfies never));
        }
      } else {
        throw caughtThing;
      }
    }
  }

  public addPageAdditionalItem(item: PageAdditionalItem) {
    this.state.messagePageAdditionalQueue.push(item);
  }

  public pickPageAdditionalQueue(): PageAdditionalItem[] {
    const items = [...this.state.messagePageAdditionalQueue];
    this.state.messagePageAdditionalQueue = [];
    return items;
  }

  public updateLoopLimit(limit: number) {
    this.loop_limit = limit;
  }
}


// UNDONE: boolean 値の取り扱い方法については未定

export class EvalCalcWwaNode {
  generator: EvalCalcWwaNodeGenerator;
  /** ループ処理で使用するフラグ */
  private for_id: {
    i: number,
    j: number,
    k: number,
    LP: number[],
    loopCount: number,
    /** break/continue管理フラグ */
    break_flag: boolean;
    continue_flag: boolean;
    sort_a?: { value: unknown };
    sort_b?: { value: unknown };
  }

  constructor(generator: EvalCalcWwaNodeGenerator) {
    this.generator = generator;
    this.for_id = {
      i: null,
      j: null,
      k: null,
      LP: [],
      loopCount: 0,
      break_flag: false,
      continue_flag: false,
      sort_a: null,
      sort_b: null,
    }
  }

  public evalWwaNodes(nodes: Wwa.WWANode[]) {
    let result: any /* HACK */ = undefined;
    nodes.forEach((node) => {
      result = this.evalWwaNode(node)
    });
    return result;
  }
  
  public evalWwaNode(node: Wwa.WWANode) {
    /** break/continueフラグが立っていたら処理しない */
    if(this.for_id.break_flag || this.for_id.continue_flag) {
      return;
    }
    switch (node.type) {
      case "UnaryOperation":
        return this.evalUnaryOperation(node);
      case "BinaryOperation":
        return this.evalBinaryOperation(node);
      case "Symbol":
        return this.evalSymbol(node);
      case "ArrayOrObject1D":
        return this.evalArrayOrObject1D(node);
      case "ArrayOrObject2D":
        return this.evalArrayOrObject2D(node);
      case "ArrayOrObject3DPlus":
        return this.evalArrayOrObject3DPlus(node);
      case "Literal":
        return this.evalLiteral(node);
      case "UserVariableAssignment":
        return this.evalSetUserVariable(node);
      case "SpecialParameterAssignment":
        return this.evalSetSpecialParameter(node);
      case "Random":
        return this.evalRandom(node);
      case "Msg":
        return this.evalMessage(node);
      case "ItemAssignment":
        return this.itemAssignment(node);
      case "IfStatement":
        return this.ifStatement(node);
      case "BlockStatement":
        return this.blockStatement(node);
      case "PartsAssignment":
        return this.partsAssignment(node);
      case "ForStatement":
        return this.forStateMent(node);
      case "SystemDefinedFunctionCall":
        return this.evalSystemDefinedFunctionCall(node);
      case "UserDefinedFunctionCall":
        return this.evalUserDefinedFunctionCall(node);
      case "UserDefinedFunction":
        // 関数定義は何も実行しません
        return;
      case "Break":
        return this.breakStatement(node);
      case "Return":
        throw new ReturnedInformation(this.returnStatement(node));
      case "Continue":
        return this.contunueStatment(node);
      case "UpdateExpression":
        return this.updateExpression(node);
      case "LogicalExpression":
        return this.logicalExpression(node);
      case "TemplateLiteral":
        return this.convertTemplateLiteral(node);
      case "ConditionalExpression":
        return this.convertConditionalExpression(node);
      case "Property":
        return this.property(node);
      case "ObjectExpression":
        return this.objectExpression(node);
      case "ArrayExpression":
        return this.arrayExpression(node);
      case "LoopPointerAssignment":
        return this.convertLoopPointerExpression(node);
      default:
        console.log(node);
        throw new Error("未定義または未実装のノードです");
    }
  }

  private wrapCallFunction<N extends Wwa.WWANode, RV>(node: N, callFunction: (node: N) => RV): RV {
    try {
      return callFunction(node);
    } catch (caughtThing) {
      if (caughtThing instanceof ReturnedInformation) {
        // return で関数が強制終了した場合のケア
        return caughtThing.value;
      } else {
        // 一般エラー (ExitInformationも含む)
        throw caughtThing;
      }
    }    
  }

  /** ユーザー定義関数の呼び出し */
  evalUserDefinedFunctionCall(node: Wwa.UserDefinedFunctionCall) {
    const func = this.generator.wwa.getUserScript(node.functionName);
    if(func === null) {
      throw new Error(`未定義の関数が呼び出されました: ${node.functionName}`);
    }
    const functionResult = this.wrapCallFunction(func, func => this.evalWwaNode(func));
    const indecies = node.indecies?.map((x) => this.evalWwaNode(x)) ?? [];
    return indecies.reduce((prev, current) => getItem(prev, current), functionResult);
  }

  /** i++ などが実行された時の処理. 現在後置インクリメントのみ対応しています. */
  updateExpression(node: Wwa.UpdateExpression) {
    if (node.argument.type !== "ArrayOrObject1D" && node.argument.type !== "ArrayOrObject2D" && node.argument.type !== "Symbol") {
      throw new Error(`node.argument.typeが インクリメント/デクリメントできる対象ではありません。: ${node.argument.type}`);
    }
    const update = (value: number) => {
      switch(node.operator) {
        case '++':
          return value + 1;
        case '--':
          return value - 1;
        default:
          throw new Error("想定外のOperatorが渡されました :"+node.operator);
      }
    }
    const value = this.evalWwaNode(node.argument);
    const updatedValue = update(value);
    const valueLiteral = { type: "Literal", value: updatedValue } as const;

    switch(node.argument.type) {
      case "ArrayOrObject1D": {
        if (node.argument.name ==="v") {
          this.evalSetUserVariable({
            type: "UserVariableAssignment",
            index: [node.argument.indecies[0]],
            value: valueLiteral
          })
        } else if (node.argument.name === "ITEM") {
          this.itemAssignment({
            type: "ItemAssignment",
            itemBoxPosition1to12: node.argument.indecies[0],
            value: valueLiteral
          })
         } else if (node.argument.name === "LP") {
          this.convertLoopPointerExpression({
            type: "LoopPointerAssignment",
            index: node.argument.indecies[0],
            value: valueLiteral,
            operator: "="
          })
        } else {
          throw new Error(`このリテラルはインクリメント/デクリメントできません: ${node.argument.type}`)
        }
        break;
      }
      case "ArrayOrObject2D": {
        const params = {
          type: "PartsAssignment",
          destinationX: node.argument.indecies[0],
          destinationY: node.argument.indecies[1],
          value: valueLiteral,
          operator: "="
        } as const satisfies Partial<Wwa.PartsAssignment>;
        if(node.argument.name === "m") {
          this.partsAssignment({ ...params, partsKind: "map" });
        } else if(node.argument.name === "o") {
          this.partsAssignment({ ...params, partsKind: "object" });
        } else {
          throw new Error(`このリテラルはインクリメント/デクリメントできません: ${node.argument.type}`)
        }
        break;
      }
      case "Symbol": {
        const SpecialParameterAssignment: Wwa.SpecialParameterAssignment = {
          type: "SpecialParameterAssignment",
          // @ts-expect-error 型解決する
          kind: node.argument.name,
          value: valueLiteral,
        };
        this.evalSetSpecialParameter(SpecialParameterAssignment);
        break;
      }
    }
    return value; // 今実装されているのは後置インクリメントなので更新前の値を返す
  }

  /** && や || などの論理式が来た時の対応 */
  logicalExpression(node: Wwa.LogicalExpression) {
    const left = this.evalWwaNode(node.left);
    const right = this.evalWwaNode(node.right);
    switch(node.operator) {
      case '||':
        return (left || right);
      case '&&':
        return (left && right);
      default:
        throw new Error("存在しない論理式です!: "+node.operator);
    }
  }

  /** テンプレートリテラル構文の解析をする */
  convertTemplateLiteral(node: Wwa.TemplateLiteral) {
    const expressions = node.expressions.map((exp) => {
      return this.evalWwaNode(exp);
    })
    const quasis = node.quasis.map((q: Wwa.TemplateElement) => {
      return q.value.cooked;
    })
    let return_string = "";
    quasis.forEach((q, id) => {
      return_string += q;
      if(expressions[id] !== undefined) {
        return_string += expressions[id];
      }
    });
    return return_string;
  }

  /** Continue文を処理する */
  contunueStatment(node: Wwa.Continue) {
    // TODO: node.labelを活用したい
    this.for_id.continue_flag = true;
  }

  /** break文を処理する */
  breakStatement(node: Wwa.Break) {
    // TODO: node.labelを活用したい
    /** Breakフラグを立てる */
    this.for_id.break_flag = true;
  }

  // return文を処理する。 ここでは値を返すだけ。
  returnStatement(node: Wwa.Return) {
    return this.evalWwaNode(node.argument);
  }

  /** for(i=0; i<10; i=i+1) のようなFor文を処理する */
  forStateMent(node: Wwa.ForStatement) {
    const init: Wwa.SpecialParameterAssignment | Wwa.LoopPointerAssignment = <Wwa.SpecialParameterAssignment|Wwa.LoopPointerAssignment>node.init;

    /** for文初期化時に呼ばれる関数 */
    const initStatment = () => {
      if('kind' in init) {
        /** 初期化チェックを行う */
        switch(init.kind) {
          case 'i':
            if(this.for_id.i !== null) {
              throw new Error("iの値が既に外側のforループで使われています。");
            }
            break;
          case 'j':
            if(this.for_id.j !== null) {
              throw new Error("jの値が既に外側のforループで使われています。");
            }
            break;
          case 'k':
            if(this.for_id.k !== null) {
              throw new Error("kの値が既に外側のforループで使われています。");
            }
            break;
          default:
            console.log(node)
            throw new Error("予想外の変数がfor文内で使用されました :"+init.kind);
        }
      }
      else {
        switch (init.type) {
          case 'LoopPointerAssignment':
            const LPIndex = Number(this.evalWwaNode(init.index));
            if(Number.isNaN(LPIndex)) {
              throw new Error(`LPのIndex値はNumberでないといけません。: ${LPIndex}`)
            }
            if(this.for_id.LP[LPIndex] !== null && this.for_id.LP[LPIndex] !== undefined) {
              throw new Error(`LP[${LPIndex}]の値が既に外側のforループで使われています。`);
            }
            break;
          default:
            console.log(node)
            throw new Error("予想外の1次元配列がfor文内で使用されました :"+init);
        }
      }
      /** 添字の初期化処理を実施する */
      this.evalWwaNode(node.init);
    }

    /** for文処理の繰り返し部分 */
    for(initStatment(); this.evalWwaNode(node.test); this.evalWwaNode(node.update)) {
      this.for_id.loopCount++;
      if(this.for_id.loopCount > this.generator.loop_limit) {
        throw new Error("処理回数が多すぎます！\n上限値は LOOPLIMIT で変えられます。")
      }
      /** breakフラグが立っていたらそれ以降は処理しない */
      if(this.for_id.break_flag) {
        break;
      }
      if(!this.evalWwaNode(node.test)) {
        break;
      }
      this.evalWwaNodes(node.body);
      /** continueフラグを解除する */
      this.for_id.continue_flag = false;
    }
    /** for文処理の繰り返し部分ここまで */

    /** for文終了後に呼ばれる処理 */
    this.for_id.break_flag = false;
    if('kind' in init) {
      switch(init.kind) {
        case 'i':
          this.for_id.i = null;
          break;
        case 'j':
          this.for_id.j = null;
          break;
        case 'k':
          this.for_id.k = null;
          break;
      }
    }
    else {
      switch (init.type) {
        case 'LoopPointerAssignment':
          const LPIndex = Number(this.evalWwaNode(init.index));
          this.for_id.LP[LPIndex] = null;
          break;
      }
    }
  }

  /**
   * 関数実行時に引数が不足しているかチェックする
   * ※ 現在のところユーザー定義関数に引数を定義できないため、システム定義関数のみ対応しています。
   * @param length 
   * @param node 
   */
  private _checkArgsLength(length: number, node: Wwa.SystemDefinedFunctionCall) {
    if(node.value.length < length) {
      throw new Error(`関数 ${node.functionName} の引数が不足しています！`);
    }
  }
  
  /** システム定義関数を実行する */
  evalSystemDefinedFunctionCall(node: Wwa.SystemDefinedFunctionCall) {
    const functionResult = this.wrapCallFunction(node, node => this.evalSystemDefinedFunctionCallInner(node));
    const indecies = node.indecies?.map((x) => this.evalWwaNode(x)) ?? [];
    return indecies.reduce((prev, current) => getItem(prev, current), functionResult);
  }

  /** システム定義関数を実行する (内部) */
  private evalSystemDefinedFunctionCallInner(node: Wwa.SystemDefinedFunctionCall) {
    const game_status = this.generator.wwa.getGameStatus();
    switch(node.functionName) {
      case "JUMPGATE": {
        const x = this.evalWwaNode(node.value[0]);
        const y = this.evalWwaNode(node.value[1]);
        const dir = node.value[2] ? this.evalWwaNode(node.value[2]) : Direction.NO_DIRECTION;
        if (isNaN(x) || isNaN(y)) {
          throw new Error(`飛び先の値が数値になっていません。 x=${x} / y=${y}`);
        }
        const convertedDir = EvalCalcWwaNode.convertDirection(dir);
        if (!isValidPlayerDirection(convertedDir)) {
            // NOTE: convertedDir ではなく入力された値をエラーメッセージにしてわかりやすくする 
            throw new TypeError("この値の向きにプレイヤーを向けることはできません" + dir);
        }
        this.generator.wwa.forcedJumpGate(x, y, convertedDir);
        return undefined;
      }
      case "MUSIC":
      case "SOUND": {
        this._checkArgsLength(1, node);
        const soundValue = this.evalWwaNode(node.value[0]);
        const loopPlaying = node.value[1]? this.evalWwaNode(node.value[1]): undefined; // 指定がない場合かつBGMの場合はループ再生の対象となるので undefinedを渡す。
        const bgmDelayDurationMs = node.value[2]? this.evalWwaNode(node.value[2]): false;
        this.generator.wwa.playSound(soundValue, {
          loopPlaying,
          bgmDelayDurationMs: bgmDelayDurationMs >= 0 ? bgmDelayDurationMs : undefined
        });
        return soundValue;
      }
      case "BGM_STOP":
      case "STOP_BGM": {
        this.generator.wwa.stopBgm();
        return undefined;
      }
      case "GET_BGM": {
        return this.generator.wwa.getBgmId();
      }
      case "SOUND_STOP":
      case "STOP_SOUND": {
        this._checkArgsLength(1, node);
        const soundValue = this.evalWwaNode(node.value[0]);
        this.generator.wwa.stopSound(soundValue, { includeBgm: true });
        return soundValue;
      }
      case "STOP_SOUNDS":
      case "ALL_SOUND_STOP":
      case "STOP_ALL_SOUND": {
        const option = node.value.length > 0 ? this.evalWwaNode(node.value[0]) : new Map();
        if (!(option instanceof Map)) {
          throw new Error("STOP_ALL_SOUND の引数はオブジェクトで指定してください。");
        }
        const includeBgm = option?.get("includeBgm") ?? true;
        this.generator.wwa.stopAllSound({ includeBgm: Boolean(includeBgm) });
        return undefined;
      }
      case "SAVE": {
        this._checkArgsLength(1, node);
        // SAVEは引数を一つだけ取る
        const saveNumber = Boolean(this.evalWwaNode(node.value[0]));
        this.generator.wwa.disableSave(saveNumber);
        return saveNumber;
      }
      case "LOG": {
        this._checkArgsLength(1, node);
        // 指定した引数の文字列をログ出力する
        const value = this.evalWwaNode(node.value[0]);
        console.log ( value instanceof Map ? convertMapToObject(value) : value);
        return undefined;
      }
      case "ABLE_CHANGE_SPEED": {
        this._checkArgsLength(1, node);
        const isAbleChangeSpeed = Boolean(this.evalWwaNode(node.value[0]));
        this.generator.wwa.speedChangeJudge(isAbleChangeSpeed);
        return isAbleChangeSpeed;
      }
      case "SET_SPEED": {
        this._checkArgsLength(1, node);
        const gameSpeedValue = Number(this.evalWwaNode(node.value[0]));
        this.generator.wwa.setPlayerSpeedIndex(gameSpeedValue);
        return undefined;
      }
      case "CHANGE_GAMEOVER_POS": {
        this._checkArgsLength(2, node);
        const gameover_pos = {
          x: Number(this.evalWwaNode(node.value[0])),
          y: Number(this.evalWwaNode(node.value[1]))
        }
        if(gameover_pos.x < 0 || gameover_pos.x >= this.generator.wwa.getMapWidth() || gameover_pos.y < 0 || gameover_pos.y > this.generator.wwa.getMapWidth()) {
          throw new Error("マップの範囲外が指定されています!");
        }
        this.generator.wwa.setGameOverPosition(new Coord(gameover_pos.x, gameover_pos.y));
        return undefined;
      }
      case "DEL_PLAYER": {
        this._checkArgsLength(1, node);
        const isDelPlayer = Boolean(this.evalWwaNode(node.value[0]));
        this.generator.wwa.setDelPlayer(isDelPlayer);
        return undefined;
      }
      case "RESTART_GAME": {
        this.generator.wwa.restartGame();
        return undefined;
      }
      case "URL_JUMPGATE":
        throw new Error("URL_JUMPGATE 関数は調整中のためご利用になれません");
      case "HIDE_STATUS": {
        this._checkArgsLength(2, node);
        const target = Number(this.evalWwaNode(node.value[0]));
        const isHide = Boolean(this.evalWwaNode(node.value[1]));
        this.generator.wwa.hideStatus(target, isHide);
        return undefined;
      }
      case "PARTS": {
        this._checkArgsLength(2, node);
        const srcID = Number(this.evalWwaNode(node.value[0]));
        const destID = Number(this.evalWwaNode(node.value[1]));
        let partsType = node.value[2]? Number(this.evalWwaNode(node.value[2])): 0;
        let onlyThisSight = node.value[3]? Boolean(this.evalWwaNode(node.value[3])): false;
        if(srcID < 0 || destID < 0 ) {
          throw new Error("パーツ番号が不正です");
        }
        else if(!PARTS_TYPE_LIST.includes(partsType)) {
          throw new Error("パーツ種別が不明です");
        }
        // TODO: パーツ番号が最大値を超えていないかチェックする
        this.generator.wwa.replaceParts(srcID, destID, partsType, onlyThisSight);
        return undefined;
      }
      case "FACE": {
        this._checkArgsLength(6, node);
        const destPosX = Number(this.evalWwaNode(node.value[0]));
        const destPosY = Number(this.evalWwaNode(node.value[1]));
        const srcPosX = Number(this.evalWwaNode(node.value[2]));
        const srcPosY = Number(this.evalWwaNode(node.value[3]));
        const srcWidth = Number(this.evalWwaNode(node.value[4]));
        const srcHeight = Number(this.evalWwaNode(node.value[5]));
        if (
          destPosX < 0 || destPosY < 0 ||
          srcPosX < 0 || srcPosY < 0 ||
          srcWidth < 0 || srcHeight < 0
        ) {
          throw new Error("各引数は0以上の整数でなければなりません。");
        }
        // <p> 区切りごとに処理タイミングが分けられているマクロ文と違い、 WWA Script はその区切りが無いため、この場で実行するとコード内のすべての FACE のイメージが表示されてしまう
        // 一度 EvalCalcWwaNodeGenerator のステートで実行する処理をキープしておいて、メッセージ表示のタイミングで実行するようにしている
        this.generator.addPageAdditionalItem({
          type: "face",
          data: {
            face: new Face(
              new Coord(destPosX, destPosY),
              new Coord(srcPosX, srcPosY),
              new Coord(srcWidth, srcHeight)
            )
          }
        });
        return undefined;
      }
      case "EFFECT": {
        // ex) EFFECT(6, 9, 15)
        this._checkArgsLength(1, node);
        const waitTime = Number(this.evalWwaNode(node.value[0]));
        if (waitTime < 0) {
            throw new Error("待ち時間は0以上の整数でなければなりません。");
        }
        if (waitTime === 0) {
            this.generator.wwa.stopEffect();
            return;
        }
        const coords: Coord[] = [];
        for(let i = 1; i < node.value.length; i+=2) {
          const cropX = Number(this.evalWwaNode(node.value[i]));
          if(cropX < 0) {
            throw new Error("画像のパーツ座標指定は0以上の整数でなければなりません。");
          }
          if(i+1 === node.value.length) {
            throw new Error("画像のパーツ座標指定で、Y座標が指定されていません。");
          }
          const cropY = Number(this.evalWwaNode(node.value[i+1]));
          if (cropY < 0) {
            throw new Error("画像のパーツ座標指定は0以上の整数でなければなりません。");
          }
          coords.push(new Coord(cropX, cropY));
        }
        this.generator.wwa.setEffect(waitTime, coords);
        return undefined;
      }
      case "CHANGE_PLAYER_IMAGE":
      case "CHANGE_PLAYER_IMG": {
        this._checkArgsLength(2, node);
        const x = Number(this.evalWwaNode(node.value[0]));
        const y = Number(this.evalWwaNode(node.value[1]));
        const coord = new Coord(x, y);
        this.generator.wwa.setPlayerImgCoord(coord);
        return undefined;
      }
      case "HAS_ITEM": {
        this._checkArgsLength(1, node);
        const targetItemID = Number(this.evalWwaNode(node.value[0]));
        const hasIem = game_status.itemBox.includes(targetItemID);
        return hasIem;
      }
      case "REMOVE_ITEM": {
        this._checkArgsLength(1, node);
        const targetItemID = Number(this.evalWwaNode(node.value[0]));
        const isRemoveAll = node.value[1] ? this.evalWwaNode(node.value[1]) === 1 : false;
        let removedItemNum = 0;
        for (let idx = 0; idx < game_status.itemBox.length; idx++) {
          if (targetItemID === game_status.itemBox[idx]) {
            this.generator.wwa.setPlayerGetItem(idx + 1, 0);
            removedItemNum++;
            if (!isRemoveAll) {
              return removedItemNum;
            }
          }
        }
        return removedItemNum;
      }
      case "MOVE": {
          this._checkArgsLength(1, node);
          const direction = Number(this.evalWwaNode(node.value[0]))
          if(direction <= 0 || direction > 9) {
            throw Error("MOVEの移動先は2/4/6/8で指定してください！")
          }
          this.generator.wwa.movePlayer(direction);
          this.generator.wwa.movePlayer(direction);
          return 0;
      }
      case "PARTS_MOVE": {
        // TODO CALL_PUSH 系イベントやデバッグコンソールからメッセージなしで実行するとプレイヤーが動かない限りパーツも動かない
        this._checkArgsLength(1, node);
        const moveNum = Number(this.evalWwaNode(node.value[0]));
        this.generator.wwa.setMoveMacroWaitingToPlayer(moveNum);
        return 0;
      }
      case "IS_PLAYER_WAITING_MESSAGE": {
        return this.generator.wwa.isPlayerWaitingMessage();
      }
      case "IS_MANUAL_PAUSE":
      case "IS_PLAYER_WAITING_ENTER": {
        return this.generator.wwa.isManualPause();
      }
      case "GET_UNIXTIME":
        return Math.floor(new Date().getTime()/1000);
      case "GET_DATE_YEAR":
        return (new Date()).getFullYear();
      case "GET_DATE_MONTH":
        return (new Date()).getMonth()+1;
      case "GET_DATE_DAY":
        return (new Date()).getDate();
      case "GET_DATE_HOUR":
        return (new Date()).getHours();
      case "GET_DATE_MINUTES":
        return (new Date()).getMinutes();
      case "GET_DATE_SECONDS":
        return (new Date()).getSeconds();
      case "GET_DATE_MILLISECONDS":
        return (new Date()).getMilliseconds();
      case "GET_DATE_WEEKDAY":
        return (new Date()).getDay();
      case "GET_DATE_WEEKDAY_JA":
        return Intl.DateTimeFormat("ja-JP", { weekday: "short" }).format(new Date());
      case "GET_DATE_WEEKDAY_JA_LONG":
        return Intl.DateTimeFormat("ja-JP", { weekday: "long" }).format(new Date());
      case "GET_DATE_WEEKDAY_EN":
        return Intl.DateTimeFormat("en-US", { weekday: "short" }).format(new Date());
      case "GET_DATE_WEEKDAY_EN_LONG":
        return Intl.DateTimeFormat("en-US", { weekday: "long" }).format(new Date());
      /** ユーザー定義名前付き変数をconsole.log出力する */
      case "SHOW_USER_DEF_VAR":
        {
          console.log(this.generator.wwa.getAllUserNameVar());
          return undefined;
        }
      /** システムメッセージを変更する */
      case "CHANGE_SYSMSG": {
        this._checkArgsLength(1, node);
        const rawTarget = this.evalWwaNode(node.value[0]);
        const message =  node.value.length >= 2 ? this.evalWwaNode(node.value[1]) : undefined;
        const target = this.resolveSystemMessageKeyFromMacroArg(rawTarget);
        if (!target) {
          throw new Error("このIDのシステムメッセージは未定義です。");
        }
        if (
          typeof message === "number" ||
          typeof message === "string" ||
          typeof message === "boolean"
         ) {
          this.generator.wwa.overwriteSystemMessage(target, String(message));
        } else if (typeof message === "undefined" || message === null) {
          this.generator.wwa.overwriteSystemMessage(target, undefined);
        } else {
          throw new Error("この値は文字列に変換できないため、システムメッセージを表示できません。");
        }
        break;
      }
      case "PICTURE": {
        this._checkArgsLength(1, node);
        const layerNumber = Number(this.evalWwaNode(node.value[0]));
        const propertyDefinition = node.value.length >= 2 ? this.evalWwaNode(node.value[1]) : undefined;
        if (propertyDefinition === undefined) {
          this.generator.wwa.deletePictureRegistry(layerNumber);
          return;
        }
        if (propertyDefinition instanceof Map) {
          this.generator.wwa.setPictureRegistryFromObject(layerNumber, convertMapToObject(propertyDefinition));
        } else if (typeof propertyDefinition === "string") {
          // TODO パーツ座標は本来なら実行元パーツの座標にすべきだが、イベント関数では判別できない。
          this.generator.wwa.setPictureRegistryFromRawText(layerNumber, propertyDefinition);
        } else {
          throw new Error("ピクチャのプロパティ定義は文字列あるいはオブジェクトである必要があります。")
        }
        break;
      }
      case "PICTURE_FROM_PARTS": {
        this._checkArgsLength(2, node);
        const layerNumber = Number(this.evalWwaNode(node.value[0]));
        const propertyPartsNumber = Number(this.evalWwaNode(node.value[1]));
        if (propertyPartsNumber === 0) {
          this.generator.wwa.deletePictureRegistry(layerNumber);
          return;
        }
        const propertyPartsType = node.value.length >= 3 ? Number(this.evalWwaNode(node.value[2])) : PartsType.OBJECT;
        if (!PARTS_TYPE_LIST.includes(propertyPartsType)) {
          throw new Error("パーツ種別が不明です");
        }
        const gameStatus = this.generator.wwa.getGameStatus();
        // 実行元パーツ座標はプレイヤーの座標として評価する
        this.generator.wwa.setPictureRegistry(layerNumber, propertyPartsNumber, propertyPartsType, gameStatus.playerCoord);
        break;
      }
      case "CLEAR_ALL_PICTURES": {
        this.generator.wwa.clearAllPictures();
        break;
      }
      case "HAS_PICTURE": {
        this._checkArgsLength(1, node);
        const layerNumber = Number(this.evalWwaNode(node.value[0]));
        // TODO もしかしたら WWAPicture から呼び出したほうが正確？
        const hasPicture = game_status.wwaData.pictureRegistry.some((item) => item.layerNumber === layerNumber);
        return hasPicture;
      }
      case "DIV": {
        this._checkArgsLength(2, node);
        const dividend = Number(this.evalWwaNode(node.value[0]));
        const divisor = Number(this.evalWwaNode(node.value[1]));
        // "DIV" 関数は小数点以下の値も含める
        // 0 除算は Infinity を返すが、仕様通りの挙動
        return dividend / divisor;
      }
      case "FLOOR": {
        this._checkArgsLength(1, node);
        const value = Number(this.evalWwaNode(node.value[0]));
        return Math.floor(value);
      }
      case "CEIL": {
        this._checkArgsLength(1, node);
        const value = Number(this.evalWwaNode(node.value[0]));
        return Math.ceil(value);
      }
      case "ROUND": {
        this._checkArgsLength(1, node);
        const value = Number(this.evalWwaNode(node.value[0]));
        return Math.round(value);
      }
      /** 絶対値を返す関数 */
      case "ABS": {
        this._checkArgsLength(1, node);
        const value = Number(this.evalWwaNode(node.value[0]));
        return Math.abs(value);
      }
      case "POW": {
        this._checkArgsLength(2, node);
        const base = Number(this.evalWwaNode(node.value[0]));
        const exponent = Number(this.evalWwaNode(node.value[1]));
        return Math.pow(base, exponent);
      }
      case "SQRT": {
        this._checkArgsLength(1, node);
        const value = Number(this.evalWwaNode(node.value[0]));
        return Math.sqrt(value);
      }
      case "SIN": {
        this._checkArgsLength(1, node);
        const angle = Number(this.evalWwaNode(node.value[0]));
        const value = Math.sin(angle * Math.PI / 180.0);
        if (isLowerThanEpsilon(value)) {
          return 0;
        }
        return value;
      }
      case "COS": {
        this._checkArgsLength(1, node);
        const angle = Number(this.evalWwaNode(node.value[0]));
        const value = Math.cos(angle * Math.PI / 180.0);
        if (isLowerThanEpsilon(value)) {
          return 0;
        }
        return value;
      }
      case "TAN": {
        this._checkArgsLength(1, node);
        const angle = Number(this.evalWwaNode(node.value[0]));
        const value = Math.tan(angle * Math.PI / 180.0);
        if (isLowerThanEpsilon(value)) {
          return 0;
        }
        return value;
      }
      /** ゲームオーバー座標取得関数たち */
      case "GET_GAMEOVER_POS_X": {
        const pos = this.generator.wwa.getGemeOverPosition();
        return pos.x;
      }
      case "GET_GAMEOVER_POS_Y":{
        const pos = this.generator.wwa.getGemeOverPosition();
        return pos.y;
      }
      /** ダメージカスタマイズ関数中で、戦闘を即座に打ち切る その他の場合は何もしない*/
      case "ABORT_BATTLE": {
        if (this.generator.state.battleDamageCalculation) {
          this.generator.state.battleDamageCalculation.aborted = true;
        }
        throw new ExitInformation("ABORT_BATTLE");
      }
      case "EXIT": 
        throw new ExitInformation("EXIT", this.evalWwaNode(node.value[0]));
      case "GET_IMG_POS_X": {
        this._checkArgsLength(1, node);
        const parts_id = Number(this.evalWwaNode(node.value[0]));
        const parts_type_number = (node.value[1] !== undefined)?
          Number(this.evalWwaNode(node.value[1])):
          0;
        const parts_type = parts_type_number === 0? PartsType.OBJECT: PartsType.MAP;
        if(parts_type === PartsType.OBJECT) {
          const is_first_motion: boolean = (node.value[2] !== undefined)?
            Number(this.evalWwaNode(node.value[2])) === 0:
            true;
          // 物体パーツの情報を取得する
          const obj_info = this.generator.wwa.getObjectInfo(parts_id);
          const ims_pos = is_first_motion? obj_info[WWAConsts.ATR_X]: obj_info[WWAConsts.ATR_X2];
          return Math.floor(ims_pos / WWAConsts.CHIP_SIZE);
        }
        else if(parts_type === PartsType.MAP) {
          // 背景パーツの情報を取得する
          const map_info = this.generator.wwa.getMapInfo(parts_id);
          const ims_pos = map_info[WWAConsts.ATR_X];
          return Math.floor(ims_pos / WWAConsts.CHIP_SIZE);
        }
        throw new Error("GET_IMG_POS_X: 指定したIDのパーツのTypeが異常です。");
      }
      case "GET_IMG_POS_Y": {
        this._checkArgsLength(1, node);
        const parts_id = Number(this.evalWwaNode(node.value[0]));
        const parts_type_number = (node.value[1] !== undefined)?
          Number(this.evalWwaNode(node.value[1])):
          0;
        const parts_type = parts_type_number === 0? PartsType.OBJECT: PartsType.MAP;
        if(parts_type === PartsType.OBJECT) {
          const is_first_motion: boolean = (node.value[2] !== undefined)?
            Number(this.evalWwaNode(node.value[2])) === 0:
            true;
          // 物体パーツの情報を取得する
          const obj_info = this.generator.wwa.getObjectInfo(parts_id);
          const ims_pos = is_first_motion? obj_info[WWAConsts.ATR_Y]: obj_info[WWAConsts.ATR_Y2];
          return Math.floor(ims_pos / WWAConsts.CHIP_SIZE);
        }
        else if(parts_type === PartsType.MAP) {
          // 背景パーツの情報を取得する
          const map_info = this.generator.wwa.getMapInfo(parts_id);
          const ims_pos = map_info[WWAConsts.ATR_Y];
          return Math.floor(ims_pos / WWAConsts.CHIP_SIZE);
        }
        throw new Error("GET_IMG_POS_Y: 指定したIDのパーツのTypeが異常です。");
      }
      case "LENGTH": {
        this._checkArgsLength(1, node);
        const targetValue = this.evalWwaNode(node.value[0]);
        return evalLengthFunction(targetValue);
      }
      case "IS_NUMBER": {
        this._checkArgsLength(1, node);
        const value = this.evalWwaNode(node.value[0]);
        return typeof value === "number";
      }
      case "IS_NAN": {
        this._checkArgsLength(1, node);
        const value = this.evalWwaNode(node.value[0]);
        return isNaN(value);
      }
      case "CLONE": {
        this._checkArgsLength(1, node);
        const value = this.evalWwaNode(node.value[0]);
        if (typeof value === "symbol" || !isPrimitive(value) && !(value instanceof Map) && !Array.isArray(value)) {
          throw new TypeError("この値はクローンできません。");
        }
        try {
          return structuredClone(value);
        } catch (error) {
          console.error(error);
          throw new Error("クローン中にエラーが発生しました。");
        }
      }
      case "MANUAL_PAUSE":
      case "WAIT_ENTER": {
        const arg0 = node.value[0] ? this.evalWwaNode(node.value[0]) : undefined;
        const blockingCancelPauseByPlayer = arg0 === "__BLOCK";
        this.generator.wwa.manualPause({
          functionNames: {
            cancelPause: arg0 && !blockingCancelPauseByPlayer ? arg0 : "",
            up: node.value[1] ? this.evalWwaNode(node.value[1]) : "",
            down: node.value[2] ? this.evalWwaNode(node.value[2]) : "",
            right: node.value[3] ? this.evalWwaNode(node.value[3]) : "",
            left: node.value[4] ? this.evalWwaNode(node.value[4]) : ""
          },
          blockingCancelPauseByPlayer 
        });
        return;
      }
      case "CANCEL_MANUAL_PAUSE":
      case "CANCEL_WAIT_ENTER": {
        this.generator.wwa.cancelManualPause();
        return;
      }
      case "COLOR": {
        //本実装
        this._checkArgsLength(4, node);
        const type = Number(this.evalWwaNode(node.value[0]));
        const r = Number(this.evalWwaNode(node.value[1]));
        const g = Number(this.evalWwaNode(node.value[2]));
        const b = Number(this.evalWwaNode(node.value[3]));
        if (type < 0 || type > 5) {
          throw new Error("種別は0から5までです");
        }
        if (r < 0 || r > 255 ||
            g < 0 || g > 255 ||
            b < 0 || b > 255) {
          throw new Error("色が範囲外です");
        }
        this.generator.wwa.changeStyleRule(type, r, g, b);
        return;
      }
      case "EFFITEM": {
        this._checkArgsLength(1, node);
        const mode = Boolean(this.evalWwaNode(node.value[0]));
        this.generator.wwa.updateItemEffectEnabled(mode);
        return;
      }
      case "CHANGE_BOM_IMAGE":
      case "CHANGE_BOM_IMG": {
        this._checkArgsLength(2, node);
        const x = Number(this.evalWwaNode(node.value[0]));
        const y = Number(this.evalWwaNode(node.value[1]));
        if (x < 0 || y < 0) {
          throw new Error("座標は0以上の整数ではありません");
        }
        this.generator.wwa.setBattleEffectCoord(new Coord(x, y));
        return;
      }
      case "CHANGE_CLICK_IMAGE":
      case "CHANGE_CLICK_IMG": {
        this._checkArgsLength(2, node);
        const x = Number(this.evalWwaNode(node.value[0]));
        const y = Number(this.evalWwaNode(node.value[1]));
        if (x < 0 || y < 0) {
          throw new Error("引数が0以上の整数ではありません");
        }
        this.generator.wwa.setImgClick(new Coord(x, y));
        return;

      }
      case "CHANGE_FRAME_IMAGE":
      case "CHANGE_FRAME_IMG": {
        this._checkArgsLength(3, node);
        const type = Number(this.evalWwaNode(node.value[0]));
        const x = Number(this.evalWwaNode(node.value[1]));
        const y = Number(this.evalWwaNode(node.value[2]));
        if (x < 0 || y < 0) {
          throw new Error("座標は正でなければなりません。");
        }
        switch(type) {
          case MacroImgFrameIndex.ENERGY:
          case MacroImgFrameIndex.STRENGTH:
          case MacroImgFrameIndex.DEFENCE:
          case MacroImgFrameIndex.GOLD:
            this.generator.wwa.setStatusIconCoord(type, new Coord(x, y));
            break;
          case MacroImgFrameIndex.WIDE_CELL_ROW:
            this.generator.wwa.setWideCellCoord(new Coord(x, y));
            break;
          case MacroImgFrameIndex.ITEM_BG:
            this.generator.wwa.setItemboxBackgroundPosition({ x: x, y: y });
            break;
          case MacroImgFrameIndex.MAIN_FRAME:
            this.generator.wwa.setFrameCoord(new Coord(x, y));
            break;
          default:
            throw new Error("種別が不正です。");
        }
        return;
      }
      case "CHANGE_YESNO_IMAGE":
      case "CHANGE_YESNO_IMG": {
        this._checkArgsLength(2, node);
        const x = Number(this.evalWwaNode(node.value[0]));
        const y = Number(this.evalWwaNode(node.value[1])); 
        this.generator.wwa.setYesNoImgCoord(new Coord(x, y));
        return;
      }
      case "NO_GAMEOVER": {
        this._checkArgsLength(1, node);
        const isGameOverDisabled = this.evalWwaNode(node.value[0]);
        this.generator.wwa.setGameOverPolicy(isGameOverDisabled);
        return;
      }
      case "DEFAULT":{
        this._checkArgsLength(1, node);
        const defaultFlag = Boolean(this.evalWwaNode(node.value[0]));
        this.generator.wwa.setObjectNotCollapseOnPartsOnPlayer(defaultFlag);
        return;
      }
      case "DIR_MAP": {
        // 3つ目はオプションのため、2つだけチェックする
        this._checkArgsLength(2, node);
        const partsID = Number(this.evalWwaNode(node.value[0]));
        const dist = Number(this.evalWwaNode(node.value[1]));
        const partsType = node.value[2] !== undefined? Number(this.evalWwaNode(node.value[2])): PartsType.OBJECT; 
          if (partsID < 0) {
            throw new Error("パーツ番号が不正です");
          }
          if (partsType === PartsType.OBJECT) {
            if (partsID >= this.generator.wwa.getObjectPartsNum()) {
                throw new Error("パーツ番号が不正です");
            }
        } else {
            if (partsID >= this.generator.wwa.getMapPartsNum()) {
                throw new Error("パーツ番号が不正です");
            }
        }
        this.generator.wwa.appearPartsByDirection(dist, partsID, partsType);
        return;
      }
      case "CHANGE_SOUND_DECISION": {
        this._checkArgsLength(1, node);
        const decisionSound = this.evalWwaNode(node.value[0]);
        this.generator.wwa.setDecisionSound(decisionSound);
        return;
      }
      case "CHANGE_SOUND_ATTACK": {
        this._checkArgsLength(1, node);
        const attackSound = this.evalWwaNode(node.value[0]);
        this.generator.wwa.setAttackSound(attackSound);
        return;
      }
      case "SORT": {
        if (this.for_id.sort_a || this.for_id.sort_b) {
          throw new Error("SORT関数に与えた関数内でSORT関数を呼び出すことはできません。");
        }
        this._checkArgsLength(1, node);
        const targetValue = this.evalWwaNode(node.value[0]);
        const compareFunctionName = node.value[1] ? this.evalWwaNode(node.value[1]) : undefined;
        if (!Array.isArray(targetValue)) {
          throw new Error("SORT関数の引数は配列である必要があります。");
        }
        if (compareFunctionName !== undefined && typeof compareFunctionName !== "string") {
          throw new Error("SORT関数の比較関数名は文字列である必要があります。");
        }
        const compareFunction = this.generator.wwa.getUserScript(compareFunctionName);
        targetValue.sort((compareFunctionName ? (a, b) => {
          this.for_id.sort_a = { value: a };
          this.for_id.sort_b = { value: b };
          try {
            this.evalWwaNode(compareFunction);
          } catch (caught) {
            if (caught instanceof ReturnedInformation) {
              this.for_id.sort_a = undefined;
              this.for_id.sort_b = undefined;
              return caught.value;
            } else {
              throw caught;
            }
          }
          return undefined;
        } : undefined));
        return;
      }
      case "OPEN_QUICK_SAVE_WINDOW": {
        return this.generator.wwa.openQuickSaveWindow();
      }
      case "OPEN_QUICK_LOAD_WINDOW": {
        return this.generator.wwa.openQuickLoadWindow();
      }
      case "OPEN_RESTART_GAME_WINDOW": {
        return this.generator.wwa.openRestartGameWindow();
      }
      case "OPEN_GO_TO_WWA_WINDOW": {
        return this.generator.wwa.openGoToWwaWindow();
      }
      case "OPEN_BATTLE_REPORT_WINDOW": {
        return this.generator.wwa.openBattleReportWindow();
      }
      case "DISABLE_BATTLE_REPORT": {
        this._checkArgsLength(1, node);
        const disabled = Boolean(this.evalWwaNode(node.value[0]));
        this.generator.wwa.disableBattleEstimate(disabled);
        return;
      }
      case "PUSH": {
        this._checkArgsLength(2, node);
        const targetArray = this.evalWwaNode(node.value[0]);
        if (!Array.isArray(targetArray)) {
          throw new Error("PUSH関数の第一引数は配列である必要があります。");
        }
        return targetArray.push(this.evalWwaNode(node.value[1]));
      }
      case "POP": {
        this._checkArgsLength(1, node);
        const targetArray = this.evalWwaNode(node.value[0]);
        if (!Array.isArray(targetArray)) {
          throw new Error("POP関数の第一引数は配列である必要があります。");
        }
        return targetArray.pop();
      }
      case "SHIFT": {
        this._checkArgsLength(1, node);
        const targetArray = this.evalWwaNode(node.value[0]);
        if (!Array.isArray(targetArray)) {
          throw new Error("SHIFT関数の第一引数は配列である必要があります。");
        }
        return targetArray.shift();
      }
      case "UNSHIFT": {
        this._checkArgsLength(2, node);
        const targetArray = this.evalWwaNode(node.value[0]);
        if (!Array.isArray(targetArray)) {
          throw new Error("UNSHIFT関数の第一引数は配列である必要があります。");
        }
        return targetArray.unshift(this.evalWwaNode(node.value[1]));
      }
      case "ITEM_COUNT": {
        this._checkArgsLength(1, node);
        const targetItemID = Number(this.evalWwaNode(node.value[0]));
        if (targetItemID < 0) {
          throw new Error("アイテム番号が不正です");
        }
        return game_status.itemBox.filter((itemID) => itemID === targetItemID).length;
      }
      case "ITEM_COUNT_ALL": {
        return game_status.itemBox.filter((itemID) => itemID !== 0).length;
      }

      default:
        throw new Error("未定義の関数が指定されました: "+node.functionName);
    }
  }

  private static convertDirection(dir: unknown): Direction {
    switch (dir) {
      case 2:
      case "down":
        return Direction.DOWN;
      case 4:
      case "left":
        return Direction.LEFT;
      case 5:
      case undefined:
      case null:
        return Direction.NO_DIRECTION;
      case 6:
      case "right":
        return Direction.RIGHT;
      case 8:
      case "up":
        return Direction.UP;
      default:
        console.warn(`JUMPGATEの方向指定 ${String(dir)} が不正です`);
        return undefined;
    }
  }

  private resolveSystemMessageKeyFromMacroArg(target: any): SystemMessage.Key | undefined {
    if (typeof target === "string") {
      // メッセージコードとして解決しようとする
      return SystemMessage.stringIsKey(target) ? target : undefined;
    } else if (typeof target === "number") {
      return SystemMessage.findKeyByCode(target);
    } else {
      return undefined;
    }
  }


  /**
   * m[0][0] のようなObject/mapパーツを左辺値に代入する際の処理
   * 右辺値取得は evalArray2D で処理する
   **/
  partsAssignment(node: Wwa.PartsAssignment) {
    const gameStatus = this.generator.wwa.getGameStatus();
    const x = this.evalWwaNode(node.destinationX);
    const y = this.evalWwaNode(node.destinationY);
    if (typeof x !== "number" || typeof y !== "number") {
      throw new Error(`座標は数値で指定してください (${x}, ${y})`)
    }
    // 範囲外で例外を投げる用
    new Position(this.generator.wwa, x, y);

    const partsType = node.partsKind === "map"? PartsType.MAP: PartsType.OBJECT;
    const currentValue = this.resolveParts(partsType, x, y);
    const value = this.evalWwaNode(node.value);
    switch (node.operator) {
      case "=":
      case "+=":
      case "-=":
      case "*=":
      case "/=": {
        // | 0 で小数点以下無視
        const result = operatorOperationMap[node.operator](currentValue, value) | 0;
        if (result < 0) {
          throw new Error(`負値のパーツ番号 ${result} は代入できません`);
        }
        this.generator.wwa.appearPartsEval(gameStatus.playerCoord, `${x}`, `${y}`, result, partsType);
        break;
      }
      default:
        throw new Error(`演算子 ${node.operator} は partsAssignment では使えません`);
    }
  }

  private resolveParts(partsType: PartsType, x: number, y: number) {
    const gameStatus = this.generator.wwa.getGameStatus();
    switch(partsType) {
      case PartsType.MAP:
        return gameStatus.wwaData.map[y][x];
      case PartsType.OBJECT:
        return gameStatus.wwaData.mapObject[y][x];
      default:
        throw new Error("存在しないPartsTypeです", partsType);
    }
  }

  blockStatement(node: Wwa.BlockStatement) {
    return this.evalWwaNodes(node.value);
  }

  /** ifステートメントを実行する */
  ifStatement(node: Wwa.IfStatement) {
    const ifResult = this.evalWwaNode(node.test);
    if (ifResult) {
      // IFがTRUEの場合には以下を実行する
      return this.evalWwaNode(node.consequent);
    }
    // ELSEの場合には以下を実行する
    if (node.alternate) {
      return this.evalWwaNode(node.alternate);
    }
    return undefined;
  }

  /** 三項演算子を実行する */
  convertConditionalExpression(node: Wwa.ConditionalExpression) {
    const ifResult = this.evalWwaNode(node.test);
    const target = ifResult? node.consequent: node.alternate;
    const value = this.evalWwaNode(target)
    return value;
  }

  property(node: Wwa.Property) {
    // JavaScript のオブジェクト同様、文字列でないキーは文字列として解釈します。
    const key = this.evalWwaNode(node.key)
    if (!isPrimitive(key)) {
      throw new Error(`オブジェクトのキーはプリミティブ値でなければなりません。: ${key}`);
    }
    return [String(this.evalWwaNode(node.key)), this.evalWwaNode(node.value)];
  }

  objectExpression(node: Wwa.ObjectExpression) {
    const entries = node.properties.map((property) => this.evalWwaNode(property));
    return new Map(entries);
  }

  arrayExpression(node: Wwa.ArrayExpression) {
    return node.elements.map((element) => this.evalWwaNode(element));
  }
  /**  LP[0]を処理する */
  convertLoopPointerExpression(node: Wwa.LoopPointerAssignment) {
    const right = this.evalWwaNode(node.value);
    const index = this.evalWwaNode(node.index);
    switch(node.operator) {
      case "+=":
        this.for_id.LP[index] = right;
        break;
      case "-=":
        this.for_id.LP[index] = right;
        break;
      case "/=":
        this.for_id.LP[index] = right;
        break;
      case "*=":
        this.for_id.LP[index] = right;
        break;
      case "=":
      default:
        this.for_id.LP[index] = right;
        break;
    }
    return 0;
  }


  /**
   * 保持しているITEMを変更する
   * ITEM[0] に対する代入で、任意位置挿入ができます。
   * @param node 
   * @returns 
   */
  itemAssignment(node: Wwa.ItemAssignment) {
    const idx = this.evalWwaNode(node.itemBoxPosition1to12);
    if(typeof idx !== "number" || idx < 0 || idx > 12 ) {
      throw new Error("ITEMの添字に想定外の値が入っています。0以上12以下の添字を指定してください。: "+ idx);
    }
    const itemID = this.evalWwaNode(node.value);
    switch (node.operator) {
      case "=": {
        // | 0 で小数点以下無視
        this.generator.wwa.setPlayerGetItem(idx, itemID | 0);
        break;
      }
      case "+=":
      case "-=":
      case "*=":
      case "/=": {
        if (idx === 0) {
          throw new Error("複合代入では ITEM[0] への操作はできません")
        }
        const currentItemId = this.generator.wwa.getGameStatus().itemBox[idx - 1] ;
        // | 0 で小数点以下無視
        const result = operatorOperationMap[node.operator](currentItemId, itemID) | 0;
        if (result < 0) {
          throw new Error(`負値のパーツ番号 ${result} は代入できません`);
        }
        this.generator.wwa.setPlayerGetItem(idx, result);
        break;
      }
      default:
        throw new Error(`演算子 ${node.operator} は itemAssignment では使えません`);
    }

    return undefined;
  }

  evalMessage(node: Wwa.Msg) {
    const value = this.evalWwaNode(node.value);
    const additionalItems = this.generator.pickPageAdditionalQueue();
    this.generator.wwa.handleMsgFunction({ message: String(value), additionalItems });
    return undefined;
  }

  evalRandom(node: Wwa.Random) {
    const maxRandValue = this.evalWwaNode(node.value);
    return Math.floor(Math.random()*maxRandValue);
  }

  evalSetSpecialParameter(node: Wwa.SpecialParameterAssignment) {
    const right = this.evalWwaNode(node.value);
    if(!this.generator.wwa || isNaN(right)) {
      return right;
    }
    const currentValue = this.evalSymbol({
      type: "Symbol",
      name: node.kind
    })
    if(Array.isArray(currentValue)) {
      throw new Error(`配列Objectに対して直接代入は出来ません: ${currentValue}`)
    }
    const targetValue = (()=>{
      switch(node.operator) {
        case "+=":
          return currentValue + right;
        case "-=":
          if (typeof currentValue !== "number" || typeof right !== "number") {
            console.warn(`${node.kind} に数値以外の減算をすることはできません、` );
            return NaN;
          }
          return currentValue - right;
        case "*=":
          if (typeof currentValue !== "number" || typeof right !== "number") {
            console.warn(`${node.kind} に数値以外の乗算をすることはできません、` );
            return NaN;
          }
          return currentValue * right;
        case "/=":
          if (typeof currentValue !== "number" || typeof right !== "number") {
            console.warn(`${node.kind} に数値以外の除算をすることはできません、` );
            return NaN;
          }
          return currentValue / right;
        case "=":
        default:
          return right;
      }
    })()
    switch(node.kind) {
      case 'PX':
        this.generator.wwa.jumpSpecifiedXPos(targetValue);
        return targetValue;
      case 'PY':
        this.generator.wwa.jumpSpecifiedYPos(targetValue);
        return targetValue;
      case 'AT':
        this.generator.wwa.setPlayerStatus(MacroStatusIndex.STRENGTH, targetValue, true);
        return targetValue;
      case 'DF':
        this.generator.wwa.setPlayerStatus(MacroStatusIndex.DEFENCE, targetValue, true);
        return targetValue;
      case 'GD':
        this.generator.wwa.setPlayerStatus(MacroStatusIndex.GOLD, targetValue, true);
        return targetValue;
      case 'HP': {
        const { isGameOver } = this.generator.wwa.setPlayerStatus(MacroStatusIndex.ENERGY, targetValue, true);
        if (isGameOver) {
          throw new ExitInformation("GAME_OVER");
        }
        return targetValue;
      }
      case 'HPMAX':
        this.generator.wwa.setPlayerEnergyMax(targetValue);
        return targetValue;
      /** for文用; 左辺値iに値を代入する場合: ex) i=i+2 */
      case 'i':
        this.for_id.i = this.evalWwaNode(node.value);
        return this.for_id.i;
      case 'j':
        this.for_id.j = this.evalWwaNode(node.value);
        return this.for_id.j;
      case 'k':
        this.for_id.k = this.evalWwaNode(node.value);
        return this.for_id.k;
      case 'LOOPLIMIT': {
        const loopLimit = this.evalWwaNode(node.value);
        this.generator.updateLoopLimit(loopLimit);
        return loopLimit;
      }
      case 'STEP': {
        const step = this.evalWwaNode(node.value);
        this.generator.wwa.setPlayerStatus(MacroStatusIndex.MOVES, step, true);
        return step;
      }
      case 'PDIR': {
        const pdir = this.evalWwaNode(node.value);
        this.generator.wwa.setPlayerDirection(pdir);
        return pdir;
      }
      default:
        // HACK: 他の箇所を見ると Error を投げるのが望ましそうだが、互換性のために console.error するだけにする
        console.error("未実装の要素です: "+node.kind);
        return undefined;
    }
  }

  evalSetUserVariable(node: Wwa.UserVariableAssignment) {
    if(node.index.length > 1) {
      const right = this.evalWwaNode(node.value);
      const userVarIndexes = node.index.map((x) => this.evalWwaNode(x));
      this.generator.wwa.setUserVarIndecies(userVarIndexes, right, node.operator);
      return;
    }
    else {
      // TODO: 互換性保持の暫定措置
      const right = this.evalWwaNode(node.value);
      if(!this.generator.wwa) {
        return right;
      }
      // TODO: 後で直す
      const userVarIndex = this.evalWwaNode(node.index[0]);
      this.generator.wwa.setUserVar(userVarIndex, right, node.operator);
      return right;
    }
  }

  evalUnaryOperation(node: Wwa.UnaryOperation) {
    switch(node.operator) {
      case "+":
        return this.evalWwaNode(node.argument);
      case "-":
        return - this.evalWwaNode(node.argument);
      case "!":
        return !this.evalWwaNode(node.argument);
      default:
          throw new Error("存在しない単項演算子です");
    }
  }

  evalBinaryOperation(node: Wwa.BinaryOperation) {
    const left = this.evalWwaNode(node.left);
    const right = this.evalWwaNode(node.right);
    switch(node.operator) {
      case "+":
        return left + right;
      case "-":
        return left - right;
      case "*":
        return left * right;
      case "/":
        return right === 0 ? 0 : Math.floor(left / right);
      case "%":
        return right === 0 ? 0 :left % right;
      case ">":
        return left > right;
      case ">=":
        return left >= right;
      case "<":
        return left < right;
      case "<=":
        return left <= right;
      case "==":
        return left == right;
      case "!=":
        return left != right;
      default:
        throw new Error("存在しない単項演算子です");
    }
  }

  evalSymbol(node: Wwa.Symbol) {
    // getGameStatus() はアイテムボックスのコピーなどを含み重いため、必要になったときだけ取得する。
    // (戦闘予測のダメージ関数のように、シンボル評価が大量に呼ばれるケースでのボトルネック対策)
    let cachedGameStatus: ReturnType<WWA["getGameStatus"]> | undefined;
    const getGameStatus = () => cachedGameStatus ??= this.generator.wwa.getGameStatus();
    const enemyStatus = this.generator.wwa.getEnemyStatus();
    switch(node.name) {
      case "X":
        return this.generator.state.triggerParts?.position.x ?? getGameStatus().playerCoord.x;
      case "Y":
        return this.generator.state.triggerParts?.position.y ?? getGameStatus().playerCoord.y;
      case "ID":
        return this.generator.state.triggerParts?.id ?? -1;
      case "TYPE":
        return this.generator.state.triggerParts?.type ?? -1;
      case "PX":
        return getGameStatus().playerCoord.x;
      case "PY":
        return getGameStatus().playerCoord.y;
      case "CX":
        return getGameStatus().cameraCoord.x;
      case "CY":
        return getGameStatus().cameraCoord.y;
      case "AT":
        return getGameStatus().bareStatus.strength;
      case "AT_TOTAL":
        // 戦闘予測の場合は戦闘予測用ステータスで計算       
        return this.generator.state.battleDamageCalculation?.estimatingParams?.playerStatus.strength ?? getGameStatus().totalStatus.strength;
      case "AT_ITEMS":
        return getGameStatus().itemStatus.strength;
      case "DF":
        return getGameStatus().bareStatus.defence;
      case "DF_TOTAL":
        // 戦闘予測の場合は戦闘予測用ステータスで計算       
        return this.generator.state.battleDamageCalculation?.estimatingParams?.playerStatus.defence ?? getGameStatus().totalStatus.defence;
      case "DF_ITEMS":
        return getGameStatus().itemStatus.defence;
      case "GD":      
        // 戦闘予測の場合は戦闘予測用ステータスで計算       
        return this.generator.state.battleDamageCalculation?.estimatingParams?.playerStatus.gold ?? getGameStatus().totalStatus.gold;
      case "HP":
        // 戦闘予測の場合は戦闘予測用ステータスで計算
        return this.generator.state.battleDamageCalculation?.estimatingParams?.playerStatus.energy ?? getGameStatus().totalStatus.energy;
      case "HPMAX":
        return getGameStatus().energyMax;
      case "STEP":
        return getGameStatus().moveCount;
      case "TIME":
        return getGameStatus().playTime;
      case "PDIR":
        return getGameStatus().playerDirection
      /** for文用（暫定） */
      case 'i':
        return this.for_id.i;
      case 'j':
        return this.for_id.j;
      case 'k':
        return this.for_id.k;
      case 'LOOPLIMIT':
        return this.generator.loop_limit;
      case 'ITEM_ID':
        return this.generator.state.earnedItem?.partsId ?? -1;
      case 'ITEM_POS':
        return this.generator.state.earnedItem?.itemPos1To12 ?? -1;
      case 'ENEMY_HP':
        // 戦闘予測の場合は戦闘予測用HPで計算       
        return this.generator.state.battleDamageCalculation?.estimatingParams?.enemyStatus.energy ?? (typeof enemyStatus === 'number'? -1 : enemyStatus.energy);
      case 'ENEMY_AT':
        // 戦闘予測の場合は戦闘予測用HPで計算       
        return this.generator.state.battleDamageCalculation?.estimatingParams?.enemyStatus.strength ?? (typeof enemyStatus === 'number'? -1 : enemyStatus.strength);
      case 'ENEMY_DF':
        // 戦闘予測の場合は戦闘予測用HPで計算       
        return this.generator.state.battleDamageCalculation?.estimatingParams?.enemyStatus.defence ?? (typeof enemyStatus === 'number'? -1 : enemyStatus.defence);
      case 'ENEMY_GD':
        // 戦闘予測の場合は戦闘予測用HPで計算       
        return this.generator.state.battleDamageCalculation?.estimatingParams?.enemyStatus.gold ?? (typeof enemyStatus === 'number'? -1 : enemyStatus.gold);
      case 'PICTURE':
        throw new Error("この機能はまだ実装されていません！");
      case 'PLAYER_PX':
        return getPlayerCoordPx(getGameStatus().playerCoord.x, getGameStatus().cameraCoord.x);
      case 'PLAYER_PY':
        return getPlayerCoordPy(getGameStatus().playerCoord.y, getGameStatus().cameraCoord.y);
      case 'MOVE_SPEED':
        return speedList[getGameStatus().gameSpeedIndex];
      case 'MOVE_FRAME_TIME':
        return WWAConsts.CHIP_SIZE / speedList[getGameStatus().gameSpeedIndex];
      case 'LP':
        // LOG出力用として返す
        return this.for_id.LP;
      case "undefined":
        return undefined;
      case "SORT_A":
        if (!this.for_id.sort_a) {
          throw new Error("SORT_AはSORT関数の比較関数内でのみ使用可能です。");
        }
        return this.for_id.sort_a?.value;
      case "SORT_B":
        if (!this.for_id.sort_b) {
          throw new Error("SORT_BはSORT関数の比較関数内でのみ使用可能です。");
        }
        return this.for_id.sort_b?.value;
      case "ITEM_COUNT_ALL": 
        return this.generator.wwa.getGameStatus().itemBox.filter((itemId) => itemId !== 0).length;
      default:
        throw new Error("このシンボルは取得できません")
    }
  }

  evalArrayOrObject1D(node: Wwa.ArrayOrObject1D) {
    const userVarIndex = this.evalWwaNode(node.indecies[0]);
    if (typeof userVarIndex !== "number") {
      switch(node.name) {
        case "v":
          return this.generator.wwa.getUserNameVar(userVarIndex);
        case "SORT_A":
          if (!this.for_id.sort_a) {
            throw new Error("SORT_AはSORT関数の比較関数内でのみ使用可能です。");
          }
          return getItem(this.for_id.sort_a.value, userVarIndex) ;
        case "SORT_B":
           if (!this.for_id.sort_b) {
            throw new Error("SORT_BはSORT関数の比較関数内でのみ使用可能です。");
          }
          return getItem(this.for_id.sort_b.value, userVarIndex) ;
        default:
          throw new Error("このシンボルは取得できません");
      }
    }
    const game_status = this.generator.wwa.getGameStatus();
    switch (node.name) {
      case "v":
        return this.generator.wwa.getUserVar(userVarIndex);
      case "ITEM":
        if (userVarIndex < 1 || userVarIndex > 12) {
          throw new Error("ITEMの添字に想定外の値が入っています。1以上12以下の添字を指定してください。: "+userVarIndex);
        }
        return game_status.itemBox[userVarIndex - 1];
      case "PICTURE":
        throw new Error("この機能はまだ実装されていません！");
      case "LP":
        return this.for_id.LP[userVarIndex];
      case "SORT_A":
        if (!this.for_id.sort_a) {
          throw new Error("SORT_AはSORT関数の比較関数内でのみ使用可能です。");
        }
        return this.for_id.sort_a.value[userVarIndex];
      case "SORT_B":
        if (!this.for_id.sort_b) {
          throw new Error("SORT_BはSORT関数の比較関数内でのみ使用可能です。");
        }
        return this.for_id.sort_b.value[userVarIndex];
      default:
        console.log(node.name, node.indecies[0], userVarIndex);
        throw new Error("このシンボルは取得できません")
    }
  }

  /**
   * o[1][2]のようなobject/mapパーツを右辺値に持ってきた際に該当座標のパーツ番号を返す
   * 左辺値代入は partsAssignment で処理する
   **/
  evalArrayOrObject2D(node: Wwa.ArrayOrObject2D) {
    switch(node.name) {
      case "m":
      case "o":
        const x = this.evalWwaNode(node.indecies[0]);
        const y = this.evalWwaNode(node.indecies[1]);
        if(typeof x !== "number" || typeof y !== "number") {
          throw new Error(`座標は数値で指定してください (${x}, ${y})`)
        }
        // 範囲外で例外を投げる用
        new Position(this.generator.wwa, x, y);
        const partsType = node.name === 'o'? PartsType.OBJECT: PartsType.MAP;
        const partsID = this.generator.wwa.getPartsID(new Coord(x, y), partsType);
        return partsID;
      case "v": {
        const key = this.evalWwaNode(node.indecies[0]);
        const value = this.generator.wwa.getUserNameVar(key);
        if (
          value === null ||
          (!Array.isArray(value) &&
            typeof value !== "object" &&
            typeof value !== "string")
        ) {
          throw new Error(
            `指定したユーザー定義変数: v["${key}"] は配列・オブジェクト・文字列ではありません`
          );
        }
        const userNameRightKey = this.evalWwaNode(node.indecies[1]);
        return getItem(value, userNameRightKey);
      } 
      case "SORT_A": {
        const indecies = node.indecies.map((x) => this.evalWwaNode(x));
        if (!this.for_id.sort_a) {
            throw new Error("SORT_AはSORT関数の比較関数内でのみ使用可能です。");
        }
        return indecies.reduce((prev, current) => getItem(prev, current), this.for_id.sort_a.value);
      }
      case "SORT_B": {
        const indecies = node.indecies.map((x) => this.evalWwaNode(x));
        if (!this.for_id.sort_b) {
            throw new Error("SORT_BはSORT関数の比較関数内でのみ使用可能です。");
        }
        return indecies.reduce((prev, current) => getItem(prev, current), this.for_id.sort_b.value);
      }
    }
  }

  evalArrayOrObject3DPlus(node: Wwa.ArrayOrObject3DPlus) {
    const indecies = node.indecies.map((x) => this.evalWwaNode(x));
    switch(node.name) {
      case "v": {
        const userNameValue = this.generator.wwa.getUserNameVar(indecies[0]);
        return indecies.slice(1).reduce((prev, current) => getItem(prev, current), userNameValue);
      }
      case "SORT_A": {
        if (!this.for_id.sort_a) {
            throw new Error("SORT_AはSORT関数の比較関数内でのみ使用可能です。");
        }
        return indecies.reduce((prev, current) => getItem(prev, current), this.for_id.sort_a.value);
      }
      case "SORT_B": {
        if (!this.for_id.sort_b) {
            throw new Error("SORT_BはSORT関数の比較関数内でのみ使用可能です。");
        }
        return indecies.reduce((prev, current) => getItem(prev, current), this.for_id.sort_b.value);
      }
    }
  }

  evalLiteral(node: Wwa.Literal) {
    return node.value;
  }
}

/**
 * return が呼び出された場合に throw されるインスタンスのクラス
 * 以降の処理を打ち切って関数の外に出るための情報。
 */
class ReturnedInformation {
  // HACK: evalWwaNode の型つけが any になっているのでそれに準じる形で妥協。
  // evalWwaNode の型つけは改善されるべき。
  constructor(public value?: any) {}
}

/**
 * スクリプト強制終了系の関数が呼ばれた場合に throw されるインスタンスのクラス
 * 能動的な取り消しであることを示すために JavaScript の Error は使わない。
 */
class ExitInformation {
  // HACK: evalWwaNode の型つけが any になっているのでそれに準じる形で妥協。
  // evalWwaNode の型つけは改善されるべき。
  constructor(public reason: "ABORT_BATTLE" | "EXIT" | "GAME_OVER", public value?: any) {}
}
