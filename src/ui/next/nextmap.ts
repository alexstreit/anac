/**
 * The redesigned galaxy map: drawn symbols instead of text-mode glyphs.
 *
 * Same visibility rules as the classic map (what an empire knows is a game
 * rule); only the presentation differs:
 *   - one colour per empire, with the viewer's own things outlined in white
 *   - worlds are discs (capitals ringed), unexplored worlds are hollow "?"
 *   - starbases are squares, stargates diamonds, construction sites dashed boxes
 *   - fleets are arrowheads: yours on the left of the sector, others on the right
 *   - nebulae are shaded cells (the darker, the denser); minefields are hatched
 */
import { G } from '../../engine/state';
import {
  Empire, XYCoord, xy, Pln, Base, NoNeb, DarkNebula, DenseNebula, NebulaTypes, Indep, CapTyp,
  MaxNoOfFleets, MaxNoOfStarbases, MaxNoOfStargates, MaxNoOfConstrSites,
} from '../../engine/types';
import { GalaxyMap, GridSep } from '../map';
import { TypeStr } from '../../engine/datacnst';
import { ClassName } from '../commands/worlds';

/** Empire colours (index = Empire ordinal; last = independent). Chosen to stay distinct for common colour-vision deficiencies. */
export const EMPIRE_COLORS = ['#4cc9f0', '#ff6b9d', '#ffd166', '#5eead4', '#ff9f43', '#b69cff', '#a3e635', '#f4a6ff', '#9aa5b8'];

export function empireColor(e: Empire): string {
  return EMPIRE_COLORS[e] ?? EMPIRE_COLORS[Indep];
}

const C = {
  bg: '#070b16',
  grid: 'rgba(120,140,190,0.13)',
  gridMajor: 'rgba(120,140,190,0.28)',
  axis: '#7f8db0',
  nebula: ['', 'rgba(150,90,220,0.16)', 'rgba(150,90,220,0.30)', 'rgba(150,90,220,0.50)'],
  unexplored: '#6b7896',
  label: '#cfd8ee',
  cursor: '#ffffff',
  routeOwn: 'rgba(120,220,255,0.75)',
};

export class NextMap extends GalaxyMap {
  /** Draw the class name under scouted worlds. */
  showClasses = true;

  protected override measure(): void {
    // Square sectors: cell = 1.8 x the "zoom" value the base class tracks.
    this.charW = this.fontPx * 0.6;
    this.rowH = this.fontPx * 1.8;
  }

  override fit(): void {
    const rect = this.canvas.getBoundingClientRect();
    if (!rect.width || !G.sizeOfGalaxy) return;
    const cell = Math.min(rect.width, rect.height) / (G.sizeOfGalaxy + 2);
    this.fontPx = Math.max(7, Math.min(40, Math.floor(cell / 1.8)));
    this.measure();
    this.center(xy(Math.ceil(G.sizeOfGalaxy / 2), Math.ceil(G.sizeOfGalaxy / 2)));
  }

  override draw(): void {
    const c = this.canvas;
    const rect = c.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(1, Math.round(rect.width * dpr));
    const hgt = Math.max(1, Math.round(rect.height * dpr));
    if (c.width !== w || c.height !== hgt) {
      c.width = w;
      c.height = hgt;
    }
    const ctx = this.ctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, rect.width, rect.height);
    const n = G.sizeOfGalaxy;
    if (!n) return;
    this.measure();

    const cell = this.rowH;
    const player = this.player;
    const cap = this.capitalXY();
    const U = G.universe;
    const ox = this.originX;
    const oy = this.originY;
    const x0 = Math.max(1, Math.floor(ox / cell));
    const x1 = Math.min(n, Math.ceil((ox + rect.width) / cell));
    const y0 = Math.max(1, Math.floor(oy / cell));
    const y1 = Math.min(n, Math.ceil((oy + rect.height) / cell));
    const px = (x: number): number => x * cell - ox;
    const py = (y: number): number => y * cell - oy;
    const mid = (p: XYCoord): [number, number] => [px(p.x) + cell / 2, py(p.y) + cell / 2];
    const inView = (p: XYCoord): boolean => p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1;
    const font = "600 %px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
    const setFont = (size: number): void => { ctx.font = font.replace('%', String(Math.round(size))); };

