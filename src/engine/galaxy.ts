/**
 * Galaxy map: mine-scouting flags of the sectors.
 *
 * Translated from GALAXY.PAS (procedures SetMineScout / ClrMineScout only).
 * Based in part on Anacreon: Reconstruction 4021,
 * copyright (c) 1988-2003 George Moromisato. All rights reserved.
 *
 * The rest of the Pascal unit lives elsewhere:
 *  - MaxSizeOfGalaxy, Coordinate, XYCoord, Location, SectorRecord, Limbo, NoSRMField: types.ts
 *    (re-exported below for convenience);
 *  - the variables Sector and SizeOfGalaxy: `G.sector[x][y]` and `G.sizeOfGalaxy` (state.ts);
 *  - InitializeSector: `initializeSector` in state.ts;
 *  - CleanUpSector (heap release) and LoadSector / SaveSector (file I/O): not ported.
 */
import { G } from './state';
import { Empire, XYCoord } from './types';

export type { Coordinate, XYCoord, Location, SectorRecord } from './types';
export { MaxSizeOfGalaxy, Limbo, NoSRMField } from './types';

/** `PROCEDURE SetMineScout(Emp: Empire; XY: XYCoord)` — adds emp to the sector's mineScout set (emp now knows about the mine there). */
export function setMineScout(emp: Empire, xyc: XYCoord): void {
  G.sector[xyc.x][xyc.y].mineScout.add(emp);
}

/** `PROCEDURE ClrMineScout(XY: XYCoord)` — empties the sector's mineScout set. */
export function clrMineScout(xyc: XYCoord): void {
  G.sector[xyc.x][xyc.y].mineScout = new Set();
}
