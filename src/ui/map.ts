/**
 * The galaxy map (the original's scan window, MAPWIND.PAS), drawn on a canvas.
 *
 * Like the original, each sector is three text columns wide:
 *   [player fleet marker][world / object glyph][enemy fleet marker]
 * and the dotted grid is anchored on the viewing empire's capital. What is drawn
 * follows the original's visibility rules (KnownBy / mine scouting) exactly.
 *
 * Based in part on Anacreon: Reconstruction 4021,
 * copyright (c) 1988-2003 George Moromisato. All rights reserved.
 */
import { G } from '../engine/state';
import {
  Empire, XYCoord, xy, Pln, Base, NoNeb, Nebula, DarkNebula, DenseNebula, NebulaTypes,
  MaxNoOfFleets, MaxNoOfStarbases, MaxNoOfStargates, MaxNoOfConstrSites,
} from '../engine/types';
import { TypeStr, BaseTypeData, GateTypeData } from '../engine/datacnst';

export const GridSep = 5;

const COLORS = {
  background: '#000000',
  player: '#ffffff',
  playerFleet: '#ffffff',
  enemy: '#aaaaaa',
  unscouted: '#ff5555',
  nebula: '#aa00aa',
  grid: '#4a4a4a',
  name: '#55ffff',
  cursor: '#ffff55',
  dest: '#55ff55',
  axis: '#6c7390',
  range: 'rgba(85,255,85,0.35)',
};

const NebulaChar: Record<NebulaTypes, string> = {
  [NoNeb]: ' ',
  [Nebula]: '░', // ░
  [DarkNebula]: '▒', // ▒
  [DenseNebula]: '▓', // ▓
};
const MineChar = '+';
const PlayerFleetChar = '►'; // ►
const EnemyFleetChar = '▼'; // ▼
const ConsChar = '#';
const UnkPlanetChar = 'p';
const DotChar = '·'; // ·

export interface MapOverlay {
  /** Lines drawn from → to (e.g. fleet courses). */
  courses?: { from: XYCoord; to: XYCoord; own: boolean }[];
  /** Sectors to ring (e.g. valid targets). */
  marks?: XYCoord[];
  /** Recurring fleet routes: the stops in order; `loop` closes the circuit. */
  routes?: { points: XYCoord[]; loop: boolean }[];
  /** Probes on their way: the target sector and every sector the probe will scan. */
  probes?: { target: XYCoord; cover: XYCoord[] }[];
}

export interface MapCallbacks {
  onClick(sector: XYCoord, ev: MouseEvent): void;
  onHover(sector: XYCoord | null, clientX: number, clientY: number): void;
  onCursor?(sector: XYCoord): void;
}

export class GalaxyMap {
  readonly canvas: HTMLCanvasElement;
  protected ctx: CanvasRenderingContext2D;
  protected cb: MapCallbacks;
  protected player: Empire = 0;

  /** font size in CSS px (zoom) */
  protected fontPx = 16;
  protected charW = 9.6;
  protected rowH = 18;
  /** top-left of the view in map pixels */
  protected originX = 0;
  protected originY = 0;
  cursor: XYCoord = xy(1, 1);
  showNames = true;
  showCourses = true;
  overlay: MapOverlay = {};

  protected drag: { x: number; y: number; ox: number; oy: number; moved: boolean } | null = null;
  protected pinch: { d: number; font: number } | null = null;
  protected pointers = new Map<number, { x: number; y: number }>();
  protected ro: ResizeObserver;
  protected raf = 0;

