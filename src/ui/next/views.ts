/**
 * The News, Empires and Names views of the redesigned game screen.
 *
 * Presentation only. WHAT is listed (which news, which empires, how much of a foreign empire is
 * revealed, which names) is decided by src/ui/panels.ts, which reproduces the original's
 * NWSWIND / EMPWIND / NMSWIND rules.
 *
 * Each render function fills an EMPTY element and is called again on every refresh.
 */
import './views.css';
import { G } from '../../engine/state';
import { EmptyQuadrant, Flt, DestFlt, Pln, Base, Gate, Con, Void, fgt, trn } from '../../engine/types';
import type { Empire, IDNumber, NewsRecord, XYCoord } from '../../engine/types';
import { sameID } from '../../engine/misc';
import { TechN, ThingNames } from '../../engine/datacnst';
import { empireName } from '../../engine/primintr';
import {
  AddictDie, BseBlocked, BseFuel, ConsDone, ConsLack, DInd, DefLack, Disrupt, EndEmp, FltBlocked, FltDet, HLJoin,
  HLMenKill, HLPopKill, IndLack, Lack, MilitRev, NCapLvl, NCapTech, NTech, NebGate, NewCap, NoFuel, NoTriRes, OrdersNoSRMs,
  OrdersNoSSP, OrdersSRMClear, OutProbe, PDest, POk, RTech, Rebel, RebelW1, RebelW2, RebelW3, RebelW4, RevControl,
  RiotsDie, Starv, TerChaos, TerSuccess, TriResWarn1, TriResWarn2, UAddict, URebel, WAddict,
} from '../../engine/news';
import type { UIContext } from '../ctx';
import { h } from '../dom';
import {
  coordText, empireReports, nameList, nameRefersTo, nameTarget, newsItems, newsLine, newsTarget, ownEmpireStatus, tenths,
} from '../panels';
import type { EmpireReport } from '../panels';
import { cap, card, ownerChip, section, stat, statGrid } from './kit';
import { empireColor } from './nextmap';

type Target = { xy: XYCoord; id: IDNumber } | null;

/** Show a place: the object when the player knows one there, else the bare sector. */
function goTo(ui: UIContext, target: Target): void {
  if (!target) return;
  if (!sameID(target.id, EmptyQuadrant)) ui.select(target.id);
  else ui.focusSector(target.xy);
  ui.showTab('info');
}

/* ==================================================================== NEWS */

/** Things that are going wrong and that the player can usually do something about. */
const ATTENTION = new Set<number>([
  Lack, ConsLack, DefLack, IndLack, Starv, RTech, Rebel, URebel, RebelW1, RebelW2, RebelW3, RebelW4, MilitRev, DInd,
  WAddict, AddictDie, RiotsDie, NoFuel, BseFuel, FltBlocked, BseBlocked, NebGate, Disrupt, FltDet, PDest,
  NoTriRes, TriResWarn1, TriResWarn2, OrdersNoSRMs, OrdersNoSSP, TerChaos, HLPopKill, HLMenKill, NewCap, EndEmp,
]);

/** Good news and finished work. */
const PROGRESS = new Set<number>([
  NTech, NCapTech, NCapLvl, ConsDone, POk, OutProbe, UAddict, HLJoin, RevControl, OrdersSRMClear, TerSuccess,
]);

interface NewsGroup {
  title: string;
  icon: string;
  cls: string;
  entries: { line: string; details: string[]; target: Target }[];
}

function newsGroups(player: Empire): NewsGroup[] {
  const groups: NewsGroup[] = [
    { title: 'Needs attention', icon: '⚠', cls: 'attn', entries: [] },
    { title: 'Battles and diplomacy', icon: '⚔', cls: 'war', entries: [] },
    { title: 'Progress', icon: '✓', cls: 'good', entries: [] },
  ];
  const groupOf = (item: NewsRecord): NewsGroup =>
    ATTENTION.has(item.headline) ? groups[0] : PROGRESS.has(item.headline) ? groups[2] : groups[1];

  let last: NewsGroup['entries'][number] | null = null;
  for (const { item, index } of newsItems(player)) {
    let line: string;
    try {
      line = newsLine(player, item, index);
    } catch (e) {
      console.error(e);
      line = '(this report could not be read)';
    }
    // Detail lines of the original start with three blanks ('   12 fighters destroyed.') and
    // belong to the report before them.
    if (line.startsWith('   ') && last) {
      last.details.push(cap(line.trim()));
      continue;
    }
    let target: Target = null;
    try {
      target = newsTarget(player, item.loc1);
    } catch (e) {
      console.error(e);
    }
    last = { line: cap(line.trim()), details: [], target };
    groupOf(item).entries.push(last);
  }
  return groups;
}