    // Galaxy bounds
    ctx.strokeStyle = C.gridMajor;
    ctx.lineWidth = 1;
    ctx.strokeRect(px(1) + 0.5, py(1) + 0.5, n * cell, n * cell);

    // Nebulae and minefields
    for (let x = x0; x <= x1; x++) {
      for (let y = y0; y <= y1; y++) {
        const s = G.sector[x][y];
        const neb = (s.special % 16) as NebulaTypes;
        if (neb !== NoNeb) {
          ctx.fillStyle = C.nebula[neb];
          ctx.fillRect(px(x), py(y), cell + 0.5, cell + 0.5);
          if (neb === DenseNebula && cell >= 14) {
            // impassable: mark with a subtle cross-hatch so it is not shade-only
            ctx.strokeStyle = 'rgba(200,160,255,0.25)';
            ctx.beginPath();
            ctx.moveTo(px(x), py(y) + cell);
            ctx.lineTo(px(x) + cell, py(y));
            ctx.stroke();
          } else if (neb === DarkNebula && cell >= 14) {
            ctx.fillStyle = 'rgba(200,160,255,0.25)';
            ctx.fillRect(px(x) + cell / 2 - 1, py(y) + cell / 2 - 1, 2, 2);
          }
        }
        const mineEmp = Math.trunc(s.special / 16) as Empire;
        if (s.mineScout.has(player) || mineEmp === player) {
          ctx.strokeStyle = mineEmp === player ? '#ffffff' : '#ff6b6b';
          ctx.lineWidth = 1.5;
          const m = cell * 0.2;
          ctx.beginPath();
          ctx.moveTo(px(x) + m, py(y) + m); ctx.lineTo(px(x) + cell - m, py(y) + cell - m);
          ctx.moveTo(px(x) + cell - m, py(y) + m); ctx.lineTo(px(x) + m, py(y) + cell - m);
          ctx.stroke();
          ctx.lineWidth = 1;
        }
      }
    }

    // Grid: every 5 sectors, anchored on the capital (coordinates are relative to it)
    ctx.lineWidth = 1;
    for (let x = x0; x <= x1 + 1; x++) {
      if ((x - cap.x) % GridSep !== 0) continue;
      ctx.strokeStyle = x === cap.x ? C.gridMajor : C.grid;
      ctx.beginPath();
      ctx.moveTo(Math.round(px(x) + cell / 2) + 0.5, Math.max(0, py(1)));
      ctx.lineTo(Math.round(px(x) + cell / 2) + 0.5, Math.min(rect.height, py(n + 1)));
      ctx.stroke();
    }
    for (let y = y0; y <= y1 + 1; y++) {
      if ((y - cap.y) % GridSep !== 0) continue;
      ctx.strokeStyle = y === cap.y ? C.gridMajor : C.grid;
      ctx.beginPath();
      ctx.moveTo(Math.max(0, px(1)), Math.round(py(y) + cell / 2) + 0.5);
      ctx.lineTo(Math.min(rect.width, px(n + 1)), Math.round(py(y) + cell / 2) + 0.5);
      ctx.stroke();
    }