  constructor(cb: MapCallbacks) {
    this.cb = cb;
    this.canvas = document.createElement('canvas');
    this.canvas.tabIndex = 0;
    this.canvas.setAttribute('aria-label', 'Galaxy map. Arrow keys move the cursor, Enter selects.');
    this.ctx = this.canvas.getContext('2d')!;
    // Keep the same sector in the middle when the pane changes size.
    let lastW = 0;
    let lastH = 0;
    this.ro = new ResizeObserver(() => {
      const r = this.canvas.getBoundingClientRect();
      if (lastW && lastH) {
        this.originX -= (r.width - lastW) / 2;
        this.originY -= (r.height - lastH) / 2;
      }
      lastW = r.width;
      lastH = r.height;
      this.requestDraw();
    });
    this.ro.observe(this.canvas);
    this.bind();
    this.measure();
  }

  destroy(): void {
    this.ro.disconnect();
    cancelAnimationFrame(this.raf);
  }

  setPlayer(p: Empire): void {
    this.player = p;
  }

  protected get cellW(): number {
    return this.charW * 3;
  }

  protected measure(): void {
    this.ctx.font = `${this.fontPx}px ${getComputedStyle(document.documentElement).getPropertyValue('--mono') || 'monospace'}`;
    this.charW = Math.max(4, this.ctx.measureText('M').width);
    this.rowH = Math.round(this.fontPx * 1.2);
  }

  /* ----------------------------------------------------------- view */

  get zoom(): number {
    return this.fontPx;
  }

  setZoom(fontPx: number, anchorX?: number, anchorY?: number): void {
    const f = Math.max(7, Math.min(40, fontPx));
    if (f === this.fontPx) return;
    const rect = this.canvas.getBoundingClientRect();
    const ax = anchorX ?? rect.width / 2;
    const ay = anchorY ?? rect.height / 2;
    const mx = (this.originX + ax) / this.cellW;
    const my = (this.originY + ay) / this.rowH;
    this.fontPx = f;
    this.measure();
    this.originX = mx * this.cellW - ax;
    this.originY = my * this.rowH - ay;
    this.requestDraw();
  }

  /** Zoom so the whole galaxy fits. */
  fit(): void {
    const rect = this.canvas.getBoundingClientRect();
    if (!rect.width || !G.sizeOfGalaxy) return;
    const n = G.sizeOfGalaxy + 2;
    const byW = rect.width / (n * 3 * 0.6);
    const byH = rect.height / (n * 1.2);
    this.fontPx = Math.max(7, Math.min(40, Math.floor(Math.min(byW, byH))));
    this.measure();
    this.originX = (this.cellW * (G.sizeOfGalaxy + 2)) / 2 - rect.width / 2 - this.cellW / 2 + this.cellW;
    this.originY = (this.rowH * (G.sizeOfGalaxy + 2)) / 2 - rect.height / 2 - this.rowH / 2 + this.rowH;
    this.center(xy(Math.ceil(G.sizeOfGalaxy / 2), Math.ceil(G.sizeOfGalaxy / 2)));
  }

  center(s: XYCoord): void {
    const rect = this.canvas.getBoundingClientRect();
    this.originX = (s.x + 0.5) * this.cellW - rect.width / 2;
    this.originY = (s.y + 0.5) * this.rowH - rect.height / 2;
    this.requestDraw();
  }

  /** Make sure a sector is on screen (scrolls only if needed). */
  reveal(s: XYCoord): void {
    const rect = this.canvas.getBoundingClientRect();
    const px = s.x * this.cellW - this.originX;
    const py = s.y * this.rowH - this.originY;
    if (px < this.cellW * 2 || py < this.rowH * 2 || px > rect.width - this.cellW * 2 || py > rect.height - this.rowH * 2) {
      this.center(s);
    } else this.requestDraw();
  }

  setCursor(s: XYCoord, reveal = true): void {
    const n = G.sizeOfGalaxy;
    this.cursor = xy(Math.max(1, Math.min(n, s.x)), Math.max(1, Math.min(n, s.y)));
    this.cb.onCursor?.(this.cursor);
    if (reveal) this.reveal(this.cursor);
    else this.requestDraw();
  }

