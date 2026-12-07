/**
 * Where the player's launched probes will look.
 *
 * A probe scans its target sector and the eight sectors around it, in a fixed
 * order, and stops scanning as soon as it looks into a dark nebula
 * (INTRFACE.PAS ProbeScout). This reproduces that order without touching the
 * game state or the dice, so the map can shade what is already covered.
 */
import { G } from '../../engine/state';
import { Empire, XYCoord, xy, NoDir, Nw, DarkNebula, PInTrans, PReady, NoOfProbesPerEmpire } from '../../engine/types';
import { DirX, DirY } from '../../engine/datacnst';
import { inGalaxy, sameXY } from '../../engine/misc';
import { getNebula } from '../../engine/primintr';

/** The sectors a probe sent to `target` will scan, in scanning order. */
export function probeCoverage(target: XYCoord): XYCoord[] {
  const out: XYCoord[] = [];
  for (let dir = NoDir; dir <= Nw; dir++) {
    const x = target.x + DirX[dir];
    const y = target.y + DirY[dir];
    if (!inGalaxy(x, y)) continue;
    const s = xy(x, y);
    out.push(s);
    if (getNebula(s) === DarkNebula) break;
  }
  return out;
}

/** Probes the empire has launched this year that have not reported yet. */
export function probesInFlight(emp: Empire): { target: XYCoord; cover: XYCoord[] }[] {
  const out: { target: XYCoord; cover: XYCoord[] }[] = [];
  const probes = G.universe.empireData[emp].probe;
  for (let i = 1; i <= NoOfProbesPerEmpire; i++) {
    const p = probes[i];
    if (p && p.status === PInTrans) out.push({ target: p.dest, cover: probeCoverage(p.dest) });
  }
  return out;
}

/** How many probes the empire can still launch this year. */
export function probesLeft(emp: Empire): number {
  let n = 0;
  const probes = G.universe.empireData[emp].probe;
  for (let i = 1; i <= NoOfProbesPerEmpire; i++) if (probes[i] && probes[i].status === PReady) n++;
  return n;
}

/** True if a launched probe will already scan this sector. */
export function coveredByProbe(emp: Empire, s: XYCoord): boolean {
  return probesInFlight(emp).some((p) => p.cover.some((c) => sameXY(c, s)));
}
