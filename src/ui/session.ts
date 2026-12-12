/**
 * The session: title screen, starting / loading / saving games, and the outer
 * game loop (whose turn it is, what happens between turns).
 *
 * Port of the main program loop of ANACREON.PAS and the interactive parts of
 * PROLOG.PAS (Prologue, SetUpPlayer) and NEWGAME.PAS (scenario choice, player
 * names), redesigned for the browser.
 *
 * Based in part on Anacreon: Reconstruction 4021,
 * copyright (c) 1988-2003 George Moromisato. All rights reserved.
 */
import { G, setG, hooks, newGameState, GameState } from '../engine/state';
import { Empire, Empire1, Empire8 } from '../engine/types';
import { empireActive, empirePlayer, empireName, myLord } from '../engine/primintr';
import {
  readScenarioHeader, startNewGame, ScenarioHeader, NewGameSetup, NewPlayerSetup, DiffStr, RndEmpireName,
} from '../engine/newgame';
import { resetEmpiresToMove } from '../engine/environ';
import {
  setUpTurn, updateTurn, updateTurnAfterEmpireDestroyed, noMorePlayers, capitalLostLetter, empireStatus,
} from '../engine/turn';
import { rnd } from '../engine/int';
import { fgt, trn } from '../engine/types';
import { TechN, TechnologyName, ThingNames } from '../engine/datacnst';
import { cap, card, section, segmented, stat, statGrid } from './next/kit';
import { ordinal } from './game';
import { h, clear, pre } from './dom';
import { showReference } from './next/reference';
import { choose, confirm, form, notice, openDialog, promptText, showLines, showPages } from './dialogs';
import { GameScreen, GameScreenHost } from './game';
import { NextScreen } from './next/nextscreen';
import {
  AUTOSAVE_NAME, deleteSave, exportGameToFile, importGameFromFile, listSaves, loadGame, loadPrefs, Prefs,
  saveGame, savePrefs, SaveInfo,
} from './storage';

export const ATTRIBUTION =
  'Based in part on Anacreon: Reconstruction 4021, copyright (c) 1988-2003 George Moromisato. All rights reserved.';

const SCENARIOS = [
  'INTRO', 'IMPERIUM', 'TRINITY', 'AFTERMAT', 'ARRONAX', 'EASTWEST', 'FENCES', 'JAKARTA', 'PERIPHER',
  'GAUNTLET', 'AWAKEN', 'Nebula',
];

export class Session implements GameScreenHost {
  private app: HTMLElement;
  prefs: Prefs;
  private screen: GameScreen | null = null;
  private busyEl: HTMLElement | null = null;
  private saveName = '';

  constructor(app: HTMLElement) {
    this.app = app;
    this.prefs = loadPrefs();
    this.applyPrefs();
    hooks.status = (msg) => {
      if (this.busyEl) this.busyEl.textContent = msg;
    };
  }

  private applyPrefs(): void {
    document.documentElement.style.setProperty('--ui-scale', String(this.prefs.uiScale));
  }

  /* --------------------------------------------------------------- title */

  async showTitle(): Promise<void> {
    this.screen?.destroy();
    this.screen = null;
    clear(this.app);
    let saves: SaveInfo[] = [];
    try {
      saves = await listSaves();
    } catch (e) {
      console.warn('Saved games are unavailable', e);
    }
    const auto = saves.find((s) => s.name === AUTOSAVE_NAME);
    const menu = h('div', { class: 'title-menu' },
      auto ? h('button', { class: 'btn primary', onclick: () => void this.loadNamed(AUTOSAVE_NAME) },
        `Continue  —  ${auto.scenario || 'game'}, year ${auto.year}`) : null,
      h('button', { class: auto ? 'btn' : 'btn primary', onclick: () => void this.newGame() }, 'New game'),
      h('button', { class: 'btn', disabled: saves.length === 0, onclick: () => void this.loadMenu() }, 'Load a saved game'),
      h('button', { class: 'btn', onclick: () => void this.importFile() }, 'Load from a file…'),
      h('button', { class: 'btn', onclick: () => void this.options() }, 'Options'),
      h('button', { class: 'btn', onclick: () => void this.help() }, 'How to play'),
      h('button', { class: 'btn', onclick: () => void showReference() }, 'Reference'),
      h('button', { class: 'btn', onclick: () => void this.about() }, 'About'),
    );
    this.app.appendChild(
      h('main', { class: 'title-screen' },
        h('h1', { class: 'title-word' }, 'ANACREON'),
        h('div', { class: 'title-sub' }, 'Reconstruction 4021'),
        menu,
        h('p', { class: 'title-foot' }, ATTRIBUTION),
      ),
    );
    (menu.querySelector('button') as HTMLElement | null)?.focus();
  }