  /** Centre of a sector in canvas CSS pixels. */
  sectorCenter(s: XYCoord): [number, number] {
    return [(s.x + 0.5) * this.cellW - this.originX, (s.y + 0.5) * this.rowH - this.originY];
  }

  /** Scroll the view by a number of CSS pixels. */
  panBy(dx: number, dy: number): void {
    this.originX += dx;
    this.originY += dy;
    this.requestDraw();
  }

  sectorAt(clientX: number, clientY: number): XYCoord | null {
    const rect = this.canvas.getBoundingClientRect();
    const x = Math.floor((clientX - rect.left + this.originX) / this.cellW);
    const y = Math.floor((clientY - rect.top + this.originY) / this.rowH);
    if (x < 1 || y < 1 || x > G.sizeOfGalaxy || y > G.sizeOfGalaxy) return null;
    return xy(x, y);
  }

  /* --------------------------------------------------------- events */

  protected bind(): void {
    const c = this.canvas;
    c.addEventListener('pointerdown', (ev) => {
      c.setPointerCapture(ev.pointerId);
      this.pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      if (this.pointers.size === 2) {
        const [a, b] = [...this.pointers.values()];
        this.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), font: this.fontPx };
        this.drag = null;
      } else {
        this.drag = { x: ev.clientX, y: ev.clientY, ox: this.originX, oy: this.originY, moved: false };
      }
    });
    c.addEventListener('pointermove', (ev) => {
      if (this.pointers.has(ev.pointerId)) this.pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      if (this.pinch && this.pointers.size === 2) {
        const [a, b] = [...this.pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        const rect = c.getBoundingClientRect();
        this.setZoom(Math.round(this.pinch.font * (d / this.pinch.d)), (a.x + b.x) / 2 - rect.left, (a.y + b.y) / 2 - rect.top);
        return;
      }
      if (this.drag) {
        const dx = ev.clientX - this.drag.x;
        const dy = ev.clientY - this.drag.y;
        if (!this.drag.moved && Math.hypot(dx, dy) > 5) this.drag.moved = true;
        if (this.drag.moved) {
          this.originX = this.drag.ox - dx;
          this.originY = this.drag.oy - dy;
          this.requestDraw();
          this.cb.onHover(null, 0, 0);
          return;
        }
      }
      if (ev.pointerType === 'mouse') this.cb.onHover(this.sectorAt(ev.clientX, ev.clientY), ev.clientX, ev.clientY);
    });
    const up = (ev: PointerEvent): void => {
      this.pointers.delete(ev.pointerId);
      if (this.pinch) {
        if (this.pointers.size < 2) this.pinch = null;
        this.drag = null;
        return;
      }
      const d = this.drag;
      this.drag = null;
      if (d && !d.moved && ev.type === 'pointerup') {
        const s = this.sectorAt(ev.clientX, ev.clientY);
        if (s) {
          this.setCursor(s, false);
          this.cb.onClick(s, ev);
        }
      }
    };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    c.addEventListener('pointerleave', () => this.cb.onHover(null, 0, 0));
    c.addEventListener(
      'wheel',
      (ev) => {
        ev.preventDefault();
        const rect = c.getBoundingClientRect();
        if (ev.ctrlKey || ev.metaKey || !ev.shiftKey) {
          this.setZoom(this.fontPx + (ev.deltaY < 0 ? 1 : -1), ev.clientX - rect.left, ev.clientY - rect.top);
        } else {
          this.originX += ev.deltaY;
          this.requestDraw();
        }
      },
      { passive: false },
    );
    c.addEventListener('keydown', (ev) => {
      const step = ev.shiftKey ? GridSep : 1;
      let { x, y } = this.cursor;
      switch (ev.key) {
        case 'ArrowLeft': x -= step; break;
        case 'ArrowRight': x += step; break;
        case 'ArrowUp': y -= step; break;
        case 'ArrowDown': y += step; break;
        case 'Home': x -= step; y -= step; break;
        case 'PageUp': x += step; y -= step; break;
        case 'End': x -= step; y += step; break;
        case 'PageDown': x += step; y += step; break;
        case 'Enter':
        case ' ':
          ev.preventDefault();
          this.cb.onClick(this.cursor, new MouseEvent('click'));
          return;
        case '+':
        case '=':
          this.setZoom(this.fontPx + 2);
          return;
        case '-':
          this.setZoom(this.fontPx - 2);
          return;
        default:
          return;
      }
      ev.preventDefault();
      this.setCursor(xy(x, y));
    });
  }

  /* ----------------------------------------------------------- draw */

  /** Height in CSS px at the bottom of the canvas that something else covers (a sheet). */
  viewInsetBottom = 0;

  /**
   * Keep the galaxy inside the visible part of the canvas: when it is larger than the
   * view you cannot scroll past its edge (beyond a small margin); when it is smaller it
   * sits in the middle. Stops screen space being wasted on the void outside the galaxy.
   */
  protected clampView(): void {
    const n = G.sizeOfGalaxy;
    if (!n) return;
    const rect = this.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const margin = this.rowH * 1.2;
    const clampAxis = (origin: number, cell: number, view: number): number => {
      const lo = cell - margin; // galaxy starts at sector 1
      const hi = (n + 1) * cell - view + margin;
      if (hi <= lo) return (lo + hi) / 2; // galaxy smaller than the view: centre it
      return Math.max(lo, Math.min(hi, origin));
    };
    this.originX = clampAxis(this.originX, this.cellW, rect.width);
    this.originY = clampAxis(this.originY, this.rowH, Math.max(this.rowH * 3, rect.height - this.viewInsetBottom));
  }

  requestDraw(): void {
    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame(() => {
      this.clampView();
      this.draw();
    });
  }

  protected capitalXY(): XYCoord {
    const cap = G.universe.empireData[this.player]?.capital;
    if (cap) {
      if (cap.objTyp === Pln) return G.universe.planet[cap.index].xy;
      if (cap.objTyp === Base) return G.universe.starbase[cap.index].xy;
    }
    return xy(0, 0);
  }

  draw(): void {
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
    ctx.fillStyle = COLORS.background;
    ctx.fillRect(0, 0, rect.width, rect.height);
    const n = G.sizeOfGalaxy;
    if (!n) return;

    this.measure();
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    const player = this.player;
    const cap = this.capitalXY();
    const cw = this.charW;
    const cellW = this.cellW;
    const rowH = this.rowH;
    const x0 = Math.max(1, Math.floor(this.originX / cellW));
    const x1 = Math.min(n, Math.ceil((this.originX + rect.width) / cellW));
    const y0 = Math.max(1, Math.floor(this.originY / rowH));
    const y1 = Math.min(n, Math.ceil((this.originY + rect.height) / rowH));

    const put = (ch: string, x: number, y: number, col: 0 | 1 | 2, color: string): void => {
      if (ch === ' ') return;
      ctx.fillStyle = color;
      ctx.fillText(ch, x * cellW - this.originX + cw * (col + 0.5), y * rowH - this.originY + rowH / 2);
    };

    // What occupies each visible sector (world glyph column), so names know where they fit.
    const U = G.universe;
    const worldCh = new Map<number, [string, string]>();
    const key = (x: number, y: number): number => x * 1000 + y;

    // Grid + nebula + mines
    for (let x = x0; x <= x1; x++) {
      for (let y = y0; y <= y1; y++) {
        const s = G.sector[x][y];
        const neb = (s.special % 16) as NebulaTypes;
        const mineEmp = Math.trunc(s.special / 16) as Empire;
        const mined = s.mineScout.has(player) || mineEmp === player;
        const onV = (x - cap.x) % GridSep === 0;
        const onH = (y - cap.y) % GridSep === 0;
        if (neb !== NoNeb) {
          put(NebulaChar[neb], x, y, 0, COLORS.nebula);
          put(NebulaChar[neb], x, y, 2, COLORS.nebula);
          if (mined) worldCh.set(key(x, y), [MineChar, mineEmp === player ? COLORS.player : COLORS.enemy]);
          else put(NebulaChar[neb], x, y, 1, COLORS.nebula);
        } else {
          if (onH && onV) {
            put('─', x, y, 0, COLORS.grid);
            put('─', x, y, 2, COLORS.grid);
            if (!mined) put('┼', x, y, 1, COLORS.grid);
          } else if ((onH || onV) && !mined) put(DotChar, x, y, 1, COLORS.grid);
          if (mined) worldCh.set(key(x, y), [MineChar, mineEmp === player ? COLORS.player : COLORS.enemy]);
        }
      }
    }
    const inView = (p: XYCoord): boolean => p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1;

    // Planets
    for (let i = 1; i <= G.noOfPlanets; i++) {
      const p = U.planet[i];
      if (!inView(p.xy)) continue;
      if (p.knownBy.has(player)) {
        worldCh.set(key(p.xy.x, p.xy.y), [TypeStr[p.typ], p.emp === player ? COLORS.player : COLORS.enemy]);
      } else if (G.sector[p.xy.x][p.xy.y].special % 16 === NoNeb) {
        worldCh.set(key(p.xy.x, p.xy.y), [UnkPlanetChar, COLORS.unscouted]);
      }
    }
    // Starbases, gates, construction sites
    for (let i = 1; i <= MaxNoOfStarbases; i++) {
      if (!G.setOfActiveStarbases.has(i)) continue;
      const b = U.starbase[i];
      if (inView(b.xy) && b.knownBy.has(player)) {
        worldCh.set(key(b.xy.x, b.xy.y), [BaseTypeData[b.sTyp], b.emp === player ? COLORS.player : COLORS.enemy]);
      }
    }
    for (let i = 1; i <= MaxNoOfStargates; i++) {
      if (!G.setOfActiveGates.has(i)) continue;
      const g = U.stargate[i];
      if (inView(g.xy) && g.knownBy.has(player)) {
        worldCh.set(key(g.xy.x, g.xy.y), [GateTypeData[g.gTyp], g.emp === player ? COLORS.player : COLORS.enemy]);
      }
    }
    for (let i = 1; i <= MaxNoOfConstrSites; i++) {
      if (!G.setOfActiveConstructionSites.has(i)) continue;
      const s = U.constr[i];
      if (inView(s.xy) && s.knownBy.has(player)) {
        worldCh.set(key(s.xy.x, s.xy.y), [ConsChar, s.emp === player ? COLORS.player : COLORS.enemy]);
      }
    }
    // Clear the grid dot under objects, then draw them bold.
    ctx.font = `bold ${this.fontPx}px ${ctx.font.split('px ')[1]}`;
    for (const [k, [ch, color]] of worldCh) {
      const x = Math.trunc(k / 1000);
      const y = k % 1000;
      ctx.fillStyle = COLORS.background;
      ctx.fillRect(x * cellW - this.originX + cw, y * rowH - this.originY, cw, rowH);
      put(ch, x, y, 1, color);
    }

    // Fleets
    const fleetsHere = new Set<number>();
    for (let i = 1; i <= MaxNoOfFleets; i++) {
      if (!G.setOfActiveFleets.has(i)) continue;
      const f = U.fleet[i];
      if (!f || !inView(f.xy)) continue;
      if (f.emp === player) {
        const k = key(f.xy.x, f.xy.y) * 2;
        if (!fleetsHere.has(k)) {
          fleetsHere.add(k);
          ctx.fillStyle = COLORS.background;
          ctx.fillRect(f.xy.x * cellW - this.originX, f.xy.y * rowH - this.originY, cw, rowH);
          put(PlayerFleetChar, f.xy.x, f.xy.y, 0, COLORS.playerFleet);
        }
      } else if (f.knownBy.has(player)) {
        const k = key(f.xy.x, f.xy.y) * 2 + 1;
        if (!fleetsHere.has(k)) {
          fleetsHere.add(k);
          ctx.fillStyle = COLORS.background;
          ctx.fillRect(f.xy.x * cellW - this.originX + cw * 2, f.xy.y * rowH - this.originY, cw, rowH);
          put(EnemyFleetChar, f.xy.x, f.xy.y, 2, COLORS.enemy);
        }
      }
    }
    ctx.font = `${this.fontPx}px ${ctx.font.split('px ')[1]}`;

    // Names of worlds and bases (drawn to the right of the object, smaller).
    if (this.showNames && this.fontPx >= 10) {
      ctx.textAlign = 'left';
      const small = Math.max(8, Math.round(this.fontPx * 0.72));
      ctx.font = `${small}px ${ctx.font.split('px ')[1]}`;
      ctx.fillStyle = COLORS.name;
      for (const nm of U.empireData[player].names) {
        let p: XYCoord | null = null;
        if (nm.coord.id.objTyp === Pln) p = U.planet[nm.coord.id.index].xy;
        else if (nm.coord.id.objTyp === Base && G.setOfActiveStarbases.has(nm.coord.id.index)) p = U.starbase[nm.coord.id.index].xy;
        if (!p || !inView(p)) continue;
        ctx.fillText(nm.name, p.x * cellW - this.originX + cw * 2.1, p.y * rowH - this.originY + rowH * 0.95);
      }
      ctx.font = `${this.fontPx}px ${ctx.font.split('px ')[1]}`;
      ctx.textAlign = 'center';
    }

    const centerOf = (p: XYCoord): [number, number] => [
      p.x * cellW - this.originX + cellW / 2,
      p.y * rowH - this.originY + rowH / 2,
    ];

    // Courses of fleets in transit.
    if (this.showCourses) {
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 4]);
      const courses = this.overlay.courses ?? [];
      for (const cse of courses) {
        ctx.strokeStyle = cse.own ? COLORS.range : 'rgba(170,170,170,0.3)';
        const [ax, ay] = centerOf(cse.from);
        const [bx, by] = centerOf(cse.to);
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(bx, by);
        ctx.stroke();
      }
      ctx.setLineDash([]);
    }
    for (const m of this.overlay.marks ?? []) {
      ctx.strokeStyle = COLORS.dest;
      ctx.strokeRect(m.x * cellW - this.originX + 1.5, m.y * rowH - this.originY + 1.5, cellW - 3, rowH - 3);
    }

    // Axis labels (coordinates relative to the capital, as the game reports them).
    ctx.fillStyle = 'rgba(0,0,0,0.75)';
    ctx.fillRect(0, 0, rect.width, rowH);
    ctx.fillRect(0, 0, cw * 3.5, rect.height);
    ctx.fillStyle = COLORS.axis;
    const small = Math.max(8, Math.round(this.fontPx * 0.72));
    ctx.font = `${small}px ${ctx.font.split('px ')[1]}`;
    for (let x = x0; x <= x1; x++) {
      if ((x - cap.x) % GridSep === 0) ctx.fillText(String(x - cap.x), x * cellW - this.originX + cellW / 2, rowH / 2);
    }
    ctx.textAlign = 'right';
    for (let y = y0; y <= y1; y++) {
      if ((y - cap.y) % GridSep === 0) ctx.fillText(String(cap.y - y), cw * 3.2, y * rowH - this.originY + rowH / 2);
    }
    ctx.textAlign = 'center';

    // Cursor
    ctx.strokeStyle = COLORS.cursor;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(
      this.cursor.x * cellW - this.originX + 0.5,
      this.cursor.y * rowH - this.originY + 0.5,
      cellW - 1,
      rowH - 1,
    );
  }
}
