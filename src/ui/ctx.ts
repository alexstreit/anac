/**
 * The interface between command implementations (src/ui/commands/*.ts) and the
 * game screen. Commands receive a UIContext and use it, together with the
 * dialog primitives in ./dialogs, to talk to the player.
 */
import type { Empire, IDNumber, XYCoord } from '../engine/types';

/** Every command the player can issue (PLAYTURN.PAS AllCommands, plus this port's own). */
export type CommandName =
  | 'EndCom' | 'XXXCom' | 'AboutCom' | 'HrdCopyCom' | 'SaveCom' | 'OptionsCom' | 'HelpCom' | 'RefCom'
  | 'MSendCom' | 'MReadCom' | 'STechCom' | 'WarpLinkFreqCom'
  | 'InfoCom' | 'DesignateCom' | 'ProdInfoCom' | 'SelfSufCom' | 'NAddCom' | 'NDelCom' | 'GrantIndepCom'
  | 'SelfDestCom' | 'TerraCom'
  | 'FLaunchCom' | 'FDestCom' | 'FTransCom' | 'FAbortCom' | 'FFuelCom' | 'SRMSweepCom' | 'OrderCom'
  | 'CancelOrdCom' | 'ProbeCom' | 'RouteCom'
  | 'ConStaCom' | 'CAddCom' | 'CAbortCom'
  | 'AttackCom' | 'AutoAttackCom' | 'LAMCom' | 'DefnsCom';

/**
 * Parameters a command can be started with (e.g. from a panel button), in the original's terms:
 * obj1 = the object most commands act on (IDParm); obj2 = the launch site of FLaunchCom;
 * coord = a sector (destination, probe target, construction site); newName = a name.
 * Supplied parameters are validated exactly like typed ones; missing ones are asked for.
 */
export interface CommandParams {
  obj1?: IDNumber;
  obj2?: IDNumber;
  coord?: XYCoord;
  newName?: string;
}

export interface UIContext {
  /** The empire whose turn it is (always equal to G.player during a command). */
  readonly player: Empire;

  /** WriteCommLine: show a one-line message in the command bar ('' clears it). */
  message(line: string): void;

  /** WriteErrorMessage: show a one-line error in the command bar ('' clears it). */
  error(line: string): void;

  /**
   * Ask the player for a sector: they click the map or type coordinates / a name.
   * Resolves null if the player cancels (Esc).
   */
  pickSector(question: string): Promise<XYCoord | null>;

  /**
   * Ask the player for an object (world, starbase, fleet, gate, construction site):
   * they click it on the map (a menu appears if the sector holds several) or type its name.
   * `check` may reject a choice by returning an error line (shown in the command bar; the
   * question is asked again). Resolves null if the player cancels.
   */
  pickObject(question: string, check?: (id: IDNumber) => string | null): Promise<IDNumber | null>;

  /** Redraw the map and every panel from the game state. Call after ANY change to G. */
  refresh(): void;

  /** Scroll the map so this sector is visible and put the map cursor on it. */
  focusSector(xy: XYCoord): void;

  /** Select an object: shows it in the Info panel and moves the map cursor to it. */
  select(id: IDNumber): void;

  /**
   * What the player last selected on the map: a sector and the object chosen in it
   * (EmptyQuadrant if the sector is empty or nothing in it is known). null = nothing selected.
   */
  readonly selection: { xy: XYCoord; id: IDNumber } | null;

  /**
   * Start a command as if chosen from the menu, optionally with some parameters already
   * given. Does nothing if another command is in progress (unless it is only waiting for a
   * map pick, which is then cancelled). Panels use this for their action buttons; commands
   * must NOT call it (call the other command function directly instead).
   */
  runCommand(cmd: CommandName, pre?: CommandParams): Promise<void>;

  /** Switch the side panel to the tab with this id ('info', 'worlds', 'fleets', 'news', 'empire', 'names'). */
  showTab(id: string): void;
}

/** A command: resolves when the command (including all its dialogs) is finished. */
export type Command<A extends unknown[] = []> = (ui: UIContext, ...args: A) => Promise<void>;