  /* ------------------------------------------------------------ new game */

  private async fetchScenario(name: string): Promise<string> {
    const res = await fetch(`${import.meta.env.BASE_URL}scenarios/${name}.SCN`);
    if (!res.ok) throw new Error(`Could not load scenario ${name}`);
    return res.text();
  }

  private async newGame(): Promise<void> {
    clear(this.app);
    const groups = h('div', { class: 'scn-groups' });
    const fileBtn = h('button', { class: 'btn', onclick: () => void this.customScenario() }, 'Use a scenario file (.SCN)…');
    this.app.appendChild(
      h('main', { class: 'title-screen' },
        h('h2', { class: 'title-sub' }, 'Choose a scenario'),
        groups,
        h('div', { class: 'title-menu' }, fileBtn, h('button', { class: 'btn', onclick: () => void this.showTitle() }, 'Back')),
      ),
    );
    const loading = h('div', { class: 'nx-loading', role: 'status' }, h('span', { class: 'nx-spinner', 'aria-hidden': 'true' }), 'Loading scenarios…');
    groups.appendChild(loading);
    // All at once; the list keeps the order of SCENARIOS.
    const fetched = await Promise.all(SCENARIOS.map(async (name) => {
      try {
        const text = await this.fetchScenario(name);
        const hd = readScenarioHeader(text);
        return hd.valid ? { name, text, hd } : null;
      } catch (e) {
        console.warn(e);
        return null;
      }
    }));
    const loaded = fetched.filter((x): x is { name: string; text: string; hd: ScenarioHeader } => x !== null);
    loading.remove();
    if (!groups.isConnected) return;
    // Grouped by the difficulty the scenario declares, easiest first.
    for (let d = 0; d < DiffStr.length; d++) {
      const items = loaded.filter((x) => Math.max(0, Math.min(DiffStr.length - 1, x.hd.difficulty)) === d);
      if (!items.length) continue;
      const pips = h('span', { class: 'scn-pips', 'aria-hidden': 'true' });
      for (let k = 0; k < DiffStr.length; k++) pips.appendChild(h('i', { class: k <= d ? 'on' : '' }));
      const list = h('div', { class: 'card-list' });
      for (const { name, text, hd } of items) {
        list.appendChild(
          h('button', { class: 'card', onclick: () => void this.setupScenario(name, text, hd) },
            h('h3', null, hd.title || name),
            h('p', null, describeHeader(hd)),
          ),
        );
      }
      groups.appendChild(h('section', { class: 'scn-group' }, h('h3', null, pips, DiffStr[d].trim()), list));
    }
    if (!loaded.length) groups.appendChild(h('p', { class: 'bad' }, 'No scenarios could be loaded.'));
    else (groups.querySelector('button') as HTMLElement).focus();
  }

  private customScenario(): Promise<void> {
    return new Promise((resolve) => {
      const input = h('input', { type: 'file', accept: '.scn,.SCN,text/plain' });
      input.onchange = () => {
        const f = input.files?.[0];
        if (!f) return resolve();
        void f.text().then(async (text) => {
          const hd = readScenarioHeader(text);
          if (!hd.valid) await notice(hd.error ?? 'That is not an Anacreon scenario file.');
          else await this.setupScenario(f.name.replace(/\.scn$/i, ''), text, hd);
          resolve();
        });
      };
      input.click();
    });
  }

