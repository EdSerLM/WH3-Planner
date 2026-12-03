import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { BuildSelection, CharacterTree, ComputeResult, SkillNode } from '../types';
import { blockedBy, buyHint, decrement, fillAll, increment, isAvailable, levelOf, normalize, pointsUsed, rankOf, setRank, whyNotBuy } from '../treeLogic';
import { MAX_RANK, isFreeLevel } from '../rankRules';
import { SkillIcon } from './SkillIcon';
import { Modal } from './Modal';
import { ItemsPanel } from './ItemsPanel';
import { spellPick } from '../spellPicks';
import { BannerPick } from './BannerPick';
import { FormPick } from './FormPick';
import type { BannerOption } from '../types';
import { norm } from '../text';

interface Props {
  /** Estandartes que puede llevar este personaje (de él o de otros del ejército) */
  banners?: BannerOption[];
  tree: CharacterTree;
  selection: BuildSelection;
  onChange: (sel: BuildSelection) => void;
  info?: ComputeResult['builds'][number];
  campaign?: string;
}

const KIND_LABEL: Record<string, string> = {
  battle: 'Batalla',
  campaign: 'Campaña',
  magic: 'Magia',
  ability: 'Habilidad',
  mount: 'Montura',
  attribute: 'Atributo',
  other: 'Otro',
};

const TARGET_LABEL: Record<string, string> = { self: 'propio', army: 'ejército', lord: 'al señor', chars: 'personajes', none: '' };

interface Hover {
  node: SkillNode;
  rect: DOMRect;
}

