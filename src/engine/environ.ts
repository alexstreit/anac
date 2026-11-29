/**
 * Game environment.
 *
 * Translated from ENVIRON.PAS.
 * Based in part on Anacreon: Reconstruction 4021,
 * copyright (c) 1988-2003 George Moromisato. All rights reserved.
 *
 * What became of the unit's INTERFACE:
 *  - Year, Player, EmpiresToMove, ScenaFilename, TimePerTurn, AutoSave,
 *    PauseActive, AsyncTurns, ReEnterGame  → fields of `G` (state.ts):
 *    G.year, G.player, G.empiresToMove, G.scenaFilename, G.timePerTurn,
 *    G.autoSave, G.pauseActive, G.asyncTurns, G.reEnterGame.
 *  - HelpFilename, ConfFilename, CurrentGame, ConfigModified, HelpLoaded,
 *    HlpDirect, SceDirect, SavDirect, UseColor, LoadConfiguration,
 *    SaveConfiguration: DOS configuration file / directories / colour. Not
 *    ported (UI concern).
 *  - LoadEnvironment, SaveEnvironment: save-file I/O. Not ported (saving is
 *    serialising G).
 *  - FeatureInActive: demo-version nag window. Not ported.
 */
import { G } from './state';
import { Empire, Empire1, Empire8 } from './types';
import { empireActive, empirePlayer } from './primintr';

/**
 * Pascal: PROCEDURE ResetEmpiresToMove;
 *
 * Sets G.empiresToMove to the set of all empires Empire1..Empire8 that are
 * active (EmpireActive) and are players (EmpirePlayer).
 */
export function resetEmpiresToMove(): void {
  const empiresToMove = new Set<Empire>();
  for (let emp = Empire1; emp <= Empire8; emp++) {
    if (empireActive(emp) && empirePlayer(emp)) empiresToMove.add(emp);
  }
  G.empiresToMove = empiresToMove;
}