  private async setupScenario(name: string, text: string, hd: ScenarioHeader): Promise<void> {
    if (hd.error) {
      await notice([`This scenario cannot be played: ${hd.error}`]);
      return;
    }
    const pages = hd.introPages.filter((p) => p.some((l) => l.trim() !== ''));
    if (pages.length && !(await showPages(hd.title || name, pages, { last: 'Begin', prose: true }))) return;

    let n = hd.minPlayers;
    if (!hd.playersFixed) {
      const opts: number[] = [];
      for (let k = hd.minPlayers; k <= hd.maxPlayers; k++) opts.push(k);
      const seg = segmented({ label: 'Number of players', options: opts.map(String), value: 0 });
      const ok = await openDialog<boolean>({
        title: hd.title || name,
        width: 'min(96vw, 30rem)',
        body: h('div', null, seg.el,
          h('p', { class: 'nx-sub' }, 'Players take turns on this device. The other empires are run by the computer.')),
        buttons: [
          { label: 'Next', kind: 'primary', action: () => true },
          { label: 'Cancel', kind: 'cancel', action: () => false },
        ],
      });
      if (!ok) return;
      n = opts[seg.get()];
    }
    const players: NewPlayerSetup[] = [];
    for (let i = 0; i < n; i++) {
      const p = await this.empireSetup(n > 1 ? `Player ${i + 1}` : 'Your empire', n > 1, i === n - 1, players.map((x) => x.name));
      if (!p) return;
      players.push(p);
    }
    const setup: NewGameSetup = { noOfPlayers: n, players };

    const previous = G;
    let result;
    try {
      // Randomly generated galaxies occasionally fail to place a world (the original
      // reports "No room for random world" and gives up). For scenarios without a fixed
      // seed, simply roll a new galaxy.
      for (let attempt = 0; ; attempt++) {
        setG(newGameState());
        result = startNewGame(text, name, setup);
        if (result.ok || hd.seed !== 0 || attempt >= 25) break;
      }
    } catch (e) {
      console.error(e);
      setG(previous);
      await notice([`The scenario could not be started: ${(e as Error).message}`]);
      return;
    }
    if (!result.ok) {
      setG(previous);
      await notice([`The scenario could not be started: ${result.error ?? 'unknown error'}` + (result.errorLine ? ` (line ${result.errorLine})` : '')]);
      return;
    }
    // PROLOG.PAS StartANewGame epilogue.
    resetEmpiresToMove();
    G.asyncTurns = false;
    G.reEnterGame = false;
    this.saveName = '';
    if (result.reports.length) await showLines('Scenario report', result.reports);
    await this.run();
  }

  /** Name, title and (for several players) password of one player's empire. */
  private async empireSetup(title: string, askPassword: boolean, last: boolean, taken: string[]): Promise<NewPlayerSetup | null> {
    const nameInput = h('input', { type: 'text', class: 'text-input', id: 'empire-name', maxLength: 32, autocomplete: 'off', spellcheck: false, placeholder: 'Type a name or pick one below' });
    const chips = h('div', { class: 'nx-chips nx-chips-wrap', role: 'group', 'aria-label': 'Suggested names' });
    const pool = RndEmpireName.filter((x) => !!x && !taken.includes(x));
    let offset = Math.floor(Math.random() * Math.max(1, pool.length)); // cosmetic only: not the game's dice
    const paint = (): void => {
      clear(chips);
      for (let k = 0; k < 6 && k < pool.length; k++) {
        const nm = pool[(offset + k) % pool.length];
        chips.appendChild(h('button', { type: 'button', class: 'nx-chip' + (nameInput.value === nm ? ' on' : ''), onclick: () => { nameInput.value = nm; paint(); } }, nm));
      }
      if (pool.length > 6) {
        chips.appendChild(h('button', { type: 'button', class: 'nx-chip nx-chip-more', onclick: () => { offset = (offset + 6) % pool.length; paint(); } }, 'More names'));
      }
    };
    nameInput.addEventListener('input', paint);
    paint();
    const ruler = segmented({ label: 'You rule as', options: ['Emperor', 'Empress'], value: 0 });
    const pass = h('input', { type: 'text', class: 'text-input', id: 'empire-pass', maxLength: 8, autocomplete: 'off', spellcheck: false });
    const err = h('div', { class: 'dlg-error', role: 'alert' });
    const body = h('div', { class: 'nx-setup' },
      h('label', { class: 'dlg-question', for: 'empire-name' }, 'Name of your empire', nameInput),
      h('p', { class: 'nx-sub' }, 'Suggestions'),
      chips,
      ruler.el,
      askPassword ? h('label', { class: 'dlg-question', for: 'empire-pass' }, 'Password (optional)', pass) : null,
      askPassword ? h('p', { class: 'nx-sub' }, 'Asked at the start of each of your turns, so the others cannot peek.') : null,
      err,
    );
    const ok = await openDialog<boolean>({
      title,
      body,
      width: 'min(96vw, 32rem)',
      buttons: [
        {
          label: last ? 'Start' : 'Next', kind: 'primary',
          action: () => {
            if (taken.includes(nameInput.value.trim()) && nameInput.value.trim() !== '') {
              err.textContent = 'Another player already has that name.';
              return undefined;
            }
            return true;
          },
        },
        { label: 'Cancel', kind: 'cancel', action: () => false },
      ],
    });
    if (!ok) return null;
    // An empty name lets the game choose one at random, as the original did.
    return { name: nameInput.value.trim(), isAnEmpress: ruler.get() === 1, password: askPassword ? pass.value : '' };
  }

