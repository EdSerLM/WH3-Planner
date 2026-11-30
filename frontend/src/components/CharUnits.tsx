import { useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import type { RosterBuffs } from '../App';
import type { BuildSelection, CharacterTree, ComputedCard, StatKey, UnitData } from '../types';
import { buyNodes } from '../treeLogic';
import { UnitBadgeStrip } from './ArmySetup';
import { UnitBuffSummary } from './UnitBuffSummary';
import { SkillUnits } from './SkillUnits';
import { useCharGain, gainLine } from '../useCharGain';
import { fmtX } from '../unitPower';

const VIEW_KEY = 'wh3-planner:charunits-view';

interface Props {
  /** Nombre del personaje tal como sale en el desglose de las tarjetas ("from") */
  owner: string;
  units: UnitData[];
  /** Tarjetas del roster con los bufos del ejército (rango 0) */
  rosterCards: Record<string, ComputedCard>;
  /** Lo que solo se gana al subir de rango (rango 7+) */
  buffs: RosterBuffs;
  labels: Record<StatKey, string>;
  /** Habilidades de batalla de este personaje (auras, pasivas, activables): no cuentan aquí */
  abilityNames: string[];
  /** Clave del personaje y si va de señor o héroe (para pedir todo lo que su árbol podría dar) */
  character: string;
  kind: 'lord' | 'hero';
  /** Árbol y build del personaje, para comprar desde aquí las habilidades que le faltan a una unidad */
  tree: CharacterTree;
  selection: BuildSelection;
  onChange: (sel: BuildSelection) => void;
  /** Mostrar los Regimientos de Renombre */
  showRoR: boolean;
  onShowRoR: (v: boolean) => void;
}

/** Color de cada fila del árbol (por su nombre): campaña, únicas, bufos al ejército… */
function rowClass(label: string): string {
  if (/campaña/i.test(label)) return 'row-campaign';
  if (/únicas/i.test(label)) return 'row-unique';
  if (/ejército/i.test(label)) return 'row-army';
  if (/magia/i.test(label)) return 'row-magic';
  if (/combate/i.test(label)) return 'row-combat';
  if (/especialidad|acciones/i.test(label)) return 'row-special';
  return 'row-basic';
}

/** Debajo del árbol: las unidades del roster que reciben bufos de este señor o héroe con lo que lleva comprado. */
export function CharUnits({ owner, units, rosterCards, buffs, labels, abilityNames, character, kind, tree, selection, onChange, showRoR, onShowRoR }: Props) {
  const [selected, setSelected] = useState<string | null>(null);
  // Ver por unidad (tarjetas con cuántas habilidades reciben) o por habilidad (a quién afecta cada una)
  const [view, setView] = useState<'units' | 'skills'>(() => { try { return localStorage.getItem(VIEW_KEY) === 'units' ? 'units' : 'skills'; } catch { return 'skills'; } });
  useEffect(() => { try { localStorage.setItem(VIEW_KEY, view); } catch { /* sin almacenamiento */ } }, [view]);
  // Por unidad: habilidades del árbol que podrían cambiarle la tarjeta (todas compradas): siempre y solo en rango 7+
  const [potential, setPotential] = useState<Record<string, { now: string[]; r7: string[] }>>({});
  useEffect(() => {
    if (!units.length) { setPotential({}); return; }
    api.charPotential(character, kind, units.map((u) => u.card)).then(setPotential).catch(() => setPotential({}));
  }, [character, kind, units]);
  // Misma fórmula de fuerza que Ejército: cuánto la sube todo su árbol y su puesto en su especialidad
  const gain = useCharGain(character, kind, units);
  const suffix = ` (${owner})`;
  // Solo lo que dan las habilidades del árbol todo el tiempo: las auras y habilidades de batalla dependen de la batalla
  const inBattle = useMemo(() => new Set(abilityNames), [abilityNames]);
  // Por unidad: habilidades de este personaje que le cambian la tarjeta ahora, y las que solo cuentan en rango 7+
  const skills = useMemo(() => {
    const out: Record<string, { now: string[]; r7: string[] }> = {};
    for (const u of units) {
      const c = rosterCards[u.card];
      const now = new Set<string>();
      if (c) {
        for (const line of Object.values(c.stats)) for (const x of line.contributions) if (x.from === owner && !inBattle.has(x.source)) now.add(x.source);
        for (const a of c.attributes) if (a.from?.endsWith(suffix) && !inBattle.has(a.from.slice(0, -suffix.length))) now.add(a.from.slice(0, -suffix.length));
      }
      const r7 = (buffs[u.card]?.r7 ?? [])
        .map((l) => l.slice(0, l.indexOf(': ')))
        .filter((s) => s.endsWith(suffix))
        .map((s) => s.slice(0, -suffix.length))
        .filter((s) => !now.has(s) && !inBattle.has(s));
      if (now.size || r7.length) out[u.card] = { now: [...now], r7: [...new Set(r7)] };
    }
    return out;
  }, [units, rosterCards, buffs, owner, suffix, inBattle]);

  // Habilidades que llegan a todas las unidades del roster (p. ej. "Ahora me ves…": Acechar a todo el ejército): no son
  // de una unidad en particular, así que van aparte y no cuentan en las insignias de cada tarjeta
  const armyWide = useMemo(() => {
    const ids = units.map((u) => u.card);
    if (ids.length < 2) return new Set<string>();
    const sets = ids.map((id) => new Set([...(potential[id]?.now ?? []), ...(potential[id]?.r7 ?? [])]));
    return new Set([...sets[0]].filter((s) => sets.every((x) => x.has(s))));
  }, [units, potential]);
  const notArmy = (x: string) => !armyWide.has(x);
  const list = units.filter((u) => skills[u.card] && [...skills[u.card].now, ...skills[u.card].r7].some(notArmy));
  const none = { now: [] as string[], r7: [] as string[] };
  // Compradas y las que faltan, por separado: las que cuentan siempre y las que solo cuentan con la unidad en rango 7+
  const info = (id: string) => {
    const s0 = skills[id] ?? none, p0 = potential[id] ?? none;
    const s = { now: s0.now.filter(notArmy), r7: s0.r7.filter(notArmy) };
    const p = { now: p0.now.filter(notArmy), r7: p0.r7.filter(notArmy) };
    const have = [...s.now, ...s.r7];
    const missNow = p.now.filter((x) => !have.includes(x));
    const missR7 = p.r7.filter((x) => !have.includes(x) && !missNow.includes(x));
    const totalNow = s.now.length + missNow.length, totalR7 = s.r7.length + missR7.length;
    return { ...s, have, missNow, missR7, missing: [...missNow, ...missR7], totalNow, totalR7, total: totalNow + totalR7 };
  };
  // Fila del árbol de cada habilidad (por su nombre), para pintarla con su color
  const rowOf = useMemo(() => {
    const m = new Map<string, string>();
    tree.rows.forEach((r, i) => r.forEach((n) => { if (!m.has(n.name)) m.set(n.name, tree.rowLabels?.[i] ?? ''); }));
    // Rasgos innatos y ocultos (p. ej. "Recipiente" de Archaón): no están en las filas
    for (const n of tree.background) if (!m.has(n.name)) m.set(n.name, 'Innata');
    return m;
  }, [tree]);
  const skillLi = (s: string, mark: string, extra = '', cls = '') => {
    const row = rowOf.get(s);
    return (
      <li key={s + extra} className={cls + (row !== undefined ? ' ' + rowClass(row) : ' row-other')} title={row ? `Fila: ${row}` : 'Objeto, conjunto o montura'}>
        {mark} {s}{extra}{row ? <span className="row-tag">{row}</span> : null}
      </li>
    );
  };
  const card = selected ? rosterCards[selected] : undefined;
  const sel = selected ? info(selected) : undefined;
  const reachable = units.filter((u) => info(u.card).total > 0).length;

  return (
    <div className="tech-units">
      <h3>
        Unidades que reciben bufos de {owner}{' '}
        <span className="muted small">({list.length} de {units.length}; {reachable} podrían recibir algo de su árbol)</span>
      </h3>
      {units.length > 0 && (
        <>
          <p className="muted small">
            ✦ compradas / posibles = habilidades de {owner} que le cambian la tarjeta siempre y cuántas de su árbol podrían hacerlo; R7 = las mismas cuentas para las que solo valen con la unidad en rango 7 o más (o el rango que pidan).
            En gris: todavía no recibe nada. Clic en una unidad para ver cuáles son y todo lo que recibe. Solo cuenta lo que dan las habilidades del árbol
            todo el tiempo; las auras (solo si el personaje está cerca), habilidades de batalla, monturas y excluyentes que no elegiste no, ni en la ficha ni en los totales.
          </p>
          <div className="badge-strip-tools small">
            <span className="seg">
              <button type="button" className={view === 'skills' ? 'on' : ''} onClick={() => setView('skills')}>Por habilidad</button>
              <button type="button" className={view === 'units' ? 'on' : ''} onClick={() => setView('units')}>Por unidad</button>
            </span>
            <label title="Mostrar u ocultar los Regimientos de Renombre aquí y en «Sus habilidades potencian más a»">
              <input type="checkbox" checked={showRoR} onChange={(e) => onShowRoR(e.target.checked)} /> 🏅 Regimientos de Renombre
            </label>
          </div>
          {armyWide.size > 0 && view === 'units' && (
            <p className="small army-wide">
              <span className="su-chip all">🛡 Todo el ejército</span>{' '}
              {[...armyWide].map((s) => {
                const on = Object.values(skills).some((x) => x.now.includes(s) || x.r7.includes(s));
                return <span key={s} className={'aw-skill ' + (on ? 'ok' : 'off')} title={on ? 'Comprada: la reciben todas las unidades' : 'Sin comprar: la recibirían todas las unidades'}>{on ? '✦' : '○'} {s}</span>;
              })}
              <span className="muted"> · no se cuentan en cada unidad</span>
            </p>
          )}
          {view === 'skills' ? (
            <SkillUnits units={units} potential={potential} armyWide={armyWide} have={(id) => info(id).have} tree={tree} selection={selection} onChange={onChange}
              selected={selected} onPick={(id) => setSelected(selected === id ? null : id)} />
          ) : (
          <UnitBadgeStrip
            units={units}
            dim={(id) => !info(id).have.length}
            badge={(id) => {
              const s = info(id);
              if (!s.total) return { text: '—' };
              const main = s.totalNow ? `✦ ${s.now.length}/${s.totalNow}` : '';
              const r7 = s.totalR7 ? `R7 ${s.r7.length}/${s.totalR7}` : '';
              return { text: [main, r7].filter(Boolean).join(' · '), full: s.have.length === s.total };
            }}
            tip={(id) => {
              const s = info(id);
              if (!s.total) return `Ninguna habilidad del árbol de ${owner} le cambia la tarjeta`;
              const row = (x: string) => (rowOf.get(x) ? ` · ${rowOf.get(x)}` : '');
              const now = [...s.now.map((x) => `✦ ${x}${row(x)}`), ...s.missNow.map((x) => `○ ${x} (sin comprar)${row(x)}`)];
              const r7 = [...s.r7.map((x) => `✦ ${x}${row(x)}`), ...s.missR7.map((x) => `○ ${x} (sin comprar)${row(x)}`)];
              const g = gain.get(id);
              return [...now, ...(r7.length ? ['— Solo en rango 7+ —', ...r7] : []), ...(g ? ['', gainLine(g)] : [])].join('\n');
            }}
            selected={selected}
            onPick={(id) => setSelected(selected === id ? null : id)}
          />
          )}
        </>
      )}
      {sel && (
        <div className="tech-unit-detail">
          {selected && gain.get(selected) && (() => { const g = gain.get(selected)!; return (
            <p className="small gain-line" title="Misma fórmula que en Ejército: DPS de la unidad completa contra infantería (defensa 30, armadura 50). Con todo el árbol del personaje al máximo; sin auras ni habilidades activas, que dependen de la batalla">
              💪 Con todo su árbol: <b className="gold">{fmtX(g.x)}</b> de {g.metric}
              {g.of > 1 ? <> · {g.role}: <b>{g.posBefore}.ª → {g.posAfter}.ª</b> más fuerte de {g.of}</> : null}
            </p>); })()}
          {armyWide.size > 0 && <p className="small muted">Además recibe lo de todo el ejército: {[...armyWide].join(', ')}.</p>}
          <ul className="tech-unit-list small">
            {sel.totalNow > 0 && <li className="list-head">Siempre ({sel.now.length}/{sel.totalNow})</li>}
            {sel.now.map((s) => skillLi(s, '✦', '', 'ok'))}
            {sel.missNow.map((s) => skillLi(s, '○', '', 'off'))}
            {!sel.total && <li className="muted">Ninguna habilidad del árbol de {owner} le cambia la tarjeta.</li>}
          </ul>
          {sel.totalR7 > 0 && (
            <ul className="tech-unit-list small">
              <li className="list-head">Solo con la unidad en rango 7+ ({sel.r7.length}/{sel.totalR7})</li>
              {sel.r7.map((s) => skillLi(s, '✦', '', 'ok'))}
              {sel.missR7.map((s) => skillLi(s, '○', '', 'off'))}
            </ul>
          )}
          {sel.missing.length > 0 && (() => {
            // Las habilidades por su nombre en el árbol (las de monturas y objetos no se compran aquí)
            const keys = tree.rows.flat().filter((n) => n.visible && !n.isMount && sel.missing.includes(n.name)).map((n) => n.key);
            const res = keys.length ? buyNodes(selection, tree, keys) : null;
            return (
              <p className="small">
                <button className="ghost" disabled={!res}
                  onClick={() => res && onChange(res.sel)}
                  title="Compra en el árbol las habilidades que le faltan a esta unidad (al máximo) y las previas que pidan">
                  Comprar las {keys.length} que le faltan
                </button>
                {res && res.missing > 0 && <span className="muted"> · {res.missing} no caben o están bloqueadas por una excluyente</span>}
              </p>
            );
          })()}
          {card && <UnitBuffSummary card={card} labels={labels} onClose={() => setSelected(null)} />}
        </div>
      )}
    </div>
  );
}