export function SkillTree({ tree, selection: rawSelection, onChange, info, banners, campaign }: Props) {
  // Siempre trabajamos con el rango ya recalculado
  const selection = useMemo(() => normalize(rawSelection, tree), [rawSelection, tree]);
  const [hover, setHover] = useState<Hover | null>(null);
  const rows = useMemo(
    () =>
      tree.rows
        .map((r, i) => ({ label: tree.rowLabels?.[i] ?? '', nodes: r.filter((n) => n.visible).sort((a, b) => a.col - b.col) }))
        .filter((r) => r.nodes.length),
    [tree],
  );
  const rank = rankOf(selection);
  const used = pointsUsed(selection, tree);
  const floor = selection.rank ?? 1;
  const fill = useMemo(() => fillAll(selection, tree), [selection, tree]);
  const mounts = tree.rows.flat().filter((n) => n.isMount);
  // Elegir una montura: si no está comprada, se compra (y el rango sube si hace falta)
  const pickMount = (key: string) => {
    if (!key) return onChange({ ...selection, mount: null });
    const node = mounts.find((m) => m.key === key)!;
    let next = selection;
    if (levelOf(selection, node) === 0) next = normalize(increment(selection, node, tree), tree);
    onChange({ ...next, mount: levelOf(next, node) > 0 ? key : next.mount ?? null });
  };
  const mountRank = (n: SkillNode) => n.levels[0]?.autoRank ?? n.levels[0]?.requiredRank;
  // Rasgos de recompensa de victoria (parche 9.0.5): el personaje que da la victoria corta llega con uno de estos
  const isReward = (b: { skillKey?: string; key: string }) => /unique_reward/.test(b.skillKey ?? b.key);
  const innates = tree.background.filter((b) => !b.autoActive).sort((a, b) => Number(isReward(b)) - Number(isReward(a)));
  // Ejemplar de la Torre Blanca: el juego le quita el rasgo innato (y los demás de fondo) al invocarlo
  const exemplar = (selection.items ?? []).some((k) => k.startsWith('exemplar:'));
  const innateValue = exemplar ? null : selection.innate === undefined ? tree.defaultInnate : selection.innate;
  const [showInnates, setShowInnates] = useState(false);
  const [traitQ, setTraitQ] = useState('');
  // Textos de efecto de un rasgo (y uno corto para el desplegable)
  const traitLines = (b: SkillNode) => b.levels.flatMap((l) => l.effects).filter((e) => e.text).map((e) => ({ text: e.text, kind: e.kind }));
  const traitShort = (b: SkillNode) => {
    const ls = traitLines(b);
    const main = ls.find((l) => l.kind === 'battle' || l.kind === 'attribute') ?? ls[0];
    if (!main) return '';
    const t = main.text.replace(/\s*\([^)]*\)\s*$/, '');
    return (t.length > 58 ? t.slice(0, 56) + '…' : t) + (ls.length > 1 ? ` (+${ls.length - 1})` : '');
  };
  const innateSel = innates.find((b) => b.key === innateValue);

  const show = (n: SkillNode, el: HTMLElement) => setHover({ node: n, rect: el.getBoundingClientRect() });
  // La ventanita va pegada al nodo: al hacer scroll se cierra
  useEffect(() => {
    const close = () => setHover(null);
    window.addEventListener('scroll', close, true);
    return () => window.removeEventListener('scroll', close, true);
  }, []);

  return (
    <div className="tree" onMouseLeave={() => setHover(null)}>
      {tree.role && (
        <div className="char-role">
          {tree.role.bullets.length > 0 && (
            <span className="role-bullets">
              {tree.role.bullets.map((b) => <span key={b.name} className={'role-chip' + (b.good ? '' : ' bad')} title={b.tip}>{b.name}</span>)}
            </span>
          )}
          {tree.role.desc && <span className="role-desc">{tree.role.desc}</span>}
        </div>
      )}
      <div className="tree-head">
        <div className="rank-bar">
          <label title="El rango sube solo al comprar habilidades (1 punto por rango, o el rango que pida la habilidad).">
            Rango <b className="rank-num">{rank}</b>
          </label>
          <span className="muted small">mínimo</span>
          <button className="ghost" onClick={() => onChange(setRank(selection, tree, Math.min(floor, rank) - 1))} disabled={rank <= 1}>−</button>
          <input
            type="range" min={1} max={MAX_RANK} value={rank}
            title="Fija un rango mínimo (para ver lo que se desbloquea solo). Bajarlo quita lo que ya no cabe."
            onChange={(e) => onChange(setRank(selection, tree, Number(e.target.value)))}
          />
          <button className="ghost" onClick={() => onChange(setRank(selection, tree, rank + 1))} disabled={rank >= MAX_RANK}>+</button>
          <span className="rank-points" title="Se gana 1 punto por cada subida de rango: 49 en rango 50">
            Puntos <b>{used}</b><span className="muted"> / {Math.max(0, rank - 1)}</span>
          </span>
          {selection.rankOver ? <span className="bad">No cabe: necesitaría rango {selection.rankOver}</span> : null}
          <button
            className="ghost"
            disabled={fill.added === 0}
            style={{ marginLeft: 'auto' }}
            title={
              (fill.missing > 0
                ? `Gasta todos los puntos hasta rango ${MAX_RANK}, fila por fila de arriba abajo. No cabe todo: ${fill.missing} habilidad(es) se quedan sin comprar (quita con clic derecho y elige otras).`
                : `Compra todas las habilidades del árbol (caben en rango ${MAX_RANK}).`) +
              ' Respeta lo que ya tengas; en las excluyentes se queda con la elegida, o la primera.'
            }
            onClick={() => onChange(fill.sel)}
          >
            ✦ Asignar todo
          </button>
          <button className="ghost" onClick={() => onChange(normalize({ ...selection, levels: {}, mount: null, rank: 1 }, tree))} title="Quita todas las habilidades y la montura">↺ Reiniciar</button>
        </div>
        <div className="tree-options">
          <label>
            Montura:{' '}
            <select value={selection.mount ?? ''} onChange={(e) => pickMount(e.target.value)} title="Al elegir una montura se compra en el árbol (y el rango sube si la pide)">
              <option value="">A pie</option>
              {mounts.map((m) => (
                <option key={m.key} value={m.key}>
                  {m.name}{levelOf(selection, m) > 0 ? '' : mountRank(m) ? ` (rango ${mountRank(m)})` : ' (comprar)'}
                </option>
              ))}
            </select>
          </label>
          {innates.length > 0 && (
            <label title="En el juego cada personaje recibe un rasgo innato (al azar para los genéricos; fijo para muchos legendarios).">
              Rasgo innato:{' '}
              <select value={innateValue ?? ''} disabled={exemplar} title={exemplar ? 'Ejemplar de la Torre Blanca: al invocarlo, el juego le quita el rasgo innato y le pone sus 2 rasgos propios' : undefined} onChange={(e) => onChange({ ...selection, innate: e.target.value || null })}>
                <option value="">Ninguno / no sé</option>
                {[true, false].map((rw) => {
                  const list = innates.filter((b) => isReward(b) === rw).sort((a, b) => (a.influence ?? 0) - (b.influence ?? 0));
                  if (!list.length) return null;
                  const opts = list.map((b) => (
                    <option key={b.key} value={b.key} title={traitLines(b).map((l) => l.text).join('\n')}>
                      {rw ? '🏆 ' : ''}{b.influence ? `⚜${b.influence} · ` : ''}{b.name || b.skillKey}{traitShort(b) ? ` — ${traitShort(b)}` : ''}
                    </option>
                  ));
                  return rw ? <optgroup key="rw" label="Recompensa de victoria (campaña corta)">{opts}</optgroup> : <optgroup key="n" label="Rasgos normales">{opts}</optgroup>;
                })}
              </select>{' '}
              {exemplar && <span className="small muted"> 🏛️ Ejemplar: sin rasgo innato (el juego se lo quita)</span>}
              <button type="button" className="ghost small" disabled={exemplar} onClick={(e) => { e.preventDefault(); setShowInnates(true); }} title="Ver todos los rasgos con sus efectos y elegir uno">
                Ver todos ({innates.length})
              </button>
            </label>
          )}
          {/tze_the_changeling/.test(tree.key) && (
            <FormPick tree={tree} value={selection.form ?? null} onChange={(form) => onChange({ ...selection, form })} />
          )}
          {(tree.heroActions?.length ?? 0) > 0 && (() => {
            const nodes = [...tree.rows.flat(), ...tree.background];
            const lv = (sk: string) => { const n = nodes.find((x) => x.skillKey === sk); return n ? levelOf(selection, n) : 0; };
            const enabledBy = (a: NonNullable<CharacterTree['heroActions']>[number]) =>
              nodes.find((n) => { const l = levelOf(selection, n); return l > 0 && n.levels[l - 1]?.effects.some((e) => a.enable.includes(e.key)); });
            const total = (a: NonNullable<CharacterTree['heroActions']>[number], o: { key: string; base: number }) =>
              o.base + Math.max(0, ...(a.buffs ?? []).filter((x) => x.o === o.key && lv(x.sk) === x.lv).map((x) => x.v));
            const summary = (a: NonNullable<CharacterTree['heroActions']>[number]) =>
              a.outcomes.flatMap((o) => o.effects.map((e) => e.text).filter(Boolean).map((t) => t.replace(/([+-]?)(\d+(?:[.,]\d+)?)/, (_m, sg) => `${sg || '+'}${total(a, o)}`))).join(' · ');
            const cur = tree.heroActions!.find((a) => a.key === selection.heroAction);
            return (
              <label title="Acción de héroe «Ayudar al ejército»: el héroe hace una a la vez y da su efecto a todo su ejército. Solo aparecen activas las que desbloquea su árbol.">
                Acción en el ejército:{' '}
                <select value={selection.heroAction ?? ''} onChange={(e) => onChange({ ...selection, heroAction: e.target.value || null })}>
                  <option value="">Ninguna</option>
                  {tree.heroActions!.map((a) => (
                    <option key={a.key} value={a.key} disabled={!enabledBy(a)}>
                      {a.name}{enabledBy(a) ? ` — ${summary(a)}` : ' (compra su habilidad)'}
                    </option>
                  ))}
                </select>
                {cur && !enabledBy(cur) && <span className="warn small"> No cuenta: compra «{cur.name}» en el árbol</span>}
              </label>
            );
          })()}
          <span className="muted small legend">
            <i className="lg bought" /> comprada <i className="lg auto" /> por rango (gratis) <i className="lg rank" /> requiere rango <i className="lg blocked" /> excluida
          </span>
        </div>
        {innates.length > 0 && innateSel && (
          <div className="trait-info small">
            <b>{innateSel.name}:</b> {traitLines(innateSel).map((l) => l.text).join(' · ') || 'sin efectos de juego'}
          </div>
        )}
        {showInnates && (
          <Modal
            title={`Rasgo innato (${innates.length})`}
            onClose={() => setShowInnates(false)}
            head={<input autoFocus placeholder="Buscar por nombre o efecto…" value={traitQ} onChange={(e) => setTraitQ(e.target.value)} />}
          >
            {(() => {
              const t = norm(traitQ.trim());
              const hits = innates.filter((b) => !t || norm(b.name || b.skillKey || '').includes(t) || traitLines(b).some((l) => norm(l.text).includes(t)));
              const card = (b: SkillNode) => (
                <button
                  key={b.key}
                  type="button"
                  className={'trait-card' + (b.key === innateValue ? ' on' : '')}
                  onClick={() => { onChange({ ...selection, innate: b.key }); setShowInnates(false); }}
                  title="Elegir este rasgo"
                >
                  <b>{isReward(b) ? '🏆 ' : ''}{b.name || b.skillKey}{b.influence ? <span className="inf-tag" title="Influencia para reclutarlo con este rasgo">⚜ {b.influence}</span> : null}</b>
                  {isReward(b) && <span className="small reward-tag">Recompensa de victoria: el personaje que da la victoria corta llega con este rasgo, rango 20 y objetos raros.</span>}
                  {b.description && <span className="muted small trait-desc">{b.description}</span>}
                  <ul>
                    {traitLines(b).map((l, i) => (
                      <li key={i} className={l.kind}>{l.text}</li>
                    ))}
                  </ul>
                </button>
              );
              // Altos Elfos: el rasgo se paga con Influencia al reclutar; se agrupan por costo, del más barato al más caro
              const costs = [...new Set(hits.map((b) => b.influence ?? 0))].sort((a, b) => a - b);
              if (costs.length < 2 && !costs[0]) return <div className="trait-list in-modal">{hits.map(card)}</div>;
              return costs.map((c) => (
                <div key={c} className="trait-group">
                  <div className="trait-group-head">{c ? <>⚜ {c} de Influencia</> : 'Sin costo'} <span className="muted small">({hits.filter((b) => (b.influence ?? 0) === c).length})</span></div>
                  <div className="trait-list in-modal">{hits.filter((b) => (b.influence ?? 0) === c).map(card)}</div>
                </div>
              ));
            })()}
          </Modal>
        )}
        <ItemsPanel tree={tree} selection={selection} onChange={onChange} campaign={campaign} />
        <BannerPick options={banners} value={selection.banner} onChange={(k) => onChange({ ...selection, banner: k })} />
        {info?.warnings.length ? <div className="warn">{info.warnings.join(' · ')}</div> : null}
      </div>

      <div className="tree-rows">
        {rows.map((row, i) => (
          <div className="tree-row" key={i}>
            <div className="row-label">{row.label}</div>
            <div className="row-nodes">
              {row.nodes.map((n) => {
                const lvl = levelOf(selection, n);
                const avail = isAvailable(n, selection, tree);
                const blocked = blockedBy(n, selection, tree);
                const reason = whyNotBuy(n, selection, tree);
                const next = n.levels[lvl];
                const autoAll = n.levels.every((l) => l.autoRank);
                const rankLocked = lvl === 0 && !!next && ((next.requiredRank ?? 0) > rank || (!!next.autoRank && next.autoRank > rank));
                const freeNow = lvl > 0 && Array.from({ length: lvl }, (_, j) => isFreeLevel(n, j, rank)).every(Boolean);
                const cls = [
                  'node',
                  lvl > 0 ? (freeNow ? 'auto' : 'bought') : blocked ? 'blocked' : rankLocked ? 'rank-locked' : avail ? 'avail' : 'locked',
                  lvl === n.levels.length && lvl > 0 ? 'max' : '',
                  tree.exclusiveGroups?.some((g) => g.nodes.includes(n.key)) ? 'excl' : '',
                  nodePick(n) ? 'rec' : '',
                ].join(' ');
                let badge = '';
                if (next?.autoRank && next.autoRank > rank) badge = `auto R${next.autoRank}`;
                else if (next?.requiredRank && next.requiredRank > rank) badge = `R${next.requiredRank}`;
                return (
                  <button
                    key={n.key}
                    className={cls}
                    onClick={() => onChange(increment(selection, n, tree))}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      onChange(decrement(selection, n, tree));
                    }}
                    onMouseEnter={(e) => show(n, e.currentTarget)}
                    onFocus={(e) => show(n, e.currentTarget)}
                    onBlur={() => setHover(null)}
                  >
                    <SkillIcon node={n} />
                    {nodePick(n) && <span className="rec-star" title={nodePick(n)}>★</span>}
                    <span className="node-body">
                      <span className="node-name">{blocked ? '⛓ ' : ''}{n.name}</span>
                      <span className="node-foot">
                        <span className="pips">
                          {n.levels.map((l, j) => (
                            <i key={j} className={(j < lvl ? (isFreeLevel(n, j, rank) ? 'free' : 'on') : '') + (l.autoRank ? ' a' : '')} />
                          ))}
                        </span>
                        {badge && <span className={'rank-badge' + (autoAll ? ' auto' : '')}>{badge}</span>}
                        {!badge && reason && lvl < n.levels.length && lvl === 0 && !blocked && <span className="rank-badge dim">🔒</span>}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      <p className="small muted">Clic: subir · Clic derecho: bajar · Lo que da el rango (monturas, Immortality, Soldiers of Renown…) se activa solo al subir el rango.</p>

      {hover && <Tooltip key={hover.node.key} hover={hover} tree={tree} selection={selection} />}
    </div>
  );
}

/**
 * Recomendación de los foros para la habilidad: si da el hechizo (o su versión mejorada) o si mejora solo a ese hechizo.
 * Las que mejoran a todo un saber ("-10% de espera a los hechizos del Saber del Metal") no se marcan.
 */
function nodePick(n: SkillNode): string | undefined {
  const targets = new Set<string>();
  for (const l of n.levels) {
    for (const k of l.abilities ?? []) { const p = spellPick(k); if (p) return p; }
    for (const e of l.effects) {
      if (e.ability) { const p = spellPick(e.ability); if (p) return p; }
      const t = (e as { abilityTarget?: string }).abilityTarget;
      if (t) targets.add(t.replace(/_upgraded$/, ''));
    }
  }
  if (targets.size === 1) return spellPick([...targets][0]);
  return undefined;
}

function Tooltip({ hover, tree, selection }: { hover: Hover; tree: CharacterTree; selection: BuildSelection }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: -9999, top: 0 });
  const { node, rect } = hover;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let left = rect.right + 10;
    if (left + w > vw - 8) left = rect.left - w - 10; // a la izquierda si no cabe
    if (left < 8) left = Math.max(8, Math.min(vw - w - 8, rect.left)); // pantallas angostas
    let top = rect.top;
    if (left === rect.left || (left > rect.left - w && left < rect.right)) top = rect.bottom + 8;
    top = Math.max(8, Math.min(top, vh - h - 8));
    setPos({ left, top });
  }, [rect, node]);

  const level = levelOf(selection, node);
  const rank = rankOf(selection);
  const blocked = blockedBy(node, selection, tree);
  const reason = whyNotBuy(node, selection, tree);
  const group = tree.exclusiveGroups?.find((g) => g.nodes.includes(node.key));
  const all = tree.rows.flat();

  return (
    <div className="tooltip" ref={ref} style={{ left: pos.left, top: pos.top }}>
      <div className="tt-head">
        <SkillIcon node={node} size={42} />
        <div>
          <h4>{node.name} <span className="muted">({level}/{node.levels.length})</span></h4>
          {node.nameEn && node.nameEn !== node.name && <div className="muted small">{node.nameEn}</div>}
          {node.description && <div className="tt-desc">{node.description}</div>}
        </div>
      </div>
      {nodePick(node) && <div className="rec-msg">★ {nodePick(node)}</div>}
      {blocked && <div className="blocked-msg">⛓ Bloqueada por otra habilidad: {blocked.by.join(', ')}. Quítala (clic derecho) para elegir esta.</div>}
      {!blocked && reason && level < node.levels.length && <div className="reason">{reason}</div>}
      {!reason && buyHint(node, selection) && <div className="hint">{buyHint(node, selection)}</div>}
      {group && (
        <div className="muted small">
          Excluyente{group.name === 'Excluyentes del juego' ? '' : ` (${group.name})`}: elige {group.max} de {group.nodes.map((k) => all.find((n) => n.key === k)?.name ?? k).join(' / ')}
        </div>
      )}
      {node.levels.map((l, i) => (
        <div key={i} className={'lvl' + (i < level ? ' have' : '') + (i + 1 === level ? ' current' : '')}>
          <div className="lvl-head">
            Nivel {i + 1}
            {l.autoRank ? <span className={l.autoRank <= rank ? 'ok' : 'muted'}> · se desbloquea sola en rango {l.autoRank}</span> : null}
            {l.requiredRank ? <span className={l.requiredRank <= rank ? 'ok' : 'bad'}> · requiere rango {l.requiredRank}</span> : null}
            {i < node.pointsOnCreation ? <span className="ok"> · gratis desde el inicio</span> : null}
          </div>
          <ul>
            {l.effects.filter((e) => e.text).map((e, j) => (
              <li key={`e:${j}`} title={e.textEn && e.textEn !== e.text ? `Original: ${e.textEn}` : undefined}>
                <span className={'tag ' + e.kind}>{KIND_LABEL[e.kind]}{e.target !== 'none' && e.kind === 'battle' ? ` · ${TARGET_LABEL[e.target]}` : ''}</span>{' '}
                {e.text}
                {e.units?.length ? <span className="muted"> ({e.units.length} unidades)</span> : null}
              </li>
            ))}
            {[...new Set(l.abilities)].map((k) => {
              const a = tree.abilityInfo[k];
              if (!a) return null;
              return (
                <li key={`a:${k}`} className="ability-line">
                  <span className="tag ability">{a.passive ? 'Pasiva' : a.type ?? 'Habilidad'}</span> <b>{a.name}</b>
                  {a.duration > 0 ? ` · ${a.duration} s` : ''}
                  {a.cooldown ? ` · recarga ${a.cooldown} s` : ''}
                  {a.range ? ` · ${a.range} m` : ''}
                  {a.stats.length ? <div className="muted small">{a.stats.map((s) => s.d).join(', ')}</div> : null}
                  {a.enemyStats?.length ? <div className="small bad">{a.contact ? `Al golpear aplica ${a.contact} a los enemigos` : 'Enemigos'}: {a.enemyStats.map((s) => s.d).join(', ')}</div> : null}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
      <div className="muted small">Clave: {node.skillKey}</div>
    </div>
  );
}