  /* ------------------------------------------------------------ load/save */

  private async loadMenu(): Promise<void> {
    const saves = await listSaves();
    if (!saves.length) return;
    const c = await choose('Load a saved game', saves.map((s) => ({
      label: s.name,
      detail: `${s.scenario} · year ${s.year} · ${s.empires.join(', ')} · ${new Date(s.savedAt).toLocaleString()}`,
    })), { width: 'min(94vw, 56rem)' });
    if (c === null) return;
    const act = await choose(saves[c].name, ['Load this game', 'Delete this save']);
    if (act === 0) await this.loadNamed(saves[c].name);
    else if (act === 1 && (await confirm(`Delete the saved game "${saves[c].name}"?`, { danger: true, ok: 'Delete', cancel: 'Keep' }))) {
      await deleteSave(saves[c].name);
      await this.showTitle();
    }
  }

  private async loadNamed(name: string): Promise<void> {
    try {
      const state = await loadGame(name);
      if (!state) {
        await notice('That saved game could not be found.');
        return;
      }
      await this.install(state, name === AUTOSAVE_NAME ? '' : name);
    } catch (e) {
      console.error(e);
      await notice([`The saved game could not be loaded: ${(e as Error).message}`]);
    }
  }

  private async importFile(): Promise<void> {
    try {
      const state = await importGameFromFile();
      if (state) await this.install(state, '');
    } catch (e) {
      await notice([(e as Error).message]);
    }
  }

  private async install(state: GameState, name: string): Promise<void> {
    setG(state);
    this.saveName = name;
    await this.run();
  }

  async save(): Promise<void> {
    const v = await form('Save game', [
      { key: 'name', label: 'Save as', type: 'text', maxLength: 40, value: this.saveName || `${G.scenaFilename || 'Game'} ${G.year}` },
      { key: 'file', label: 'Also download as a file', type: 'check', value: false, hint: 'A file you can keep, move to another device, and load from the title screen' },
    ], { ok: 'Save' });
    if (!v) return;
    const name = String(v.name).trim() || 'Game';
    if (name === AUTOSAVE_NAME) {
      await notice('That name is reserved for the automatic save. Please choose another.');
      return;
    }
    // A game saved in mid-turn resumes in mid-turn (ANACREON.PAS ReEnterGame).
    const was = G.reEnterGame;
    G.reEnterGame = true;
    try {
      await saveGame(name);
      if (v.file) exportGameToFile(name);
      this.saveName = name;
      this.screen?.message(`Game saved as "${name}".`);
    } catch (e) {
      await notice([`The game could not be saved: ${(e as Error).message}`]);
    } finally {
      G.reEnterGame = was;
    }
  }

  private async autosave(midTurn: boolean): Promise<void> {
    if (!this.prefs.autoSave) return;
    const was = G.reEnterGame;
    if (midTurn) G.reEnterGame = true;
    try {
      await saveGame(AUTOSAVE_NAME, true);
    } catch (e) {
      console.warn('Autosave failed', e);
    } finally {
      G.reEnterGame = was;
    }
  }

  /* -------------------------------------------------------------- dialogs */

  async options(): Promise<void> {
    const scales = [0.85, 1, 1.15, 1.3, 1.5];
    const v = await form('Options', [
      { key: 'scale', label: 'Text size', type: 'select', options: ['Small', 'Normal', 'Large', 'Larger', 'Largest'], value: Math.max(0, scales.indexOf(this.prefs.uiScale)) },
      { key: 'confirm', label: 'Ask before ending the turn', type: 'check', value: this.prefs.confirmEndTurn },
      { key: 'report', label: 'Show the empire status report each year', type: 'check', value: this.prefs.yearlyReport },
      { key: 'auto', label: 'Save automatically every turn', type: 'check', value: this.prefs.autoSave },
    ]);
    if (!v) return;
    this.prefs.uiScale = scales[v.scale as number] ?? 1;
    this.prefs.confirmEndTurn = !!v.confirm;
    this.prefs.yearlyReport = !!v.report;
    this.prefs.autoSave = !!v.auto;
    savePrefs(this.prefs);
    this.applyPrefs();
    this.screen?.refresh();
  }