    // Sectors that probes already on their way will scan
    const probes = this.overlay.probes ?? [];
    if (probes.length) {
      const seen = new Set<number>();
      ctx.fillStyle = 'rgba(255,209,102,0.10)';
      for (const pr of probes) {
        for (const s of pr.cover) {
          const k = s.x * 1000 + s.y;
          if (seen.has(k) || !inView(s)) continue;
          seen.add(k);
          ctx.fillRect(px(s.x), py(s.y), cell, cell);
        }
      }
      // outline each probe's area (dotted, so it is not shade-only) and mark the target
      ctx.strokeStyle = 'rgba(255,209,102,0.75)';
      ctx.lineWidth = 1.5;
      for (const pr of probes) {
        const xs = pr.cover.map((s) => s.x);
        const ys = pr.cover.map((s) => s.y);
        const ax = Math.min(...xs), bx = Math.max(...xs), ay = Math.min(...ys), by = Math.max(...ys);
        ctx.setLineDash([2, 4]);
        ctx.strokeRect(px(ax) + 1, py(ay) + 1, (bx - ax + 1) * cell - 2, (by - ay + 1) * cell - 2);
        ctx.setLineDash([]);
        if (inView(pr.target)) {
          const tx = px(pr.target.x) + cell - Math.max(5, cell * 0.2);
          const ty = py(pr.target.y) + cell - Math.max(5, cell * 0.2);
          const r = Math.max(3, cell * 0.11);
          ctx.fillStyle = '#ffd166';
          ctx.beginPath();
          ctx.moveTo(tx, ty - r); ctx.lineTo(tx + r, ty); ctx.lineTo(tx, ty + r); ctx.lineTo(tx - r, ty);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = 'rgba(255,209,102,0.10)';
        }
      }
      ctx.lineWidth = 1;
    }

