import { useEffect, useMemo, useState } from 'react';
import { api } from './api';
import type { ComputedCard, UnitData } from './types';
import { TARGETS, type TargetKey, fmtX, isRanged, powerOf, roleOf, times } from './unitPower';

export interface CharGain {
  /** Multiplicador de su fuerza con todo el árbol (×1 = no le sube) */
  x: number; before: number; after: number; metric: string;
  /** Especialidad y su puesto en ella antes y después (más fuerte = 1.ª) */
  role: string; of: number; posBefore: number; posAfter: number;
}

/**
 * Lo que todo el árbol de un personaje le sube a cada unidad (rango 9, sin auras ni activas), con la misma fórmula de
 * fuerza que Ejército y tarjetas: DPS contra un objetivo de referencia, y su puesto entre las de su especialidad.
 */
export function useCharGain(character: string, kind: 'lord' | 'hero', units: UnitData[], target: TargetKey = 'inf') {
  const [cards, setCards] = useState<Record<string, ComputedCard>>({});
  useEffect(() => {
    if (!units.length) { setCards({}); return; }
    api.charGain(character, kind, units.map((u) => u.card)).then(setCards).catch(() => setCards({}));
  }, [character, kind, units]);
  return useMemo(() => {
    const t = TARGETS[target];
    const rows = units.map((u) => {
      const c = cards[u.card];
      const ranged = isRanged(u, c);
      return { u, role: roleOf(u), ranged, before: powerOf(c, ranged, false, t), after: powerOf(c, ranged, true, t) };
    }).filter((r) => r.before > 0);
    const out = new Map<string, CharGain>();
    const byRole = new Map<string, typeof rows>();
    for (const r of rows) byRole.set(r.role, [...(byRole.get(r.role) ?? []), r]);
    for (const [role, list] of byRole) {
      const b = [...list].sort((x, y) => y.before - x.before), a = [...list].sort((x, y) => y.after - x.after);
      for (const r of list) out.set(r.u.card, {
        x: times(r.before, r.after), before: r.before, after: r.after, metric: r.ranged ? 'daño a distancia' : 'daño cuerpo a cuerpo',
        role, of: list.length, posBefore: b.indexOf(r) + 1, posAfter: a.indexOf(r) + 1,
      });
    }
    return out;
  }, [cards, units, target]);
}

export const gainLine = (g: CharGain) =>
  `Con todo su árbol (rango 9, sin auras ni activas): ${g.metric} ${fmtX(g.x)} contra ${TARGETS.inf.label.toLowerCase()}` +
  (g.of > 1 ? ` · ${g.role}: ${g.posBefore}.ª → ${g.posAfter}.ª más fuerte de ${g.of}` : '');