export function renderNewsView(ui: UIContext, el: HTMLElement): void {
  const player = ui.player;
  const groups = newsGroups(player).filter((g) => g.entries.length > 0);
  if (groups.length === 0) {
    el.appendChild(h('p', { class: 'nx-hint' },
      'There is no news this year. Reports from your worlds, fleets and probes arrive when a year ends.'));
    return;
  }
  for (const g of groups) {
    el.appendChild(section(`${g.title} · ${g.entries.length}`));
    const list = h('div', { class: 'nx-list' });
    for (const e of g.entries) {
      const main = h('span', { class: 'vw-news-main' },
        h('span', null, e.line),
        e.details.length ? h('span', { class: 'vw-news-details' }, e.details.map((d) => h('span', null, d))) : null);
      const icon = h('span', { class: 'vw-news-icon', 'aria-hidden': 'true' }, g.icon);
      if (e.target) {
        const target = e.target;
        list.appendChild(h('button', {
          type: 'button', class: `nx-row vw-news ${g.cls}`, title: `Show sector ${coordText(target.xy)}`, onclick: () => goTo(ui, target),
        }, icon, main, h('span', { class: 'vw-news-where' }, coordText(target.xy), h('span', { 'aria-hidden': 'true' }, ' ›'))));
      } else {
        list.appendChild(h('div', { class: `nx-row vw-news static ${g.cls}` }, icon, main));
      }
    }
    el.appendChild(list);
  }
}

/* ================================================================= EMPIRES */

const bn = (pop: number): string => `${tenths(pop, 100)} bn`;

function shipStats(ships: number[]): HTMLElement {
  const stats: HTMLElement[] = [];
  for (let s = fgt; s <= trn; s++) stats.push(stat(cap(ThingNames[s]), String(ships[s])));
  return statGrid(...stats);
}

function chips(items: string[], dim = false): HTMLElement {
  return h('ul', { class: 'vw-chips' + (dim ? ' dim' : '') }, items.map((t) => h('li', null, cap(t))));
}

function empireCard(ui: UIContext, r: EmpireReport): HTMLElement {
  const player = ui.player;
  const dot = h('i', { class: 'nx-dot' + (r.own ? ' own' : ''), style: { background: empireColor(r.emp) }, 'aria-hidden': 'true' });
  const head = h('button', {
    type: 'button', class: 'vw-emp-head', title: 'Show the capital on the map',
    onclick: () => { ui.select(r.capital); ui.showTab('info'); },
  },
    dot,
    h('span', { class: 'vw-emp-name' }, h('h3', null, empireName(r.emp)),
      h('span', { class: 'nx-sub' }, r.own ? 'Tap to show your capital' : 'Tap to show their capital')),
    r.own ? ownerChip(r.emp, player) : null);

  const c = card(head);
  if (r.own) {
    const s = ownEmpireStatus(player);
    c.appendChild(h('p', { class: 'vw-emp-line' }, `Year ${G.year}, the ${s.age}${s.ageSuffix} year of your reign.`));
    c.appendChild(statGrid(
      stat('Worlds', String(s.worlds)),
      stat('Population', bn(s.totalPop)),
      stat('Technology', cap(TechN[s.tech] ?? '?'), '', 'technology level of the empire'),
      stat('Avg. industry', String(s.avrgInd), '', 'average industrial production of your worlds'),
      stat('Avg. efficiency', `${s.avrgEff}%`, s.avrgEff < 50 ? 'warn' : ''),
      stat('Shipyards', tenths(r.sInd, 10), '', 'ship yard industry'),
    ));
    c.appendChild(section('Military force'));
    c.appendChild(shipStats(s.ships));
    c.appendChild(section(`${cap(TechN[s.tech] ?? '')} technologies mastered`));
    c.appendChild(s.mastered.length
      ? chips(s.mastered)
      : h('p', { class: 'nx-sub' }, `None of the potential technologies of the ${TechN[s.tech]} level have been developed.`));
    if (s.older.length) {
      c.appendChild(section('Technologies of earlier levels'));
      c.appendChild(chips(s.older, true));
    }
    return c;
  }

  c.appendChild(statGrid(
    stat('Worlds', String(r.planets), '', 'planets and starbases'),
    stat('Population', bn(r.totalPop)),
    stat('Technology', cap(TechN[r.capTech] ?? '?'), '', 'technology level of the capital'),
    stat('Shipyards', tenths(r.sInd, 10), '', 'ship yard industry'),
  ));
  c.appendChild(section('Military force'));
  c.appendChild(r.ships
    ? shipStats(r.ships)
    : h('p', { class: 'nx-sub' }, 'Unknown — their capital is out of scanner range.'));
  return c;
}