    // Recurring routes: the whole circuit, as a thin solid line with a dot at each stop
    for (const rt of this.overlay.routes ?? []) {
      if (rt.points.length < 2) continue;
      ctx.strokeStyle = 'rgba(126,226,168,0.55)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      rt.points.forEach((pt, i) => {
        const [x, y] = mid(pt);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      });
      if (rt.loop) ctx.closePath();
      ctx.stroke();
      ctx.fillStyle = 'rgba(126,226,168,0.9)';
      for (const pt of rt.points) {
        const [x, y] = mid(pt);
        ctx.beginPath();
        ctx.arc(x + cell * 0.32, y + cell * 0.32, Math.max(2, cell * 0.07), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.lineWidth = 1;
    }

    // Routes of the player's moving fleets and bases
    if (this.showCourses) {
      for (const cse of this.overlay.courses ?? []) {
        const [ax, ay] = mid(cse.from);
        const [bx, by] = mid(cse.to);
        ctx.strokeStyle = C.routeOwn;
        ctx.setLineDash([5, 5]);
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(bx, by);
        ctx.stroke();
        ctx.setLineDash([]);
        const ang = Math.atan2(by - ay, bx - ax);
        const r = Math.max(5, cell * 0.22);
        ctx.fillStyle = C.routeOwn;
        ctx.beginPath();
        ctx.moveTo(bx, by);
        ctx.lineTo(bx - r * Math.cos(ang - 0.45), by - r * Math.sin(ang - 0.45));
        ctx.lineTo(bx - r * Math.cos(ang + 0.45), by - r * Math.sin(ang + 0.45));
        ctx.closePath();
        ctx.fill();
        ctx.lineWidth = 1;
      }
    }

    const R = Math.max(3, cell * 0.27);
    const outlineOwn = (own: boolean): void => {
      if (own) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = Math.max(1.5, cell * 0.06);
        ctx.stroke();
        ctx.lineWidth = 1;
      }
    };

    const classLabels: [number, number, string][] = [];
    // Worlds
    for (let i = 1; i <= G.noOfPlanets; i++) {
      const p = U.planet[i];
      if (!inView(p.xy)) continue;
      const [cx, cy] = mid(p.xy);
      if (p.knownBy.has(player)) {
        const own = p.emp === player;
        ctx.fillStyle = empireColor(p.emp);
        ctx.beginPath();
        ctx.arc(cx, cy, R, 0, Math.PI * 2);
        ctx.fill();
        outlineOwn(own);
        if (cell >= 22) {
          // designation letter (the original game's map symbol for the world type)
          setFont(R * 1.25);
          ctx.fillStyle = '#04121d';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(TypeStr[p.typ], cx, cy + R * 0.06);
        }
        if (own || p.scoutedBy.has(player)) classLabels.push([cx, cy, ClassName[p.cls] ?? '']);
        if (p.typ === CapTyp) {
          ctx.strokeStyle = empireColor(p.emp);
          ctx.lineWidth = Math.max(1.5, cell * 0.05);
          ctx.beginPath();
          ctx.arc(cx, cy, R * 1.55, 0, Math.PI * 2);
          ctx.stroke();
          ctx.lineWidth = 1;
        }
      } else if (G.sector[p.xy.x][p.xy.y].special % 16 === NoNeb) {
        ctx.strokeStyle = C.unexplored;
        ctx.lineWidth = 1.5;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.arc(cx, cy, R * 0.9, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.lineWidth = 1;
        if (cell >= 22) {
          setFont(cell * 0.3);
          ctx.fillStyle = C.unexplored;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('?', cx, cy + 0.5);
        }
      }
    }
    // Starbases (squares)
    for (let i = 1; i <= MaxNoOfStarbases; i++) {
      if (!G.setOfActiveStarbases.has(i)) continue;
      const b = U.starbase[i];
      if (!inView(b.xy) || !b.knownBy.has(player)) continue;
      const [cx, cy] = mid(b.xy);
      ctx.fillStyle = empireColor(b.emp);
      ctx.beginPath();
      ctx.rect(cx - R * 0.85, cy - R * 0.85, R * 1.7, R * 1.7);
      ctx.fill();
      outlineOwn(b.emp === player);
    }
    // Stargates (diamonds)
    for (let i = 1; i <= MaxNoOfStargates; i++) {
      if (!G.setOfActiveGates.has(i)) continue;
      const g = U.stargate[i];
      if (!inView(g.xy) || !g.knownBy.has(player)) continue;
      const [cx, cy] = mid(g.xy);
      ctx.strokeStyle = empireColor(g.emp);
      ctx.lineWidth = Math.max(2, cell * 0.08);
      ctx.beginPath();
      ctx.moveTo(cx, cy - R); ctx.lineTo(cx + R, cy); ctx.lineTo(cx, cy + R); ctx.lineTo(cx - R, cy);
      ctx.closePath();
      ctx.stroke();
      ctx.lineWidth = 1;
    }
    // Construction sites (dashed boxes)
    for (let i = 1; i <= MaxNoOfConstrSites; i++) {
      if (!G.setOfActiveConstructionSites.has(i)) continue;
      const s = U.constr[i];
      if (!inView(s.xy) || !s.knownBy.has(player)) continue;
      const [cx, cy] = mid(s.xy);
      ctx.strokeStyle = empireColor(s.emp);
      ctx.lineWidth = 1.5;
      ctx.setLineDash([3, 2]);
      ctx.strokeRect(cx - R * 0.8, cy - R * 0.8, R * 1.6, R * 1.6);
      ctx.setLineDash([]);
      ctx.lineWidth = 1;
    }

    // Fleets: own = arrowhead pointing right at the left edge; others = pointing down at the right edge
    const drawn = new Set<number>();
    const fr = Math.max(3.5, cell * 0.17);
    for (let i = 1; i <= MaxNoOfFleets; i++) {
      if (!G.setOfActiveFleets.has(i)) continue;
      const f = U.fleet[i];
      if (!f || !inView(f.xy)) continue;
      const own = f.emp === player;
      if (!own && !f.knownBy.has(player)) continue;
      const k = (f.xy.x * 1000 + f.xy.y) * 2 + (own ? 0 : 1);
      if (drawn.has(k)) continue;
      drawn.add(k);
      const fx = px(f.xy.x) + (own ? fr * 1.1 : cell - fr * 1.1);
      const fy = py(f.xy.y) + fr * 1.2;
      ctx.fillStyle = own ? empireColor(player) : f.scoutedBy.has(player) ? empireColor(f.emp) : '#d0d6e6';
      ctx.beginPath();
      if (own) {
        ctx.moveTo(fx + fr, fy); ctx.lineTo(fx - fr, fy - fr * 0.85); ctx.lineTo(fx - fr * 0.4, fy); ctx.lineTo(fx - fr, fy + fr * 0.85);
      } else {
        ctx.moveTo(fx, fy + fr); ctx.lineTo(fx - fr * 0.85, fy - fr); ctx.lineTo(fx, fy - fr * 0.4); ctx.lineTo(fx + fr * 0.85, fy - fr);
      }
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = own ? '#ffffff' : C.bg;
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // Labels under worlds: the player's name for it, else its class (when scouted).
    if (cell >= 26) {
      setFont(Math.max(9, Math.min(13, cell * 0.3)));
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      const named = new Map<number, string>();
      if (this.showNames) {
        for (const nm of U.empireData[player].names) {
          let p: XYCoord | null = null;
          if (nm.coord.id.objTyp === Pln) p = U.planet[nm.coord.id.index].xy;
          else if (nm.coord.id.objTyp === Base && G.setOfActiveStarbases.has(nm.coord.id.index)) p = U.starbase[nm.coord.id.index].xy;
          if (!p || !inView(p) || nm.name === '') continue;
          named.set(p.x * 1000 + p.y, nm.name);
        }
      }
      // Labels of neighbouring worlds would run into each other: a label that would overlap one
      // already drawn is left out (select the world to see it).
      const taken: [number, number, number][] = [];
      const put = (cx: number, cy: number, text: string, color: string): void => {
        const tw = ctx.measureText(text).width;
        const row = Math.round(cy);
        const l = cx - tw / 2 - 4;
        const r = cx + tw / 2 + 4;
        if (taken.some(([ty, tl, tr]) => Math.abs(ty - row) < 4 && l < tr && r > tl)) return;
        taken.push([row, l, r]);
        ctx.fillStyle = 'rgba(7,11,22,0.78)';
        const top = cy + cell * 0.5 + 1; // just below the sector, clear of the cursor box and capital ring
        ctx.fillRect(cx - tw / 2 - 3, top - 1, tw + 6, Math.min(16, cell * 0.38) + 2);
        ctx.fillStyle = color;
        ctx.fillText(text, cx, top);
      };
      const done = new Set<number>();
      if (this.showClasses) {
        for (const [cx, cy, text] of classLabels) {
          const k = Math.round((cx + ox - cell / 2) / cell) * 1000 + Math.round((cy + oy - cell / 2) / cell);
          const nm = named.get(k);
          done.add(k);
          // When the world has a name and there is room, show both.
          put(cx, cy, nm ? (cell >= 44 ? `${nm} · ${text}` : nm) : text, nm ? C.label : '#aab4cf');
        }
      }
      for (const [k, nm] of named) {
        if (done.has(k)) continue;
        const x = Math.trunc(k / 1000);
        const y = k % 1000;
        put(px(x) + cell / 2, py(y) + cell / 2, nm, C.label);
      }
    }

    for (const m of this.overlay.marks ?? []) {
      ctx.strokeStyle = '#5eead4';
      ctx.strokeRect(px(m.x) + 2.5, py(m.y) + 2.5, cell - 5, cell - 5);
    }

    // Axis labels
    setFont(Math.max(9, Math.min(12, cell * 0.4)));
    ctx.fillStyle = C.axis;
    ctx.textBaseline = 'top';
    ctx.textAlign = 'center';
    for (let x = x0; x <= x1; x++) {
      if ((x - cap.x) % GridSep === 0) ctx.fillText(String(x - cap.x), px(x) + cell / 2, 4);
    }
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    for (let y = y0; y <= y1; y++) {
      if ((y - cap.y) % GridSep === 0) ctx.fillText(String(cap.y - y), 4, py(y) + cell / 2);
    }

    // Cursor
    ctx.strokeStyle = C.cursor;
    ctx.lineWidth = 2;
    const r = Math.max(3, cell * 0.12);
    const cxp = px(this.cursor.x) + 1;
    const cyp = py(this.cursor.y) + 1;
    ctx.beginPath();
    ctx.roundRect(cxp, cyp, cell - 2, cell - 2, r);
    ctx.stroke();
    ctx.lineWidth = 1;
  }
}
