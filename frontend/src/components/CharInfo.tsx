import { useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import type { UnitData } from '../types';
import { UnitTile } from './ArmySetup';
import { useCharGain, gainLine } from '../useCharGain';
import { fmtX } from '../unitPower';

/**
 * Junto al selector del personaje: las unidades de su roster a las que más bufan sus habilidades, cómo se juega su
 * facción (texto del juego al empezar la campaña) y su historia (texto largo de su unidad en el juego).
 */
interface Props {
  character: string;
  kind: 'lord' | 'hero';
  units: UnitData[];
  /** Historia del personaje */
  history?: string;
  /** «Cómo se juega» de la facción de campaña (solo en el señor) */
  howToPlay?: string;
  factionName?: string;
}

export function CharInfo({ character, kind, units, history, howToPlay, factionName }: Props) {
  const [potential, setPotential] = useState<Record<string, { now: string[]; r7: string[] }>>({});
  useEffect(() => {
    if (!units.length) { setPotential({}); return; }
    api.charPotential(character, kind, units.map((u) => u.card)).then(setPotential).catch(() => setPotential({}));
  }, [character, kind, units]);
  // Las que más fuerza ganan con todo su árbol (misma fórmula que Ejército y tarjetas; sin auras ni activas)
  const gain = useCharGain(character, kind, units);
  const top = useMemo(() => {
    const n = (c: string) => new Set([...(potential[c]?.now ?? []), ...(potential[c]?.r7 ?? [])]).size;
    const x = (c: string) => gain.get(c)?.x ?? 1;
    const ranked = units.filter((u) => x(u.card) > 1.005).sort((a, b) => x(b.card) - x(a.card) || (gain.get(b.card)?.after ?? 0) - (gain.get(a.card)?.after ?? 0));
    const max = ranked.length ? x(ranked[0].card) : 1;
    const min = ranked.length ? x(ranked[ranked.length - 1].card) : 1;
    return { list: ranked.slice(0, 4).map((u) => ({ u, n: n(u.card), g: gain.get(u.card)! })), flat: max - min < 0.01 && ranked.length > 4 };
  }, [potential, units, gain]);

  if (!top.list.length && !history && !howToPlay) return null;
  return (
    <div className="char-info">
      {top.list.length > 0 && (
        <div className="ci-block">
          <div className="ci-title" title="Cuánto sube su fuerza (DPS contra infantería) con todo su árbol al máximo, sin auras ni habilidades activas: la misma fórmula de Ejército y tarjetas. 1.ª/6 = la más fuerte de su especialidad con esos bufos">Sus habilidades potencian más a</div>
          {top.flat ? (
            <p className="small muted">Sus habilidades suben a todo el ejército por igual ({fmtX(top.list[0].g.x)}).</p>
          ) : (
            <div className="ci-units">
              {top.list.map(({ u, n, g }) => (
                <div key={u.card} className="ci-unit" title={`${u.name}\n${gainLine(g)}\n${n} habilidades de su árbol le cambian la tarjeta`}>
                  <UnitTile u={u} />
                  <span className="small"><b className="gold">{fmtX(g.x)}</b>{g.of > 1 ? <span className="muted"> · {g.posAfter}.ª/{g.of}</span> : null}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      {howToPlay && (
        <details className="ci-block">
          <summary className="ci-title">Cómo se juega{factionName ? `: ${factionName}` : ''}</summary>
          <p className="ci-text">{howToPlay}</p>
        </details>
      )}
      {history && (
        <details className="ci-block">
          <summary className="ci-title">Historia</summary>
          <p className="ci-text">{history}</p>
        </details>
      )}
    </div>
  );
}