  async about(): Promise<void> {
    await showLines('About ANACREON', h('div', { class: 'dlg-text' },
      h('p', null, 'ANACREON: Reconstruction 4021 — version 2.0 rules, rebuilt for the web browser.'),
      h('p', null, 'The original game was designed and written by George Moromisato (Thinking Machine Associates), who released it and its Turbo Pascal source code freely. Version 2.0 added the disruptor rework, terraforming, warp link frequencies and the SRM sweep order.'),
      h('p', { class: 'warn' }, ATTRIBUTION),
      h('p', null, 'This port translates the original source into TypeScript and gives it a new interface. It is a fan project and is not affiliated with the original author.'),
    ));
  }

  async help(): Promise<void> {
    await showLines('How to play', helpElement(), { width: 'min(96vw, 40rem)' });
  }

  /* ------------------------------------------------------------ game loop */

  private async working<T>(label: string, fn: () => T): Promise<T> {
    this.busyEl = h('div', { class: 'dlg-text' }, label);
    const overlay = h('div', { class: 'dlg-overlay' }, h('div', { class: 'dlg-window' }, h('div', { class: 'dlg-title' }, 'Please wait'), h('div', { class: 'dlg-body' }, this.busyEl)));
    document.getElementById('modal-root')!.appendChild(overlay);
    await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
    try {
      return fn();
    } finally {
      overlay.remove();
      this.busyEl = null;
    }
  }

  private playerCount(): number {
    let n = 0;
    for (let e: Empire = Empire1; e <= Empire8; e++) if (empireActive(e) && empirePlayer(e)) n++;
    return n;
  }

  /**
   * PROLOG.PAS SetUpPlayer: greet the player, check the password, break the
   * news if the capital fell, show the yearly status report.
   * Returns false if the player backs out to the main menu.
   */
  private async setUpPlayer(player: Empire): Promise<boolean> {
    const ed = G.universe.empireData[player];
    const multi = this.playerCount() > 1;
    if (multi || ed.pass !== '') {
      // Hot-seat hand-over: nothing of the empire is visible until its player is here.
      this.screen?.root.remove();
      for (;;) {
        const pass = await openDialog<string>({
          title: `${empireName(player)}: ${G.year}`,
          cancelable: false,
          body: h('div', { class: 'dlg-text' },
            h('p', null, `It is the turn of ${empireName(player)}.`),
            ed.pass !== '' ? h('label', { class: 'dlg-question' }, 'Password', h('input', { type: 'password', class: 'text-input', maxLength: 8, id: 'pw-input' })) : null),
          buttons: [
            { label: 'Begin turn', kind: 'primary', action: () => (document.getElementById('pw-input') as HTMLInputElement | null)?.value ?? '' },
            { label: 'Main menu', kind: 'cancel', action: () => '\u0000' },
          ],
        });
        if (pass === null || pass === '\u0000') return false;
        if (ed.pass === '' || pass === ed.pass) break;
        await notice("No, that's not it.  Try again.", 'Password');
      }
    }
    const letter = capitalLostLetter(player);
    if (letter) {
      await showLines(`${empireName(player)}: ${G.year}`, letter, { ok: 'Continue' });
      return true;
    }
    if (this.prefs.yearlyReport && !G.reEnterGame) {
      const greet = [
        `Welcome, ${myLord(player)}, I trust your sleep was peaceful and untroubled by the events of the year.`,
        `Welcome, ${myLord(player)}, Your humble servant awaits your instructions.`,
        `Greetings, ${myLord(player)}, I hope your sleep was pleasant and peaceful.`,
      ][rnd(1, 3) - 1];
      await showLines(`${empireName(player)} · Year ${G.year}`, this.yearReport(player, greet), { ok: 'Continue', width: 'min(96vw, 34rem)' });
    }
    return true;
  }

  /** The yearly status report (PROLOG.PAS EmpireStatus) as a card. */
  private yearReport(player: Empire, greeting: string): HTMLElement {
    const st = empireStatus(player);
    const ships = h('div', { class: 'nx-stats' });
    for (let t = fgt; t <= trn; t++) ships.appendChild(stat(cap(ThingNames[t]), String(st.totalShips[t])));
    return h('div', null,
      h('p', { class: 'nx-greet' }, greeting),
      card(
        h('p', { class: 'nx-sub' }, `The ${st.age}${ordinal(st.age)} year of your reign`),
        statGrid(
          stat('Worlds', String(st.totalWorlds)),
          stat('Population', `${(st.totalPop / 100).toFixed(1)} bn`),
          stat('Avg. industry', String(st.avrgInd), '', 'Average industrial production per world'),
          stat('Avg. efficiency', `${st.avrgEff}%`, st.avrgEff < 50 ? 'warn' : ''),
          stat('Technology', cap(TechN[st.tech])),
        ),
      ),
      section('Technologies mastered at this level'),
      h('p', { class: 'nx-sub' }, st.newTechs.length ? st.newTechs.map((t) => TechnologyName[t]).join(' · ') : `None yet of the ${TechN[st.tech]} level.`),
      section('Your forces'),
      card(ships),
    );
  }