export function renderEmpiresView(ui: UIContext, el: HTMLElement): void {
  const reports = empireReports(ui.player);
  for (const r of reports) {
    if ('failed' in r) {
      el.appendChild(card(h('h3', null, empireName(r.emp)), h('p', { class: 'nx-sub', role: 'alert' }, 'No report available.')));
      continue;
    }
    try {
      el.appendChild(empireCard(ui, r));
    } catch (e) {
      console.error(e);
      el.appendChild(card(h('h3', null, empireName(r.emp)), h('p', { class: 'nx-sub', role: 'alert' }, 'No report available.')));
    }
  }
  el.appendChild(h('p', { class: 'nx-hint' },
    reports.length > 1
      ? 'Listed: your empire and every empire whose capital you have found. Their fleet strengths are reported only while that capital is within scanner range.'
      : 'No other empire’s capital has been found yet. Probes and fleets that discover one add its empire here.'));
}

/* =================================================================== NAMES */

function nameKind(t: number, target: Target): string {
  if (t === Flt) return 'Fleet';
  if (t === DestFlt) return 'Lost fleet';
  const o = target && !sameID(target.id, EmptyQuadrant) ? target.id.objTyp : Void;
  return o === Pln ? 'World' : o === Base ? 'Starbase' : o === Gate ? 'Stargate' : o === Con ? 'Construction site' : 'Sector';
}

export function renderNamesView(ui: UIContext, el: HTMLElement): void {
  const player = ui.player;
  let data: ReturnType<typeof nameList> = [];
  try {
    data = nameList(player);
  } catch (e) {
    console.error(e);
  }
  if (data.length === 0) {
    el.appendChild(h('p', { class: 'nx-hint' }, 'You have not named anything yet.'));
  } else {
    const list = h('div', { class: 'nx-list' });
    for (const n of data) {
      const t = n.coord.id.objTyp;
      let refers = '?';
      let target: Target = null;
      try {
        refers = nameRefersTo(player, n);
        target = nameTarget(player, n);
      } catch (e) {
        console.error(e);
      }
      const kind = nameKind(t, target);
      // A fleet's own designation, or the coordinates of the place.
      const sub = t === DestFlt ? 'Lost fleet · destroyed' : t === Flt ? `Fleet · ${refers}` : `${kind} · sector ${refers}`;
      const selected = !!target && !!ui.selection && sameID(ui.selection.id, target.id) && !sameID(target.id, EmptyQuadrant);
      list.appendChild(h('div', { class: 'vw-name' + (selected ? ' on' : '') },
        h('button', {
          type: 'button', class: 'nx-row vw-name-main', disabled: !target,
          title: target ? `Show ${n.name} on the map` : 'Nothing left to show',
          onclick: target ? () => goTo(ui, target) : null,
        }, h('span', { class: 'nx-row-main' }, h('strong', null, n.name), h('span', null, sub))),
        h('button', {
          type: 'button', class: 'vw-name-del', title: `Delete the name ${n.name}`, 'aria-label': `Delete the name ${n.name}`,
          onclick: () => void ui.runCommand('NDelCom', { newName: n.name }),
        }, h('span', { 'aria-hidden': 'true' }, '✕'))));
    }
    el.appendChild(list);
  }
  el.appendChild(h('div', { class: 'vw-name-add' },
    h('button', { type: 'button', class: 'nx-act', onclick: () => void ui.runCommand('NAddCom') }, '+ Add a name'),
    h('p', { class: 'nx-sub' },
      'Or select a world, fleet or empty sector on the map and choose “Name”. A name can be typed wherever the game asks for a place.')));
}
