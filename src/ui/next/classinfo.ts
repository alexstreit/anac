/**
 * What a world's class means in play, in plain words.
 *
 * Everything here is read from the engine's own tables and rules:
 *   ClassIndAdj (how effective each industry is), MaxPopByClass (where
 *   population growth stops), TriResByClass (typical trillum deposits),
 *   MinTechForClass, TerraformPotentialClasses, and the class-specific rules in
 *   update.ts (ambrosia, ancient ruins, hostile life, terraforming).
 */
import {
  WorldClass, IndusTypes, BioInd, CheInd, MinInd, SYGInd, SYJInd, SYSInd, SYTInd, SupInd, TriInd,
  AmbCls, ParCls, RnsCls, HLfCls, TerCls, ArtCls, EthCls,
} from '../../engine/types';
import { ClassIndAdj, TriResByClass, MinTechForClass, TechN, TerraformPotentialClasses } from '../../engine/datacnst';
import { MaxPopByClass } from '../../engine/update';
import { ClassName } from '../commands/worlds';
import { h } from '../dom';

const IndustryWord: Record<number, string> = {
  [BioInd]: 'Bio-tech labs',
  [CheInd]: 'Chemical plants',
  [MinInd]: 'Metal mines',
  [SYGInd]: 'Shipyards',
  [SYJInd]: 'Jumpship yards',
  [SYSInd]: 'Starship yards',
  [SYTInd]: 'Transport yards',
  [SupInd]: 'Food and supplies',
  [TriInd]: 'Trillum mines',
};

export interface ClassTrait {
  text: string;
  /** percentage for industry traits */
  pct?: number;
}

export interface ClassInfo {
  cls: WorldClass;
  name: string;
  good: ClassTrait[];
  bad: ClassTrait[];
  notes: string[];
  maxPop: number;
}

export function className(cls: WorldClass): string {
  return ClassName[cls] ?? 'Unknown';
}

function median(a: number[]): number {
  const s = [...a].sort((x, y) => x - y);
  return s[Math.floor(s.length / 2)];
}

export function classInfo(cls: WorldClass): ClassInfo {
  const adj = ClassIndAdj[cls];
  const good: ClassTrait[] = [];
  const bad: ClassTrait[] = [];
  const add = (label: string, pct: number): void => {
    if (pct > 100) good.push({ text: label, pct });
    else if (pct < 100) bad.push({ text: label, pct });
  };
  const yards: IndusTypes[] = [SYGInd, SYJInd, SYSInd, SYTInd];
  for (const ind of [SupInd, CheInd, MinInd, TriInd, BioInd] as IndusTypes[]) add(IndustryWord[ind], adj[ind]);
  if (yards.every((y) => adj[y] === adj[SYGInd])) add('All shipyards', adj[SYGInd]);
  else for (const y of yards) add(IndustryWord[y], adj[y]);
  good.sort((a, b) => (b.pct ?? 0) - (a.pct ?? 0));
  bad.sort((a, b) => (a.pct ?? 0) - (b.pct ?? 0));

  // Population ceiling compared with an Earth-like world.
  const maxPop = MaxPopByClass[cls];
  const earth = MaxPopByClass[EthCls];
  const popText = `Population stops growing at about ${(maxPop / 100).toFixed(0)} billion`;
  if (maxPop >= earth * 1.04) good.push({ text: `${popText} (above average)` });
  else if (maxPop <= earth * 0.85) bad.push({ text: `${popText} (${maxPop <= earth * 0.6 ? 'very low' : 'low'})` });

  // Trillum deposits compared with the typical class.
  const tri = TriResByClass[cls];
  const med = median(TriResByClass);
  if (tri >= med * 1.3) good.push({ text: 'Usually has rich trillum deposits' });
  else if (tri <= med * 0.5) bad.push({ text: 'Usually has small trillum deposits, which can run out' });

  const notes: string[] = [];
  if (cls === AmbCls || cls === ParCls) notes.push('One of the two classes that can grow ambrosia (as an ambrosia world, at bio-tech level).');
  if (cls === RnsCls) notes.push('Ancient ruins help research: this world adds to your chance of new technology each year, and a university here is more productive than elsewhere.');
  if (cls === HLfCls) notes.push('Hostile native life: each year it may attack the population or the garrison. A large garrison makes attacks less likely, and now and then natives join you as ninja legions.');
  if (cls === TerCls) notes.push('Being terraformed: almost nothing works here until the terraforming finishes.');
  if (cls === ArtCls) notes.push('An artificial world: it cannot be terraformed.');
  const targets = (TerraformPotentialClasses[cls] ?? []).filter((c) => c !== undefined && c !== cls);
  if (targets.length && cls !== TerCls && cls !== ArtCls) {
    const names = [...new Set(targets.map((c) => className(c)))];
    notes.push(`With terraforming technology it can be turned into: ${names.join(', ')}.`);
  }
  if (MinTechForClass[cls] > 0) notes.push(`People can only live here from the ${TechN[MinTechForClass[cls]]} technology level up.`);
  if (!good.length && !bad.length) notes.unshift('A balanced world: every industry works at normal strength.');
  return { cls, name: className(cls), good, bad, notes, maxPop };
}

function traitList(title: string, cls: string, mark: string, items: ClassTrait[]): HTMLElement | null {
  if (!items.length) return null;
  return h('div', { class: 'nx-traits ' + cls },
    h('h5', null, title),
    h('ul', null, items.map((t) => h('li', null,
      h('span', { class: 'nx-trait-mark', 'aria-hidden': 'true' }, mark),
      h('span', null, t.text),
      t.pct !== undefined ? h('strong', null, `${t.pct > 100 ? '+' : '−'}${Math.abs(t.pct - 100)}%`) : null))));
}

/** A card explaining a world class: strengths, weaknesses and special rules. */
export function classCard(cls: WorldClass): HTMLElement {
  const info = classInfo(cls);
  return h('div', { class: 'nx-card nx-class' },
    h('div', { class: 'nx-class-head' }, h('span', { class: 'nx-sub' }, 'World class'), h('h3', null, info.name)),
    traitList('Strengths', 'good', '▲', info.good),
    traitList('Weaknesses', 'bad', '▼', info.bad),
    info.notes.length ? h('ul', { class: 'nx-class-notes' }, info.notes.map((n) => h('li', null, n))) : null,
    [...info.good, ...info.bad].some((t) => t.pct !== undefined)
      ? h('p', { class: 'nx-sub nx-class-foot' }, 'Percentages are how much more or less that industry produces here than on an average world.')
      : null,
  );
}
