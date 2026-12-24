/**
 * Headless smoke tests: load every shipped scenario and let the computer
 * empires (and an idle human) play for many years. These do not check the
 * rules; they check that the translated engine runs without throwing and that
 * the game state stays sane and serialisable.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { G, setG, newGameState, serializeGame, deserializeGame } from '../src/engine/state';
import { readScenarioHeader, startNewGame } from '../src/engine/newgame';
import { resetEmpiresToMove } from '../src/engine/environ';
import { setUpTurn, updateTurn, noMorePlayers } from '../src/engine/turn';
import { empireActive, empirePlayer } from '../src/engine/primintr';
import { Empire1, Indep, MaxNoOfFleets } from '../src/engine/types';

const dir = join(__dirname, '..', 'public', 'scenarios');
const files = readdirSync(dir).filter((f) => /\.scn$/i.test(f)).sort();

function start(file: string, seed: number): boolean {
  const text = readFileSync(join(dir, file), 'utf8');
  const hd = readScenarioHeader(text);
  expect(hd.valid).toBe(true);
  const players = [];
  for (let i = 0; i < hd.minPlayers; i++) players.push({ name: `Test${i + 1}`, isAnEmpress: false, password: '' });
  // Random galaxies occasionally cannot place a world (as in the original); the UI retries, so do we.
  let ok = false;
  for (let attempt = 0; attempt < 25 && !ok; attempt++) {
    setG(newGameState());
    G.randSeed = seed + attempt;
    ok = startNewGame(text, file.replace(/\.scn$/i, ''), { noOfPlayers: hd.minPlayers, players }).ok;
  }
  if (!ok) return false;
  resetEmpiresToMove();
  G.asyncTurns = false;
  return true;
}

function checkState(): void {
  for (let i = 1; i <= G.noOfPlanets; i++) {
    const p = G.universe.planet[i];
    expect(Number.isFinite(p.pop) && p.pop >= 0 && p.pop <= 65535, `planet ${i} pop ${p.pop}`).toBe(true);
    expect(p.eff >= 0 && p.eff <= 100, `planet ${i} eff ${p.eff}`).toBe(true);
    expect(p.emp >= Empire1 && p.emp <= Indep).toBe(true);
    for (const arr of [p.ships, p.cargo, p.defns, p.indus]) {
      for (const v of arr) expect(Number.isInteger(v) && v >= 0, `planet ${i} value ${v}`).toBe(true);
    }
  }
  for (let i = 1; i <= MaxNoOfFleets; i++) {
    const f = G.universe.fleet[i];
    expect(G.setOfActiveFleets.has(i)).toBe(f !== null);
    if (f) for (const v of [...f.ships, ...f.cargo]) expect(Number.isInteger(v) && v >= 0, `fleet ${i} value ${v}`).toBe(true);
  }
}

describe('scenarios', () => {
  for (const file of files) {
    it(`${file}: loads and runs 40 years`, () => {
      if (!start(file, 12345)) {
        // PRINCES.SCN is known to be rejected by the original loader too.
        expect(file.toUpperCase()).toBe('PRINCES.SCN');
        return;
      }
      checkState();
      const firstYear = G.year;
      for (let turn = 0; turn < 400 && G.year < firstYear + 40; turn++) {
        if (noMorePlayers()) break;
        if (empireActive(G.player) && empirePlayer(G.player)) setUpTurn(G.player);
        updateTurn();
      }
      checkState();
      // A saved game must restore to an identical state.
      const json = serializeGame();
      setG(deserializeGame(json));
      expect(serializeGame()).toBe(json);
    }, 120_000);
  }
});

describe('forecast', () => {
  it('leaves the game untouched and predicts what the yearly update builds', async () => {
    const { forecastWorld } = await import('../src/engine/update');
    const { id } = await import('../src/engine/types');
    const { Pln, Base } = await import('../src/engine/types');
    expect(start('INTRO.SCN', 12345)).toBe(true);
    // A few years in, so that industry and stocks are in motion.
    const firstYear = G.year;
    for (let turn = 0; turn < 100 && G.year < firstYear + 5; turn++) {
      if (empireActive(G.player) && empirePlayer(G.player)) setUpTurn(G.player);
      updateTurn();
    }
    const before = serializeGame();
    const forecasts = new Map<number, { ships: number[]; cargo: number[]; defns: number[] }>();
    for (let i = 1; i <= G.noOfPlanets; i++) {
      const f = forecastWorld(id(Pln, i));
      expect(f).not.toBeNull();
      forecasts.set(i, f!);
    }
    for (const i of G.setOfActiveStarbases) expect(forecastWorld(id(Base, i))).not.toBeNull();
    expect(serializeGame()).toBe(before);

    // The what-if forecasts and the logistics figures built on them change nothing either, and
    // their books balance: stock + made - used = stock after the year (below the storage limit).
    const { worldRow, GOODS } = await import('../src/ui/next/logistics');
    const { MaxResources } = await import('../src/engine/types');
    for (let i = 1; i <= G.noOfPlanets; i++) {
      const w = id(Pln, i);
      const f = forecastWorld(w)!;
      const plenty = forecastWorld(w, { plenty: true });
      expect(plenty).not.toBeNull();
      expect(forecastWorld(w, { settled: true })).not.toBeNull();
      const row = worldRow(w);
      row.cells.forEach((c, gi) => {
        const res = GOODS[gi];
        expect(c.wanted, `planet ${i} wanted`).toBeGreaterThanOrEqual(c.used);
        expect(c.short).toBeGreaterThanOrEqual(0);
        if (f.cargo[res] < MaxResources) expect(c.stock + c.made - c.used, `planet ${i} good ${res}`).toBe(f.cargo[res]);
      });
    }
    expect(serializeGame()).toBe(before);

    // Ships are built before anything random happens to a world, so with no fleets calling the
    // forecast for a peaceful world is exact. (Check the worlds of the idle human player.)
    const year = G.year;
    const mine: number[] = [];
    for (let i = 1; i <= G.noOfPlanets; i++) if (G.universe.planet[i].emp === Empire1) mine.push(i);
    expect(mine.length).toBeGreaterThan(0);
    for (let turn = 0; turn < 50 && G.year === year; turn++) {
      if (empireActive(G.player) && empirePlayer(G.player)) setUpTurn(G.player);
      updateTurn();
    }
    let compared = 0;
    for (const i of mine) {
      const p = G.universe.planet[i];
      if (p.emp !== Empire1) continue;
      expect(p.ships, `planet ${i} ships`).toEqual(forecasts.get(i)!.ships);
      compared++;
    }
    expect(compared).toBeGreaterThan(0);
  }, 120_000);
});

describe('unrest forecast', () => {
  it('brackets the revolution index the yearly update produces', async () => {
    const { forecastWorld } = await import('../src/engine/update');
    const { unrestForecast } = await import('../src/ui/next/unrest');
    const { id, Pln } = await import('../src/engine/types');
    let checked = 0;
    let ordinary = 0;
    const misses: string[] = [];
    for (const file of ['IMPERIUM.SCN', 'EASTWEST.SCN', 'AFTERMAT.SCN', 'GAUNTLET.SCN']) {
    if (!start(file, 12345)) continue;
    for (let yr = 0; yr < 30; yr++) {
      const year = G.year;
      // Everything moves during the turns of the year; forecast at the last moment before the update.
      const snap = new Map<number, { emp: number; lo: number; hi: number; rev: number; g: string }>();
      const take = (): void => {
        snap.clear();
        for (let i = 1; i <= G.noOfPlanets; i++) {
          const p = G.universe.planet[i];
          if (p.emp === Indep) continue;
          const next = forecastWorld(id(Pln, i));
          if (!next) continue;
          const u = unrestForecast(id(Pln, i), next);
          snap.set(i, { emp: p.emp, lo: u.endLo, hi: u.endHi, rev: p.revIndex, g: u.garrison });
        }
      };
      // 'World #1' is announced at the very start of the yearly update.
      const { hooks } = await import('../src/engine/state');
      const was = hooks.status;
      hooks.status = (msg: string) => { if (msg === 'World #1') take(); };
      for (let turn = 0; turn < 50 && G.year === year; turn++) {
        if (noMorePlayers()) break;
        if (empireActive(G.player) && empirePlayer(G.player)) setUpTurn(G.player);
        updateTurn();
      }
      hooks.status = was;
      if (G.year === year) break;
      for (const [i, f] of snap) {
        const p = G.universe.planet[i];
        if (p.emp !== f.emp) continue; // revolted or conquered
        checked++;
        if (f.g !== 'x' && G.universe.planet[i].typ !== 4) ordinary++;
        if (p.revIndex < f.lo || p.revIndex > f.hi) misses.push(`planet ${i}: ${f.rev} -> ${p.revIndex}, forecast ${f.lo}..${f.hi} (${f.g})`);
      }
    }
    }
    expect(ordinary).toBeGreaterThan(100);
    expect(checked).toBeGreaterThan(50);
    // Left out of the forecast: hostile-life attacks, the riots of addicted worlds and the dice in
    // the trillum warnings. They are rare.
    expect(misses.length / checked, misses.slice(0, 12).join('\n')).toBeLessThan(0.01);
  }, 120_000);
});
