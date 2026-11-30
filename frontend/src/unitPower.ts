import type { ComputedCard, StatKey, UnitData } from './types';

/** Fuerza de una unidad contra un objetivo de referencia (la misma fórmula en Ejército y tarjetas y en el árbol del personaje) */
/** Objetivos de referencia para comparar unidades: la bonificación contra grandes o contra infantería cuenta según el objetivo */
export const TARGETS = {
  inf: { label: 'Infantería (defensa 30, armadura 50)', md: 30, armour: 50, large: false },
  armored: { label: 'Infantería blindada (defensa 40, armadura 100)', md: 40, armour: 100, large: false },
  cav: { label: 'Caballería (defensa 30, armadura 60, grande)', md: 30, armour: 60, large: true },
  monster: { label: 'Monstruo grande (defensa 30, armadura 30, grande)', md: 30, armour: 30, large: true },
} as const;
export type TargetKey = keyof typeof TARGETS;
/** Especialidad dentro del tipo (icono de categoría del juego): lanzas, armas a dos manos, armas dobles… */
export function roleOf(u: UnitData): string {
  const c = (u.catIcon ?? '').toLowerCase();
  if (/spear|halberd|pike/.test(c)) return 'Lanzas y alabardas';
  if (/great|two_hand|2h/.test(c)) return 'Armas a dos manos';
  if (/dual/.test(c)) return 'Armas dobles';
  if (/monstrous_infantry|ogre|troll/.test(c)) return 'Infantería monstruosa';
  if (/crossbow/.test(c)) return 'Ballestas';
  if (/bow/.test(c)) return 'Arcos';
  if (/gun|handgun|pistol|blunderbuss|fire/.test(c)) return 'Armas de fuego';
  if (/shock_cavalry|heavy/.test(c)) return 'Caballería de choque';
  if (/chariot/.test(c)) return 'Carros';
  if (/cavalry/.test(c)) return 'Caballería';
  return c.replace(/^wh\d?_(main|dlc\d+|pro\d+)_/, '') || u.group;
}
/** DPS de la unidad completa contra el objetivo (c. a c. o a distancia, según su tipo), sin o con bufos.
 *  La bonificación contra grandes/infantería suma al ataque y al daño (repartida entre base y perforante, como en el juego) */
export function powerOf(c: ComputedCard | undefined, ranged: boolean, buffed: boolean, t: (typeof TARGETS)[TargetKey]): number {
  if (!c) return 0;
  const v = (k: StatKey) => (buffed ? c.stats[k]?.final : c.stats[k]?.base) ?? 0;
  const arm = 1 - 0.75 * Math.min(100, t.armour) / 100;
  if (ranged && c.missile && v('reload') > 0) {
    const base = c.missile.dmg + c.missile.ap, scale = base > 0 ? v('missileDmg') / base : 1;
    const bonus = (t.large ? c.missile.bvl : c.missile.bvi) ?? 0;
    const d = c.missile.dmg * scale, ap = c.missile.ap * scale, tot = d + ap || 1;
    return (c.models * (c.missile.shots || 1) * ((d + bonus * d / tot) * arm + ap + bonus * ap / tot)) / v('reload');
  }
  const bonus = t.large ? v('bvl') : v('bvi');
  const d = v('dmg'), ap = v('ap'), tot = d + ap || 1;
  const hit = Math.min(90, Math.max(8, 35 + v('ma') + bonus - t.md)) / 100;
  return (c.models * hit * ((d + bonus * d / tot) * arm + ap + bonus * ap / tot)) / Math.max(c.interval || 4, 1);
}
/** «×1.5 (50% más)»: el multiplicador se entiende mejor que la suma de porcentajes */
export const times = (a: number, b: number) => (a > 0 ? b / a : 1);
export const fmtX = (x: number) => (x >= 1.995 ? `×${x.toFixed(1)}` : `×${x.toFixed(2)}`);
/** A distancia: los tipos de proyectiles y artillería; el resto se compara en cuerpo a cuerpo */
export const isRanged = (u: UnitData, c?: { missile?: unknown }) => /missile|artillery|ranged|war_machine/i.test(u.group) && !!c?.missile;