  /** ANACREON.PAS main loop for a game in progress. */
  private async run(): Promise<void> {
    clear(this.app);
    this.screen?.destroy();
    this.screen = new NextScreen(this);
    let first = true;
    try {
      for (;;) {
        let exitGame = false;
        const player = G.player;
        if (empirePlayer(player)) exitGame = !(await this.setUpPlayer(player));
        if (empireActive(G.player) && !exitGame) {
          if (!G.reEnterGame) setUpTurn(G.player);
          else G.reEnterGame = false;
          if (empirePlayer(G.player)) {
            if (!this.screen.root.isConnected) this.app.appendChild(this.screen.root);
            await this.autosave(true);
            const r = await this.screen.playTurn(first);
            first = false;
            exitGame = r === 'exit';
          }
          if (!exitGame) {
            await this.working('The year passes…', () => updateTurn());
            await this.autosave(false);
          } else {
            G.reEnterGame = true;
            await this.autosave(false);
          }
        } else if (!exitGame) {
          if (noMorePlayers()) {
            await notice(['No player empires remain in the galaxy. The game is over.'], 'ANACREON');
            try { await deleteSave(AUTOSAVE_NAME); } catch { /* ignore */ }
            exitGame = true;
          } else {
            await this.working('The year passes…', () => updateTurnAfterEmpireDestroyed());
          }
        }
        if (exitGame) break;
      }
    } catch (e) {
      console.error(e);
      await notice(['The game hit an unexpected problem and returned to the main menu.', String((e as Error).message ?? e), 'Your last automatic save is intact.'], 'Error');
    }
    await this.showTitle();
  }
}

function describeHeader(hd: ScenarioHeader): string {
  const players = hd.playersFixed ? `${hd.minPlayers} player${hd.minPlayers > 1 ? 's' : ''}` : `${hd.minPlayers}–${hd.maxPlayers} players`;
  const len = hd.minLength ? (hd.maxLength ? `${hd.minLength}–${hd.maxLength} years` : `${hd.minLength}+ years`) : 'open-ended';
  return `${players} · ${hd.sizeOfGalaxy}×${hd.sizeOfGalaxy} galaxy, ${hd.noOfPlanets} worlds · ${len}`;
}

function helpElement(): HTMLElement {
  const sec = (title: string, ...paras: string[]): HTMLElement[] => [h('h4', { class: 'nx-sec' }, title), ...paras.map((t) => h('p', null, t))];
  return h('div', { class: 'prose' },
    ...sec('The game',
      'You rule one capital world and its starfleet. Take or win over the independent worlds around you, develop them, and build an empire before the other empires do.',
      'Each turn is one year. Give your orders, then press End turn: fleets move and worlds produce between turns, and the other empires make their moves.'),
    ...sec('The map',
      'Discs are worlds, coloured by owner; yours have a white outline and a capital has a ring. Dashed circles with a question mark are worlds nobody has told you about yet. Squares are starbases, diamonds are stargates, arrowheads are fleets (yours on the left of a sector, others on the right). Shaded areas are nebulae; the darkest cannot be entered.',
      'Drag to move, pinch or use + and − to zoom. Tap anything to select it. Coordinates are measured from your capital.'),
    ...sec('Giving orders',
      'Select a world or fleet and its commands appear as buttons. When a command asks where or which, tap it on the map (or type a name or coordinates such as 3,-2). Every command is also listed under More.'),
    ...sec('First steps',
      'Select your capital and Deploy fleet: take jumpships and fighters to fight, and jumptransports or transports carrying legions to land on the world. Send it to a nearby world. When it arrives, select the fleet and Attack.',
      'Send probes (ten a year) to find out what unexplored worlds are before committing a fleet.',
      'Conquered worlds can be given a designation, which decides what they produce. Watch the ⚠ list for shortages and unrest.'),
    ...sec('Saving',
      'The game saves automatically every turn; Continue on the title screen resumes it. Save game under More keeps named saves and can download a file.'),
  );
}
