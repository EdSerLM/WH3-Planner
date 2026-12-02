import { fmtStat } from '../statFormat';
import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import type { AbilityTiming, ArmyState, CampaignFaction, ComputedCard, DpsRow, TimedAbilityInfo, UnitData } from '../types';
import { GROUP_ORDER, groupIndex, groupInfo, isRoR, isMA } from '../unitGroups';
import { UnitIcon } from './UnitIcon';
import { PickStrip, RosterDuelStrip, Tier, type MatchupCount } from './ArmySetup';
import { campaignUnits } from '../campaign';
import { AbilityImg, GroupIcon, StatImg } from '../gameIcons';

interface Props {
  army: ArmyState;
  cards: ComputedCard[];
  units: UnitData[];
  ownName: string;
  /** Facción de campaña elegida: limita el resto del roster que se compara */
  campaign?: CampaignFaction;
}

interface Target { ror?: boolean; key: string; name: string; caste: string; group?: string; cost?: number; models?: number; tier?: number }
interface Faction { key: string; name: string }

type SortKey = 'name' | 'group' | 'tier' | 'hit' | 'dmg' | 'res' | 'dps' | 'ttk' | 'eff' | 'cost' | 'back' | 'duel';
interface SortState { key: SortKey; dir: 1 | -1 }
type GroupBy = '' | 'type' | 'tier';
type Verdict = 'win' | 'even' | 'lose';

/** ★ a las de más duelos ganados menos perdidos (empates incluidos), si hay con qué comparar */
function bestOf(matchups: Record<string, MatchupCount>): Set<string> {
  const scored = Object.entries(matchups).filter(([, m]) => m.win + m.even + m.lose > 0);
  if (scored.length < 2) return new Set<string>();
  const score = (m: MatchupCount) => m.win - m.lose;
  const top = Math.max(...scored.map(([, m]) => score(m)));
  return new Set(scored.filter(([, m]) => score(m) === top).map(([id]) => id));
}
const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V'];

const OWN = '__propia__';
const DEFAULT_TARGETS = ['wh_main_chs_warriors', 'wh_main_chs_chosen', 'wh_main_chs_marauder', 'wh_main_chs_spawn'];
const STORE = 'wh3-planner:dps-targets';
const STORE_VIEW = 'wh3-planner:dps-view';
// Unidad atacante y dirección elegidas: el panel se desmonta al cambiar de pestaña
const STORE_PICK = 'wh3-planner:dps-pick';
/** Fuego concentrado: otras unidades del ejército que pegan al mismo objetivo (se puede repetir una para varias copias) */
const STORE_FOCUS = 'wh3-planner:dps-focus';
type AttackDir = 'front' | 'flank' | 'rear';
type AttackMode = 'melee' | 'ranged';

// Columnas: qué es cada una y cómo se calcula (se ve al pasar el ratón por el encabezado)
const COL_ICON: Partial<Record<SortKey, [string, string]>> = { hit: ['ma', '🎯'], dmg: ['dmg', '💥'], res: ['res', '✨'], dps: ['ws', '⚔️'], ttk: ['hp', '❤️'], back: ['md', '🛡️'] };
const SHORT: Partial<Record<SortKey, string>> = { dmg: 'Daño', ttk: 'Matas en', back: 'Te matan', eff: 'DPS/1k' };
const COLS: { key: SortKey; label: string; tip: string; firstDir: 1 | -1 }[] = [
  { key: 'hit', label: 'Acierto', firstDir: -1, tip: 'Probabilidad de acertar cada golpe.\n35 + Ataque melee + bonus contra grandes o infantería − Defensa melee del objetivo (×0.6 por el flanco, ×0.3 por la espalda), entre 8% y 90%.' },
  { key: 'dmg', label: 'Daño/golpe', firstDir: -1, tip: 'Daño de cada golpe que acierta.\nEl bonus contra tipo se suma al daño (repartido entre base y perforante). La armadura quita en promedio 0.75 × Armadura % del daño base (sigue contando arriba de 100, hasta 200). Luego se restan las resistencias y no pasa de la vida de un modelo.' },
  { key: 'res', label: 'Res.', firstDir: 1, tip: 'Resistencia total del objetivo: se suman salvación + física (no cuenta si tus ataques son mágicos) + fuego (si son flamígeros), tope 90%.\nNegativa = debilidad (recibe más daño).' },
  { key: 'dps', label: 'DPS', firstDir: -1, tip: 'Daño por segundo de toda la unidad.\nModelos × Acierto × Daño por golpe ÷ Intervalo de ataque.' },
  { key: 'ttk', label: 'Tiempo para matar', firstDir: 1, tip: 'Segundos para acabar con toda la unidad enemiga.\nVida total del objetivo ÷ DPS.' },
  { key: 'back', label: 'Te matan en', firstDir: 1, tip: 'Al revés: segundos que tarda el enemigo (stats base, con tus debufos) en matar a tu unidad (con sus bufos), con la misma fórmula.' },
  { key: 'duel', label: 'Resultado', firstDir: -1, tip: 'Quién gana el duelo cuerpo a cuerpo, uno contra uno.\nCompara cuánto tardas en matarlos contra cuánto tardan ellos en matarte:\n✅ Ganas: los matas al menos 20% más rápido\n⚖️ Parejo: menos de 20% de diferencia\n❌ Pierdes: te matan al menos 20% más rápido\nNo cuenta carga, liderazgo ni huida.' },
  { key: 'eff', label: 'DPS/1000 MP', firstDir: -1, tip: 'Eficiencia: DPS por cada 1000 de coste de tu unidad. Sirve para comparar unidades caras y baratas.' },
];

function loadJson<T extends object>(key: string, fallback: T): T {
  try {
    const r = localStorage.getItem(key);
    return r ? { ...fallback, ...JSON.parse(r) } : fallback;
  } catch {
    return fallback;
  }
}
function loadTargets(): string[] | null {
  try {
    const r = localStorage.getItem(STORE);
    return r ? JSON.parse(r) : null;
  } catch {
    return null;
  }
}

function sortValue(r: DpsRow, k: SortKey): number | string {
  switch (k) {
    case 'name': return r.targetName;
    case 'group': return groupIndex(r.info?.group);
    case 'tier': return r.info?.tier ?? 0;
    case 'hit': return r.hitChance;
    case 'dmg': return r.dmgPerHit;
    case 'res': return r.resistanceUsed;
    case 'dps': return r.dps;
    case 'ttk': return Number.isFinite(r.timeToKill) ? r.timeToKill : 1e9;
    case 'eff': return r.efficiency ?? -1;
    case 'cost': return r.info?.cost ?? 0;
    case 'back': return r.duel && Number.isFinite(r.duel.enemy.timeToKill) ? r.duel.enemy.timeToKill : 1e9;
    case 'duel': return r.duel?.ratio ?? 0;
  }
}

type ResKey = 'ward' | 'physical' | 'missile' | 'magic' | 'flame';
const RES_ES: [ResKey, string][] = [
  ['ward', 'Salvación'], ['physical', 'Física'], ['missile', 'Proyectiles'], ['magic', 'Mágica'], ['flame', 'Fuego'],
];
const RES_ICON: Record<ResKey, string> = { ward: 'resWard', physical: 'resPhysical', missile: 'resMissile', magic: 'resMagic', flame: 'resFlame' };

export function DpsPanel({ army, cards, units, ownName, campaign }: Props) {
  const [pick] = useState(() => loadJson(STORE_PICK, { attacker: '', dir: 'front' as AttackDir }));
  const [attacker, setAttacker] = useState<string>(pick.attacker);
  const [targets, setTargets] = useState<string[]>(() => loadTargets() ?? DEFAULT_TARGETS);
  const [rawRows, setRows] = useState<DpsRow[]>([]);
  const [focus, setFocus] = useState<string[]>(() => { try { const v = JSON.parse(localStorage.getItem(STORE_FOCUS) ?? '[]'); return Array.isArray(v) ? v : []; } catch { return []; } });
  useEffect(() => { try { localStorage.setItem(STORE_FOCUS, JSON.stringify(focus)); } catch { /* sin almacenamiento */ } }, [focus]);
  const [focusRows, setFocusRows] = useState<Record<string, DpsRow[]>>({});
  // Copias de la misma unidad que le pegan al mismo objetivo (p. ej. 4 Kossars disparando juntos)
  const [copies, setCopies] = useState(1);
  useEffect(() => { setCopies(1); }, [attacker]);
  const inArmy = army.units?.find((u) => u.card === attacker)?.count ?? 1;
  const [info, setInfo] = useState<{ disclaimer: string; debuffs: string[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [factions, setFactions] = useState<Faction[]>([]);
  const [faction, setFaction] = useState<string>(OWN);
  const [factionUnits, setFactionUnits] = useState<Target[]>([]);
  const [groupFilter, setGroupFilter] = useState('');
  // grouped (booleano) es de versiones anteriores: equivale a agrupar por tipo
  // noRor: sin Regimientos de Renombre; verdict: solo los duelos con ese resultado;
  // single: mostrar los objetivos de un solo modelo (ocultos por defecto: el duelo no los calcula bien); mode: melee o distancia
  const [view, setView] = useState<{ sort: SortState; grouped: boolean; groupBy?: GroupBy; noRor?: boolean; noRorMine?: boolean; noMa?: boolean; single?: boolean; chars?: boolean; verdict?: Verdict | ''; mode?: AttackMode; timing?: AbilityTiming; recharge?: boolean }>(() =>
    loadJson(STORE_VIEW, { sort: { key: 'ttk', dir: 1 } as SortState, grouped: false }),
  );
  const groupBy: GroupBy = view.groupBy ?? (view.grouped ? 'type' : '');
  // Duelo de personajes: el enemigo de un solo modelo con su árbol, regeneración y activas (para atacantes de un solo modelo)
  const chars = !!view.chars;
  const mode: AttackMode = view.mode ?? 'melee';
  // Habilidades con duración: siempre puestas, un uso o relanzarlas al recargar; y si se ve la línea de recargas
  const timing: AbilityTiming = view.timing ?? 'relaunch';
  const showRecharge = view.recharge ?? true;
  const [timedAbilities, setTimedAbilities] = useState<TimedAbilityInfo[]>([]);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [dir, setDir] = useState<AttackDir>(pick.dir);
  // Las filas son de este atacante y dirección; si no coinciden con lo elegido, se está recalculando
  const [rowsFor, setRowsFor] = useState('');

  useEffect(() => {
    api.factions().then(setFactions).catch(() => setFactions([]));
  }, []);

  useEffect(() => {
    if (faction === OWN) {
      setFactionUnits(units.map((u) => ({ key: u.card, name: u.name, caste: u.casteEs ?? u.caste, group: u.group, cost: u.cost, models: u.models })));
      return;
    }
    api.targets(faction).then(setFactionUnits).catch(() => setFactionUnits([]));
  }, [faction, units]);

  useEffect(() => {
    try {
      localStorage.setItem(STORE, JSON.stringify(targets));
    } catch {
      /* sin almacenamiento */
    }
  }, [targets]);

  useEffect(() => {
    try {
      localStorage.setItem(STORE_VIEW, JSON.stringify(view));
    } catch {
      /* sin almacenamiento */
    }
  }, [view]);

  useEffect(() => {
    if (!attacker) return;
    try {
      localStorage.setItem(STORE_PICK, JSON.stringify({ attacker, dir }));
    } catch {
      /* sin almacenamiento */
    }
  }, [attacker, dir]);

  useEffect(() => {
    if (!cards.find((c) => c.id === attacker) && cards.length) setAttacker(cards[0].id);
  }, [cards, attacker]);

  useEffect(() => {
    if (!attacker || !targets.length) {
      setRows([]);
      return;
    }
    // Una respuesta que llega tarde (de otro atacante o de un cambio anterior) se descarta
    let stale = false;
    const t = setTimeout(() => {
      api
        .dps(army, attacker, targets, dir, mode, timing, chars)
        .then((r) => {
          if (stale) return;
          // Objetivos guardados con claves viejas y nuevas de la misma unidad: el backend los resuelve a la misma
          // (r.target) y salían filas repetidas, que dejaban filas viejas en la tabla. Una fila por unidad.
          const seen = new Set<string>();
          const uniq = r.rows.filter((x) => !seen.has(x.target) && !!seen.add(x.target));
          setRows(uniq);
          // Si el backend resolvió todos (misma cantidad y orden), se guardan con la clave actual y sin repetir
          if (r.rows.length === targets.length && r.rows.some((x, i) => x.target !== targets[i])) setTargets(uniq.map((x) => x.target));
          setRowsFor(`${attacker}|${dir}|${mode}|${timing}|${chars}`);
          setInfo({ disclaimer: r.disclaimer, debuffs: r.debuffs });
          setTimedAbilities(r.abilities ?? []);
          setErr(null);
        })
        .catch((e) => { if (!stale) setErr(e.message); });
    }, 200);
    return () => { stale = true; clearTimeout(t); };
  }, [army, attacker, targets, dir, mode, timing, chars]);
  // Fuego concentrado: el DPS de cada unidad extra contra los mismos objetivos
  const focusIds = useMemo(() => [...new Set(focus.filter((id) => cards.some((c) => c.id === id)))], [focus, cards]);
  useEffect(() => {
    if (!focusIds.length || !targets.length) { setFocusRows({}); return; }
    let stale = false;
    const t = setTimeout(() => {
      Promise.all(focusIds.map((id) => api.dps(army, id, targets, dir, mode, timing, chars).then((r) => [id, r.rows] as const).catch(() => [id, []] as const)))
        .then((l) => { if (!stale) setFocusRows(Object.fromEntries(l)); });
    }, 250);
    return () => { stale = true; clearTimeout(t); };
  }, [army, focusIds, targets, dir, mode, timing, chars]);
  /**
   * Filas con el fuego concentrado sumado: cada unidad le quita vida a su propio ritmo (vida ÷ su tiempo para matar),
   * así que juntas: tiempo = 1 ÷ (suma de 1 ÷ tiempo de cada una). El DPS se suma.
   */
  const rows = useMemo(() => {
    const extra = focus.filter((id) => focusRows[id]);
    if (!extra.length && copies <= 1) return rawRows;
    return rawRows.map((r) => {
      const others = [
        ...Array.from({ length: copies - 1 }, () => r),
        ...extra.map((id) => focusRows[id].find((x) => x.target === r.target)).filter((x): x is DpsRow => !!x),
      ];
      if (!others.length) return r;
      const rate = [r, ...others].reduce((s, x) => s + (Number.isFinite(x.timeToKill) && x.timeToKill > 0 ? 1 / x.timeToKill : 0), 0);
      const dps = Math.round([r, ...others].reduce((s, x) => s + x.dps, 0) * 10) / 10;
      const timeToKill = rate > 0 ? Math.round((1 / rate) * 10) / 10 : Infinity;
      // El duelo se vuelve a decidir con el tiempo conjunto (mismo umbral que el backend: 1.2 veces)
      let duel = r.duel;
      if (duel) {
        const b = duel.enemy.timeToKill;
        const ratio = !Number.isFinite(timeToKill) && !Number.isFinite(b) ? 1 : !Number.isFinite(timeToKill) ? 0 : !Number.isFinite(b) ? 99 : b / timeToKill;
        duel = { ...duel, ratio: Math.round(ratio * 100) / 100, verdict: ratio >= 1.2 ? 'win' : ratio <= 1 / 1.2 ? 'lose' : 'even' };
      }
      return { ...r, dps, timeToKill, duel, focus: { n: others.length + 1, soloDps: r.dps, soloTtk: r.timeToKill } };
    });
  }, [rawRows, focus, focusRows, copies]);
  const recalculating = !!rows.length && rowsFor !== `${attacker}|${dir}|${mode}|${timing}|${chars}`;

  // Duelos de todas las tarjetas del ejército contra los mismos objetivos, para marcar en la franja las que mejor salen
  const [duels, setDuels] = useState<Record<string, Record<string, Verdict>>>({});
  useEffect(() => {
    if (!targets.length || !cards.length) {
      setDuels({});
      return;
    }
    let stale = false;
    const t = setTimeout(() => {
      api.matchups(army, targets, dir, mode, timing, chars).then((r) => { if (!stale) setDuels(r.cards); }).catch(() => { if (!stale) setDuels({}); });
    }, 400);
    return () => { stale = true; clearTimeout(t); };
  }, [army, targets, dir, mode, timing, chars, cards.length]);
  // Objetivos de un solo modelo (gigantes, dragones, personajes...), por la ficha de cada fila o la lista de la facción
  const singles = useMemo(() => {
    const out = new Set<string>();
    for (const u of factionUnits) if (u.models === 1) out.add(u.key);
    for (const r of rows) if (r.info?.models === 1) out.add(r.target);
    return out;
  }, [factionUnits, rows]);
  // Regimientos de Renombre del rival (marca del juego, o "_ror" en la clave si la unidad no está en la lista)
  const rorKeys = useMemo(() => new Set(factionUnits.filter((u) => isRoR(u)).map((u) => u.key)), [factionUnits]);
  const hidden = useCallback(
    (key: string) => (!!view.noRor && (rorKeys.has(key) || isRoR({ key }))) || (!!view.noMa && isMA({ key })) || (!view.single && !chars && singles.has(key)),
    [view.noRor, view.noMa, view.single, chars, singles, rorKeys],
  );
  const countDuels = useCallback((d: Record<string, Record<string, Verdict>>) => {
    const out: Record<string, MatchupCount> = {};
    for (const [id, m] of Object.entries(d)) {
      const c = { win: 0, even: 0, lose: 0 };
      for (const [target, v] of Object.entries(m)) if (!hidden(target)) c[v]++;
      out[id] = c;
    }
    return out;
  }, [hidden]);
  const matchups = useMemo(() => countDuels(duels), [duels, countDuels]);
  const best = useMemo(() => bestOf(matchups), [matchups]);

  // El resto del roster (lo que la facción de campaña puede tener y no está en el ejército): una de cada, en rango 0 y
  // con los bufos de tu ejército, contra los mismos objetivos
  const rest = useMemo(() => {
    const allowed = campaignUnits(campaign);
    const inArmy = new Set(army.units.map((u) => u.card));
    return units.filter((u) => !inArmy.has(u.card) && (!allowed || allowed.has(u.card)) && (!view.noRorMine || !isRoR(u)) && (!view.noMa || !isMA(u)));
  }, [units, campaign, army.units, view.noRorMine, view.noMa]);
  const [restDuels, setRestDuels] = useState<Record<string, Record<string, Verdict>>>({});
  useEffect(() => {
    if (!targets.length || !rest.length || !cards.length) {
      setRestDuels({});
      return;
    }
    let stale = false;
    const t = setTimeout(() => {
      api.matchups({ ...army, units: rest.map((u) => ({ card: u.card, count: 1 })) }, targets, dir, mode, timing, chars)
        .then((r) => { if (!stale) setRestDuels(r.cards); })
        .catch(() => { if (!stale) setRestDuels({}); });
    }, 600);
    return () => { stale = true; clearTimeout(t); };
  }, [army, rest, targets, dir, mode, timing, chars, cards.length]);
  const restMatchups = useMemo(() => {
    const keep = new Set(rest.map((u) => u.card));
    return countDuels(Object.fromEntries(Object.entries(restDuels).filter(([id]) => keep.has(id))));
  }, [restDuels, rest, countDuels]);
  const restBest = useMemo(() => bestOf(restMatchups), [restMatchups]);
  const [showRest, setShowRest] = useState(false);

  const groups = useMemo(
    () => [...new Set(factionUnits.map((u) => u.group ?? ''))].sort((a, b) => groupIndex(a) - groupIndex(b)),
    [factionUnits],
  );
  const options = useMemo(
    () => factionUnits
      .filter((u) => !groupFilter || (u.group ?? '') === groupFilter)
      .filter((u) => !hidden(u.key))
      .sort((a, b) => groupIndex(a.group) - groupIndex(b.group) || a.name.localeCompare(b.name, 'es')),
    [factionUnits, groupFilter, hidden],
  );
  const isCharacter = (o: Target) => o.group === 'Lords' || o.group === 'Heroes' || /Señor|Héroe/.test(o.caste);
  const add = (key: string) => key && !targets.includes(key) && setTargets([...targets, key]);
  // Señores y héroes entran si está el duelo de personajes o si filtraste por ese tipo
  const withChars = chars || groupFilter === 'Lords' || groupFilter === 'Heroes';
  const addAll = () => setTargets([...new Set([...targets, ...options.filter((o) => withChars || !isCharacter(o)).map((o) => o.key)])].slice(0, 60));

  // Filas visibles: sin Regimientos de Renombre ni de un solo modelo si se pide, y solo el resultado elegido
  const shown = useMemo(
    () => rows.filter((r) => !hidden(r.target) && (!view.verdict || r.duel?.verdict === view.verdict)),
    [rows, hidden, view.verdict],
  );
  const sorted = useMemo(() => {
    const { key, dir } = view.sort;
    return [...shown].sort((a, b) => {
      const va = sortValue(a, key), vb = sortValue(b, key);
      const c = typeof va === 'string' ? va.localeCompare(vb as string, 'es') : va - (vb as number);
      return c * dir || a.targetName.localeCompare(b.targetName, 'es');
    });
  }, [shown, view.sort]);

  const sections = useMemo(() => {
    if (!groupBy) return [{ group: '', rows: sorted }];
    const keyOf = (r: DpsRow) => (groupBy === 'tier' ? String(r.info?.tier ?? 0) : r.info?.group ?? '');
    const m = new Map<string, DpsRow[]>();
    for (const r of sorted) m.set(keyOf(r), [...(m.get(keyOf(r)) ?? []), r]);
    const order = (k: string) => (groupBy === 'tier' ? -Number(k) : groupIndex(k)); // nivel: de élite (V) a básicas (I)
    return [...m.entries()].sort((a, b) => order(a[0]) - order(b[0])).map(([group, rows]) => ({ group, rows }));
  }, [sorted, groupBy]);
  const sectionTitle = (g: string) =>
    groupBy === 'tier'
      ? <><Tier t={Number(g) || undefined} /> <b>{Number(g) ? `Nivel ${ROMAN[Number(g)] ?? g}` : 'Sin nivel'}</b></>
      : <><span className="grp-icon"><GroupIcon g={g} /></span> <b>{groupInfo(g).es}</b></>;

  const maxDps = Math.max(1, ...shown.map((r) => r.dps));
  const finite = shown.filter((r) => Number.isFinite(r.timeToKill)).map((r) => r.timeToKill);
  const count = (v: Verdict) => rows.filter((r) => !hidden(r.target) && r.duel?.verdict === v).length;
  const hiddenSingles = rows.filter((r) => singles.has(r.target)).length;
  const fastest = finite.length > 1 ? Math.min(...finite) : undefined;
  const slowest = finite.length > 1 ? Math.max(...finite) : undefined;

  const sortBy = (key: SortKey, firstDir: 1 | -1) =>
    setView((v) => ({ ...v, sort: v.sort.key === key ? { key, dir: (v.sort.dir * -1) as 1 | -1 } : { key, dir: firstDir } }));
  const arrow = (key: SortKey) => (view.sort.key === key ? (view.sort.dir === 1 ? ' ▲' : ' ▼') : '');
  const toggleOpen = (k: string) => setOpen((s) => {
    const n = new Set(s);
    if (n.has(k)) n.delete(k); else n.add(k);
    return n;
  });

  const attCard = cards.find((c) => c.id === attacker);
  const rechargeCol = showRecharge && timedAbilities.length > 0;

  return (
    <div className="dps">
      <h3>{mode === 'ranged' ? 'Daño a distancia (DPS)' : 'Daño cuerpo a cuerpo (DPS)'}</h3>
      {attCard && (
        <div className="dps-attacker">
          {attCard.art ? <img className="dps-art big" src={`/units/${attCard.art}.png`} alt="" /> : null}
          <div>
            <b>{attCard.name}</b>
            <div className="small muted">{[attCard.caste, attCard.models ? `${attCard.models} modelo${attCard.models === 1 ? '' : 's'}` : '', 'con tus bufos'].filter(Boolean).join(' · ')}</div>
            {mode === 'ranged' ? (
              <div className="small">
                {attCard.stats.missileDmg.final > 0 ? (
                  <>
                    <StatImg stat="missileDmg" emoji="🏹" title="Fuerza de proyectiles" /> {fmtStat(attCard.stats.missileDmg.final)}
                    {' · '}<StatImg stat="range" emoji="📏" title="Alcance" /> {fmtStat(attCard.stats.range.final)}
                    {' · '}<StatImg stat="ammo" emoji="🎯" title="Munición" /> {fmtStat(attCard.stats.ammo.final)}
                    {' · '}<StatImg stat="reload" emoji="⏱️" title="Recarga (s)" /> {fmtStat(attCard.stats.reload.final, 'reload')} s
                  </>
                ) : <span className="warn">No tiene arma a distancia</span>}
              </div>
            ) : (
            <div className="small">
              <StatImg stat="ma" emoji="⚔️" title="Ataque cuerpo a cuerpo" /> {fmtStat(attCard.stats.ma.final)}
              {' · '}<StatImg stat="ws" emoji="💥" title="Fuerza del arma" /> {fmtStat(attCard.stats.dmg.final + attCard.stats.ap.final)} ({fmtStat(attCard.stats.ap.final)} perf.)
              {' · '}<StatImg stat="md" emoji="🛡️" title="Defensa cuerpo a cuerpo" /> {fmtStat(attCard.stats.md.final)}
              {' · '}<StatImg stat="armour" emoji="⛓️" title="Armadura" /> {fmtStat(attCard.stats.armour.final)}
            </div>
            )}
          </div>
          <span className="dps-vs">vs</span>
          <span className="small muted">
            {shown.length} objetivo{shown.length === 1 ? '' : 's'}{shown.length !== rows.length ? ` (de ${rows.length})` : ''}
            {recalculating && <b className="dps-recalc"> · recalculando…</b>}
          </span>
        </div>
      )}
      {attCard && (
        <div className="dps-focus small">
          <b title="Varias unidades pegándole al mismo objetivo: suma su DPS y baja el tiempo para matar">Fuego concentrado:</b>{' '}
          <span className="focus-copies" title="Cuántas unidades de este mismo tipo le pegan al objetivo">
            <button className="ghost" disabled={copies <= 1} onClick={() => setCopies(copies - 1)}>−</button>
            <b>{copies}×</b>
            <button className="ghost" disabled={copies >= 20} onClick={() => setCopies(copies + 1)}>+</button>
          </span>
          {attCard.name}
          {inArmy > 1 && copies !== inArmy && <button className="ghost" onClick={() => setCopies(inArmy)} title="Las que llevas en el ejército">Todas las del ejército ({inArmy})</button>}
          {focus.map((id, i) => {
            const c = cards.find((x) => x.id === id);
            return c ? (
              <span key={i} className="focus-chip">+ {c.name}
                <button className="ghost" title="Quitar" onClick={() => setFocus(focus.filter((_, j) => j !== i))}>×</button>
              </span>
            ) : null;
          })}
          <select value="" onChange={(e) => { if (e.target.value) setFocus([...focus, e.target.value]); }} title="Otra unidad de tu ejército que también le pega al objetivo">
            <option value="">+ otra unidad…</option>
            {cards.filter((c) => c.id !== attacker).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          {focus.length > 0 && <button className="ghost" onClick={() => setFocus([])}>Quitar otras</button>}
          {focus.length + copies > 1 && <span className="muted"> · DPS y tiempo para matar ya son de las {focus.length + copies} unidades juntas (entre paréntesis: una sola {attCard.name})</span>}
        </div>
      )}
      <PickStrip cards={cards} units={units} selected={attacker} onPick={setAttacker} matchups={matchups} best={best} />
      {rest.length > 0 && (
        <div className="dps-tools">
          <button className="ghost small" onClick={() => setShowRest((v) => !v)}>
            {showRest ? '▾' : '▸'} Resto del roster ({rest.length})
          </button>
          {showRest && (
            <span className="small muted">
              Una de cada, en rango 0 y con los bufos de tu ejército · solo para comparar: agrégala en Ejército para elegirla como atacante
            </span>
          )}
        </div>
      )}
      {showRest && rest.length > 0 && <RosterDuelStrip units={rest} matchups={restMatchups} best={restBest} />}
      <div className="dps-tools">
        <span className="small muted">
          Clic en una carta para elegir el atacante · <span className="duel-w">ganados</span>·<span className="duel-e">parejos</span>·<span className="duel-l">perdidos</span> contra los objetivos de la tabla · ★ la que mejor sale
        </span>
        {attCard && (
          <span className="small">
            {attCard.flamingAttacks && <span className="chip fire">Flamígero</span>}
            {attCard.magicalAttacks && <span className="chip magic">Mágico</span>}
            {mode === 'ranged' ? (
              <>
                {(attCard.missile?.bvl ?? 0) > 0 && <span className="chip" title="Bonificación del proyectil contra grandes: se suma al daño de cada proyectil contra caballería, carros y monstruos">🏹 vs grandes +{attCard.missile!.bvl}</span>}
                {(attCard.missile?.bvi ?? 0) > 0 && <span className="chip" title="Bonificación del proyectil contra infantería: se suma al daño de cada proyectil contra objetivos pequeños">🏹 vs infantería +{attCard.missile!.bvi}</span>}
              </>
            ) : (
              <>
                {attCard.stats.bvl.final > 0 && (
                  <span className="chip" title="Bonificación contra grandes: se suma al ataque contra caballería, carros y monstruos">vs grandes +{fmtStat(attCard.stats.bvl.final)}</span>
                )}
                {attCard.stats.bvi.final > 0 && (
                  <span className="chip" title="Bonificación contra infantería: se suma al ataque contra objetivos pequeños">vs infantería +{fmtStat(attCard.stats.bvi.final)}</span>
                )}
              </>
            )}
          </span>
        )}
      </div>
      <div className="dps-tools">
        <label>
          Facción enemiga:{' '}
          <select value={faction} onChange={(e) => { setFaction(e.target.value); setGroupFilter(''); }}>
            <option value={OWN}>{ownName} (mi roster)</option>
            {factions.map((f) => (
              <option key={f.key} value={f.key}>{f.name}</option>
            ))}
          </select>
        </label>
        <label>
          Tipo:{' '}
          <select value={groupFilter} onChange={(e) => setGroupFilter(e.target.value)}>
            <option value="">Todos</option>
            {groups.map((g) => (
              <option key={g} value={g}>{groupInfo(g).icon} {groupInfo(g).es}</option>
            ))}
          </select>
        </label>
        <label>
          Agregar objetivo:{' '}
          <select value="" onChange={(e) => add(e.target.value)}>
            <option value="">— elegir ({options.length}) —</option>
            {options.map((u) => (
              <option key={u.key} value={u.key} disabled={targets.includes(u.key)}>
                {groupInfo(u.group).icon} {u.name}{u.tier ? ` · ${ROMAN[u.tier] ?? u.tier}` : ''}{u.cost ? ` · ${u.cost}` : ''}
              </option>
            ))}
          </select>
        </label>
        <button className="ghost" onClick={addAll} title={withChars ? "Agrega todas las de la lista filtrada, señores y héroes incluidos, hasta 60" : "Agrega todas las unidades (sin señores ni héroes) de la lista filtrada, hasta 60. Con el duelo de personajes o filtrando por Señores/Héroes también los agrega"}>+ Todas las de la lista</button>
        <button className="ghost" onClick={() => setTargets([])}>Limpiar</button>
      </div>
      <div className="dps-tools">
        <span className="seg-label" title="Qué daño se compara: el cuerpo a cuerpo o el de proyectiles (a distancia). Cambia la tabla, los duelos y los enfrentamientos de las cartas.">
          Daño
          <Seg value={mode} onChange={(v) => setView((x) => ({ ...x, mode: v }))} options={[['melee', <><StatImg stat="ma" emoji="⚔️" size={14} /> Cuerpo a cuerpo</>], ['ranged', <><StatImg stat="missileDmg" emoji="🏹" size={14} /> A distancia</>]]} />
        </span>
        <span className="seg-label" title="Desde dónde atacas: por el flanco la defensa del enemigo cuenta ×0.6 y por la espalda ×0.3 (constantes del juego). El duelo al revés siempre es de frente.">
          Atacas
          <Seg value={dir} onChange={setDir} options={[['front', 'De frente'], ['flank', 'Flanco ×0.6'], ['rear', 'Espalda ×0.3']]} />
        </span>
        <label title="Separa la tabla por tipo de unidad (infantería, caballería, monstruos...) o por nivel (tier I a V)">
          Agrupar:{' '}
          <select value={groupBy} onChange={(e) => setView((v) => ({ ...v, groupBy: e.target.value as GroupBy }))}>
            <option value="">Sin agrupar</option>
            <option value="type">Por tipo</option>
            <option value="tier">Por nivel (tier)</option>
          </select>
        </label>
        <label title="Filtra la tabla por el resultado del duelo uno contra uno (columna Resultado)">
          Resultado:{' '}
          <select value={view.verdict ?? ''} onChange={(e) => setView((v) => ({ ...v, verdict: e.target.value as Verdict | '' }))}>
            <option value="">Todos</option>
            <option value="win">✅ Ganas ({count('win')})</option>
            <option value="even">⚖️ Parejo ({count('even')})</option>
            <option value="lose">❌ Pierdes ({count('lose')})</option>
          </select>
        </label>
        <span className="muted">Sin Regimientos de Renombre:</span>
        <label title="Oculta tus Regimientos de Renombre del resto del roster (atacantes)">
          <input type="checkbox" checked={!!view.noRorMine} onChange={(e) => setView((v) => ({ ...v, noRorMine: e.target.checked }))} /> tuyos
        </label>
        <label title="Oculta los Regimientos de Renombre del rival de la tabla y de la lista para agregar objetivos">
          <input type="checkbox" checked={!!view.noRor} onChange={(e) => setView((v) => ({ ...v, noRor: e.target.checked }))} /> del rival
        </label>
        <label title="Oculta los monstruos del Monstrous Arcanum (cacerías de Norsca): recompensas y jefes, tuyos y del rival">
          <input type="checkbox" checked={!!view.noMa} onChange={(e) => setView((v) => ({ ...v, noMa: e.target.checked }))} /> Sin 📖 Monstrous Arcanum
        </label>
        <label title="Unidades de un solo modelo (gigantes, dragones, carros únicos, señores y héroes): el duelo las calcula mal, por eso están ocultas por defecto">
          <input type="checkbox" checked={!!view.single} onChange={(e) => setView((v) => ({ ...v, single: e.target.checked }))} /> Mostrar unidades de un solo modelo{!view.single && !chars && hiddenSingles > 0 ? ` (${hiddenSingles} oculta${hiddenSingles === 1 ? '' : 's'})` : ''}
        </label>
        <label className={chars ? 'chk-on' : ''} title={'Duelo de personajes: cuando un señor, héroe o unidad de un solo modelo pelea contra otro de un solo modelo, el enemigo va armado como en el planner: rango 50, todas sus habilidades de combate y únicas, sus objetos propios y la montura de su carta.\nCada lado regenera (se resta del daño) y las activas del enemigo cuentan según el modo de habilidades con duración (toda la pelea, un uso o relanzar: el promedio de tiempo que las tiene puestas).\nNo cuenta sus hechizos, la carga ni el tope de curación por batalla. Muestra también los objetivos de un solo modelo.'}>
          <input type="checkbox" checked={chars} onChange={(e) => setView((v) => ({ ...v, chars: e.target.checked }))} /> ⚔ Duelo de personajes
        </label>
        <button className="ghost" onClick={() => setOpen(open.size ? new Set() : new Set(shown.map((r) => r.target)))}>
          {open.size ? 'Cerrar fichas' : 'Abrir todas las fichas'}
        </button>
        <span className="small muted">Clic en un encabezado para ordenar · clic en una unidad para ver su ficha y el cálculo</span>
      </div>
      {timedAbilities.length > 0 && (
        <div className="dps-timed">
          <div className="dps-timed-head">
            <b>⏱ Habilidades con duración</b>
            <Seg value={timing} onChange={(v) => setView((x) => ({ ...x, timing: v }))} options={[
              ['always', 'Toda la pelea'], ['once', 'Un uso'], ['relaunch', '⟳ Relanzar al recargar'],
            ]} />
            <button className={'ghost small' + (showRecharge ? ' active' : '')} onClick={() => setView((x) => ({ ...x, recharge: !showRecharge }))} title="Muestra en cada fila cuánto de la pelea cubre cada habilidad y si alcanza a recargarse">
              {showRecharge ? '▾' : '▸'} Ver recargas
            </button>
          </div>
          <div className="dps-timed-list">
            {timedAbilities.map((a, i) => (
              <span key={a.name} className="dps-timed-chip" style={{ ['--lane' as string]: LANE[i % LANE.length] }}>
                <AbilityImg icon={a.icon} title={a.name} size={20} />
                <span><b>{a.name}</b><span className="muted small"> · {a.owner} · dura {a.dur} s · recarga {a.cd} s</span></span>
              </span>
            ))}
          </div>
          <p className="small muted">
            {timing === 'always' ? 'Como si las habilidades duraran toda la pelea (máximo teórico).'
              : timing === 'once' ? 'Cada habilidad se lanza una vez al empezar; al acabarse, la pelea sigue sin ella.'
              : 'Cada habilidad se lanza al empezar y otra vez en cuanto se recarga (la recarga empieza al terminar el efecto).'}
            {' '}El tiempo para matar y el duelo se calculan por tramos: con la habilidad mientras dura y sin ella el resto.
          </p>
        </div>
      )}
      {!factions.length && (
        <p className="small warn">Para enemigos de otras facciones corre <code>npm run extraer</code> con la carpeta data del juego.</p>
      )}
      {err && <div className="warn">{err}</div>}
      {!!rows.length && !shown.length && <p className="small muted">Ningún objetivo con ese filtro.</p>}
      <div className="dps-scroll">
      <table className={'dps-table' + (recalculating ? ' recalc' : '')}>
        <thead>
          <tr>
            <th className="sortable" onClick={() => sortBy('name', 1)} title="Unidad enemiga. Clic para ordenar por nombre">
              Objetivo{arrow('name')}
              <span className="th-sub" onClick={(e) => { e.stopPropagation(); sortBy('group', 1); }} title="Ordenar por tipo de unidad">tipo{arrow('group')}</span>
              <span className="th-sub" onClick={(e) => { e.stopPropagation(); sortBy('tier', -1); }} title="Ordenar por nivel (tier) del objetivo">nivel{arrow('tier')}</span>
              <span className="th-sub" onClick={(e) => { e.stopPropagation(); sortBy('cost', -1); }} title="Ordenar por coste del objetivo">coste{arrow('cost')}</span>
            </th>
            {COLS.map((c) => (
              <th key={c.key} className="sortable" title={c.tip + '\n\nClic para ordenar.'} onClick={() => sortBy(c.key, c.firstDir)}>
                {COL_ICON[c.key] && <StatImg stat={COL_ICON[c.key]![0]} emoji={COL_ICON[c.key]![1]} size={13} />} {SHORT[c.key] ? <><span className="lbl-long">{c.label}</span><span className="lbl-short">{SHORT[c.key]}</span></> : c.label}{arrow(c.key)}
              </th>
            ))}
            <th />
          </tr>
        </thead>
        <tbody>
          {sections.map((sec) => (
            <Fragment key={sec.group || 'all'}>
              {groupBy && (
                <tr className="dps-group">
                  <td colSpan={10}>
                    {sectionTitle(sec.group)}
                    <span className="muted small">
                      {' '}· {sec.rows.length} unidad{sec.rows.length === 1 ? '' : 'es'}
                      {(() => {
                        const w = sec.rows.filter((r) => r.duel?.verdict === 'win').length;
                        const l = sec.rows.filter((r) => r.duel?.verdict === 'lose').length;
                        return ` · ✅ ${w} · ⚖️ ${sec.rows.length - w - l} · ❌ ${l}`;
                      })()}
                      {(() => {
                        const t = sec.rows.filter((r) => Number.isFinite(r.timeToKill)).map((r) => r.timeToKill);
                        return t.length > 1 ? ` · de ${Math.min(...t)} s a ${Math.max(...t)} s` : '';
                      })()}
                    </span>
                  </td>
                </tr>
              )}
              {sec.rows.map((r) => {
                const gi = groupInfo(r.info?.group);
                const isOpen = open.has(r.target);
                const ttkCls = r.timeToKill === fastest ? 'best' : r.timeToKill === slowest ? 'worst' : '';
                return (
                  <Fragment key={r.target}>
                    <tr className={'dps-row' + (isOpen ? ' open' : '')}>
                      <td className="dps-name" onClick={() => toggleOpen(r.target)} title={r.info?.desc ?? 'Clic para ver la ficha'}>
                        <span className="caret">{isOpen ? '▾' : '▸'}</span>
                        {r.info?.art ? <img className="dps-art" src={`/units/${r.info.art}.png`} alt="" loading="lazy" /> : <span className="dps-art" />}
                        <span className="dps-who">
                          <span>
                            <span className="grp-icon" title={gi.es}>{r.info?.icon || r.info?.catIcon ? <UnitIcon kind={r.info.icon} cat={r.info.catIcon} size={15} /> : <GroupIcon g={r.info?.group} size={15} />}</span>
                            {' '}{r.targetName}
                          </span>
                          <span className="small muted"><Tier t={r.info?.tier} /> {r.info?.caste ?? gi.es}</span>
                        </span>
                        {r.char && <span className="tag tag-char" title={`Armado con su árbol: rango 50, ${r.char.points} puntos de combate y únicas${r.char.items.length ? `\nObjetos: ${r.char.items.join(', ')}` : ''}${r.char.mount ? `\nMontura: ${r.char.mount}` : ''}${r.regen ? `\nRegenera: tú ${r.regen.mine}/s · él ${r.regen.theirs}/s` : ''}`}>⚔ R50</span>}
                        {!r.char && r.regen && r.regen.mine > 0 && <span className="tag tag-char" title={`Tu regeneración (${r.regen.mine} de vida por segundo) ya está restada de su daño`}>♥ regen</span>}
                        {r.info?.large && <span className="tag" title="Unidad grande: le afecta la bonificación contra grandes">Grande</span>}
                        {r.info?.bullets.slice(0, 4).map((b) => (
                          <span key={b.name} className={'bp-dot ' + (b.good ? 'good' : 'bad')} title={`${b.name}${b.tip ? `\n${b.tip}` : ''}`}>
                            {b.good ? '+' : '−'}
                          </span>
                        ))}
                        {r.info?.cost ? <span className="muted small"> · {r.info.cost}</span> : null}
                        {/* En el celular las columnas no caben: resumen en la misma celda */}
                        <span className="dps-msum small">
                          <b>{r.dps}</b> DPS · matas en <b className={ttkCls}>{fmtT(r.timeToKill)}</b> · te matan en <b>{r.duel ? fmtT(r.duel.enemy.timeToKill) : '—'}</b>
                          {r.duel && <> · <DuelBadge r={r} /></>}
                          {rechargeCol && r.timing ? <RechargeBar r={r} timing={timing} /> : null}
                        </span>
                        {r.contact?.onThem.length ? <span className="tag contact-on" title={`Afectada por: ${r.contact.onThem.join(', ')} (efecto de contacto al golpearla)`}>🧪 {r.contact.onThem.join(', ')}</span> : null}
                        {r.contact?.immune ? <span className="tag contact-imm" title="Inmune a los efectos de contacto: tu veneno y efectos al golpear no le afectan">🛡 Inmune a contacto</span> : null}
                      </td>
                      <td className="num">{r.hitChance}%</td>
                      <td className="num">{r.dmgPerHit}</td>
                      <td className={'num ' + (r.resistanceUsed < 0 ? 'up' : r.resistanceUsed > 0 ? 'down' : '')}>{r.resistanceUsed}%</td>
                      <td className="num dps-cell">
                        <b>{r.dps}</b>
                        <span className="dps-bar"><span style={{ width: `${(r.dps / maxDps) * 100}%` }} /></span>
                      </td>
                      <td className={'num ttk ' + ttkCls} title={r.timing ? timingTip(r) : undefined}>{Number.isFinite(r.timeToKill) ? `${r.timeToKill} s` : '—'}{r.focus ? <span className="ttk-alt" title="Solo la unidad elegida, sin el fuego concentrado">({fmtT(r.focus.soloTtk)})</span> : null}{r.timing && timing !== 'always' && r.timing.all.always.mine !== r.timeToKill ? <span className="ttk-alt" title="Si las habilidades duraran toda la pelea">{fmtT(r.timing.all.always.mine)}</span> : null}{rechargeCol && r.timing ? <RechargeBar r={r} timing={timing} /> : null}</td>
                      <td className="num">{r.duel ? (Number.isFinite(r.duel.enemy.timeToKill) ? `${r.duel.enemy.timeToKill} s` : '—') : ''}</td>
                      <td className="num"><DuelBadge r={r} /></td>
                      <td className="num">{r.efficiency ?? '—'}</td>
                      <td><button className="ghost" title="Quitar" onClick={() => setTargets(targets.filter((t) => t !== r.target))}>×</button></td>
                    </tr>
                    {isOpen && (
                      <tr className="dps-detail">
                        <td colSpan={10}>
                          <TargetSheet r={r} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </Fragment>
          ))}
        </tbody>
      </table>
      </div>
      {info?.debuffs.length ? <p className="small">Debufos activos sobre el enemigo: {info.debuffs.join(', ')}</p> : null}
      <p className="small muted dps-legend">
        {GROUP_ORDER.map((g) => (
          <span key={g}><GroupIcon g={g} size={14} /> {groupInfo(g).es}</span>
        ))}
        <span><span className="bp-dot good">+</span> punto fuerte</span>
        <span><span className="bp-dot bad">−</span> punto débil</span>
        <span><span className="ttk best">verde</span> / <span className="ttk worst">rojo</span> = más rápido / más lento de matar</span>
      </p>
      <p className="small muted">{info?.disclaimer}</p>
      <p className="small muted">Los objetivos van sin bufos (stats base del juego), solo con tus debufos activos. El resultado es un duelo uno contra uno sostenido: no cuenta la carga, el liderazgo ni la huida (una unidad puede "ganar" en daño y aun así huir), ni que al perder modelos se pega menos.</p>
    </div>
  );
}

const VERDICT = {
  win: { icon: '✅', text: 'Ganas', cls: 'win' },
  even: { icon: '⚖️', text: 'Parejo', cls: 'even' },
  lose: { icon: '❌', text: 'Pierdes', cls: 'lose' },
} as const;

function DuelBadge({ r }: { r: DpsRow }) {
  if (!r.duel) return null;
  const v = VERDICT[r.duel.verdict];
  const tt = (t: number) => (Number.isFinite(t) ? `${t} s` : 'nunca');
  const tip = `Tú los matas en ${tt(r.timeToKill)} · ellos te matan en ${tt(r.duel.enemy.timeToKill)}\n` +
    (r.duel.ratio >= 1 ? `Les ganas por ×${r.duel.ratio}` : `Te ganan por ×${Math.round((1 / Math.max(r.duel.ratio, 0.01)) * 100) / 100}`);
  const m = r.duel.models;
  const crowd = r.duel.crowd && m
    ? (r.duel.crowd === 'enemy'
      ? `Ellos tienen ${m.theirs} modelos contra tus ${m.mine}: el cálculo los hace pelear a todos a la vez, así que su daño sale sobreestimado y tu resultado es peor que en la batalla.`
      : `Tienes ${m.mine} modelos contra sus ${m.theirs}: el cálculo los hace pelear a todos a la vez, así que tu daño sale sobreestimado y tu resultado es mejor que en la batalla.`)
    : '';
  return (
    <span className={'duel ' + v.cls} title={tip + (crowd ? `\n\n⚠ ${crowd}` : '')}>
      {v.icon} {v.text}{crowd ? <span className="duel-crowd"> ⚠</span> : null}
    </span>
  );
}

/** Ficha del objetivo: descripción del juego, puntos fuertes/débiles, stats defensivos y el cálculo paso a paso */
function TargetSheet({ r }: { r: DpsRow }) {
  const i = r.info;
  const d = r.detail;
  const res = i ? RES_ES.filter(([k]) => i.res[k] !== 0) : [];
  return (
    <div className="target-sheet">
      {i?.desc && <p className="trait-desc">{i.desc}</p>}
      {i && (
        <div className="ts-stats">
          <span><GroupIcon g={i.group} size={14} /> {i.caste}</span>
          <span title="Modelos × vida por modelo"><StatImg stat="hp" emoji="❤️" /> {i.models} × {i.hpPerModel} = <b>{i.models * i.hpPerModel}</b> vida</span>
          <span title="Defensa cuerpo a cuerpo"><StatImg stat="md" emoji="🛡️" /> Def. melee <b>{i.md}</b></span>
          <span title="Armadura: reduce el daño base entre la mitad y el total de su valor (tope 100%); por encima de 100 sigue sirviendo hasta 200"><StatImg stat="armour" emoji="⛓️" /> Armadura <b>{i.armour}</b></span>
          <span title="Liderazgo"><StatImg stat="ld" emoji="🚩" /> Liderazgo <b>{i.ld}</b></span>
          <span title="Velocidad"><StatImg stat="speed" emoji="👟" /> Velocidad <b>{i.speed}</b></span>
          {res.map(([k, n]) => (
            <span key={k} className={i.res[k] < 0 ? 'down' : 'up'} title={i.res[k] < 0 ? 'Debilidad: recibe más daño' : 'Resistencia'}>
              <StatImg stat={RES_ICON[k]} emoji="✨" /> {n} {i.res[k] > 0 ? '+' : ''}{i.res[k]}%
            </span>
          ))}
        </div>
      )}
      {i && (i.bullets.length > 0 || i.attrs.length > 0) && (
        <div className="ts-bullets">
          {i.bullets.map((b) => (
            <span key={b.name} className={'chip ' + (b.good ? 'bp-good' : 'bp-bad')} title={b.tip}>{b.good ? '▲' : '▼'} {b.name}</span>
          ))}
          {i.attrs.map((a) => (
            <span key={a} className="chip" title="Atributo de la unidad">{a}</span>
          ))}
        </div>
      )}
      {r.contact && (r.contact.onThem.length > 0 || r.contact.immune || r.contact.theirs) && (
        <p className="small">
          {r.contact.onThem.length > 0 && <>🧪 Está afectada por <b>{r.contact.onThem.join(', ')}</b> (efecto de contacto al golpearla: ya contado en su defensa, armadura y daño). </>}
          {r.contact.immune && <>🛡 Es <b>inmune a los efectos de contacto</b>: no le afecta {r.contact.mine ?? 'tu efecto al golpear'}. </>}
          {r.contact.theirs && (r.contact.meImmune ? <>Sus ataques aplican {r.contact.theirs}, pero tu unidad es inmune. </> : <>Sus ataques te aplican <b>{r.contact.theirs}</b>: en el duelo baja tu daño. </>)}
        </p>
      )}
      {r.char && <CharDuelInfo r={r} />}
      {d && <CalcLines d={d} hit={r.hitChance} perHit={r.dmgPerHit} res={r.resistanceUsed} dps={r.dps} ttk={r.timeToKill} large={!!i?.large} hpPerModel={i?.hpPerModel} you={false} />}
      {r.duel?.enemy.detail && (
        <>
          <div className="ts-sub">Al revés: ellos contra tu unidad (de frente) <DuelBadge r={r} /></div>
          <CalcLines d={r.duel.enemy.detail} hit={r.duel.enemy.hitChance} perHit={r.duel.enemy.dmgPerHit} res={r.duel.enemy.resistanceUsed}
            dps={r.duel.enemy.dps} ttk={r.duel.enemy.timeToKill} large={false} you />
        </>
      )}
    </div>
  );
}

/** El enemigo armado con su árbol y lo que cambia en el duelo */
function CharDuelInfo({ r }: { r: DpsRow }) {
  const c = r.char!;
  const g = r.regen ?? { mine: 0, theirs: 0 };
  return (
    <div className="char-duel">
      <div className="ts-sub">⚔ Duelo de personajes: {c.name}{c.mount ? ` (${c.mount})` : ''} con su árbol</div>
      <p className="small">
        Rango 50 con {c.points} puntos en combate y únicas{c.items.length ? <> · objetos: <b>{c.items.join(', ')}</b></> : null}.
        {' '}Con ellos: ❤️ {c.stats.hp} · 🛡️ Def. {c.stats.md} · ⛓️ {c.stats.armour} de armadura
        {c.stats.ward ? <> · salvación {c.stats.ward}%</> : null}{c.stats.physical ? <> · res. física {c.stats.physical}%</> : null}.
      </p>
      <p className="small">
        Tu daño: <b>{c.dps.passive}</b>/s contra él sin sus activas, <b>{c.dps.active}</b>/s con ellas · el suyo: <b>{c.dps.theirPassive}</b>/s → <b>{c.dps.theirActive}</b>/s.
        {' '}{c.actives.length
          ? <>Sus activas ({c.actives.map((a) => `${a.name} ${a.dur} s / ${a.cd} s`).join(', ')}) cuentan el <b>{c.uptime}%</b> del tiempo.</>
          : <>No tiene activas de combate.</>}
      </p>
      <p className="small">
        ♥ Regeneración: tú <b>{g.mine}</b> de vida por segundo, él <b>{g.theirs}</b>/s{c.regenPct ? ` (${c.regenPct}% de su vida)` : ''}. Ya está restada: el tiempo para matar usa el daño neto.
        {' '}El cálculo de abajo es sin sus activas ni regeneración.
      </p>
    </div>
  );
}

const DIR_ES = { front: 'de frente', flank: 'por el flanco (defensa ×0.6)', rear: 'por la espalda (defensa ×0.3)' } as const;
const fmt1 = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1));

/** Cálculo paso a paso (tuyo contra ellos, o de ellos contra ti) */
function CalcLines({ d, hit, perHit, res, dps, ttk, large, hpPerModel, you }: {
  d: NonNullable<DpsRow['detail']>; hit: number; perHit: number; res: number; dps: number; ttk: number; large: boolean; hpPerModel?: number; you: boolean;
}) {
  const raw = Math.round((35 + d.ma + d.bonus - d.md) * 10) / 10;
  const def = you ? 'tu defensa' : 'defensa';
  const base = d.dmg + d.bonusBase, ap = d.ap + d.bonusAp;
  // Como el juego: base y perforante se redondean a entero al aplicar el golpe
  const uncapped = Math.round(base * (1 - d.armourRed / 100) * (1 - res / 100)) + Math.round(ap * (1 - res / 100));
  const resParts = [
    d.res.ward ? `salvación ${d.res.ward}%` : '',
    d.res.physical && !d.res.magicalIgnoresPhysical ? `física ${d.res.physical}%` : '',
    d.res.flame ? `fuego ${d.res.flame}%` : '',
  ].filter(Boolean);
  const rg = d.ranged;
  if (rg) {
    const parts = [...resParts, rg.missileRes ? `proyectiles ${rg.missileRes}%` : ''].filter(Boolean);
    return (
      <ul className="ts-calc">
        {d.bonus > 0 && (
          <li>
            <b>Bonus del proyectil</b> contra {large ? 'grandes' : 'infantería'}: +{fmt1(d.bonus)} (+{d.bonusBase} base y +{d.bonusAp} perforante)
          </li>
        )}
        <li>
          <b>Armadura</b> {d.armour}: quita en promedio el <b>{d.armourRed}%</b> del daño base
        </li>
        <li>
          <b>Daño por proyectil</b>: {fmt1(base)} base × (1 − {d.armourRed}%) + {fmt1(ap)} perforante
          {res ? `, ${res > 0 ? '−' : '+'}${Math.abs(res)}% (${parts.join(' + ')}${res >= 90 ? ', tope 90%' : ''})` : ''} = <b>{perHit}</b> <span className="muted">(cada parte redondeada a entero)</span>
          {hpPerModel && uncapped > perHit ? ` (tope: vida de un modelo, ${hpPerModel})` : ''}
          {d.res.magicalIgnoresPhysical ? ' · tus ataques mágicos ignoran su resistencia física' : ''}
        </li>
        {rg.shield > 0 && (
          <li>
            <b>Escudo</b>: de frente bloquea el {rg.shield}% de los proyectiles
          </li>
        )}
        <li>
          <b>DPS</b>: {d.models} modelos × {rg.shots} proyectil{rg.shots === 1 ? '' : 'es'}{rg.shield ? ` × ${100 - rg.shield}%` : ''} × {perHit} ÷ {rg.reload} s de recarga = <b>{dps}</b>
          {' '}(suponiendo que aciertan todos)
        </li>
        <li>
          <b>Munición</b> {rg.ammo} disparos: alcanza para quitar el <b>{rg.ammoPct}%</b> de su vida{rg.ammoPct < 100 ? ' — se acaba antes de matarlos' : ''}
        </li>
        <li>
          <b>{you ? 'Te matan en' : 'Tiempo para matar'}</b>: {d.hpTotal} vida ÷ {dps} = <b>{Number.isFinite(ttk) ? `${ttk} s` : '—'}</b>
        </li>
      </ul>
    );
  }
  return (
    <ul className="ts-calc">
      <li>
        <b>Acierto</b>: 35 + {fmt1(d.ma)} ataque{d.bonus ? ` + ${fmt1(d.bonus)} bonus contra ${large ? 'grandes' : 'infantería'}` : ''} − {fmt1(d.md)} {def}
        {d.dir && d.dir !== 'front' ? ` (${d.mdBase} ${DIR_ES[d.dir]})` : ''} = {raw}%{raw !== hit ? ` → ${hit}% (límite 8–90%)` : ''}
      </li>
      {d.bonus > 0 && (
        <li>
          <b>Bonus al daño</b>: los {fmt1(d.bonus)} se reparten como el arma: +{d.bonusBase} base y +{d.bonusAp} perforante
        </li>
      )}
      <li>
        <b>Armadura</b> {d.armour}: quita en promedio el <b>{d.armourRed}%</b> del daño base{d.armour > 100 ? ' (pasa de 100: la tirada a veces lo bloquea todo)' : ''}
      </li>
      <li>
        <b>Daño por golpe</b>: {fmt1(base)} base × (1 − {d.armourRed}%) + {fmt1(ap)} perforante
        {res ? `, ${res > 0 ? '−' : '+'}${Math.abs(res)}% (${resParts.join(' + ')}${res >= 90 ? ', tope 90%' : ''})` : ''} = <b>{perHit}</b> <span className="muted">(cada parte redondeada a entero)</span>
        {hpPerModel && uncapped > perHit
          ? (d.splash && d.splash.n > 1 ? ` (tope: ${d.splash.n} modelos × ${hpPerModel} de vida)` : ` (tope: vida de un modelo, ${hpPerModel})`)
          : ''}
        {d.splash && d.splash.n > 1 ? ` · daño en área: cada golpe se reparte hasta entre ${d.splash.n} modelos` : ''}
        {d.splash && d.splash.n <= 1 && d.splash.max > 1 && d.splash.why ? ` · sin daño en área (${d.splash.why})` : ''}
        {d.res.magicalIgnoresPhysical ? ' · tus ataques mágicos ignoran su resistencia física' : ''}
      </li>
      <li>
        <b>DPS</b>: {d.models} modelos × {hit}% × {perHit} ÷ {d.interval} s = <b>{dps}</b>
      </li>
      <li>
        <b>{you ? 'Te matan en' : 'Tiempo para matar'}</b>: {d.hpTotal} vida ÷ {dps} = <b>{Number.isFinite(ttk) ? `${ttk} s` : '—'}</b>
      </li>
    </ul>
  );
}

const LANE = ['#e0b84a', '#6fa3d9', '#a77be0', '#6fbf73', '#e07a2e'];
const fmtT = (v: number) => (Number.isFinite(v) ? `${v} s` : '—');
function timingTip(r: DpsRow) {
  const a = r.timing!.all;
  return `Tú los matas · ellos te matan\nToda la pelea: ${fmtT(a.always.mine)} · ${fmtT(a.always.theirs)}\nUn uso: ${fmtT(a.once.mine)} · ${fmtT(a.once.theirs)}\nRelanzar al recargar: ${fmtT(a.relaunch.mine)} · ${fmtT(a.relaunch.theirs)}`;
}

/** Control de botones (una opción activa) */
function Seg<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: [T, React.ReactNode][] }) {
  return (
    <span className="seg">
      {options.map(([k, label]) => (
        <button key={k} type="button" className={k === value ? 'on' : ''} onClick={() => onChange(k)}>{label}</button>
      ))}
    </span>
  );
}

/** Línea de la pelea: cuándo está puesta cada habilidad hasta que cae uno de los dos, y si se recarga a tiempo */
function RechargeBar({ r, timing }: { r: DpsRow; timing: AbilityTiming }) {
  const t = r.timing!;
  const len = t.fight ?? Math.max(...t.abilities.map((a) => a.dur + a.cd), 1);
  return (
    <div className="rbar" title={t.abilities.map((a) => `${a.name}: puesta ${a.on} s de ${t.fight ?? '∞'} s · ${a.casts} uso${a.casts === 1 ? '' : 's'}${a.recharges ? ' · se recarga a tiempo' : ' · no alcanza a recargarse'}`).join('\n')}>
      {t.abilities.map((a, i) => {
        const segs: [number, number][] = [];
        if (timing === 'always') segs.push([0, len]);
        else if (timing === 'once') segs.push([0, Math.min(a.dur, len)]);
        else for (let s = 0; s < len; s += Math.max(a.dur + a.cd, 0.1)) segs.push([s, Math.min(s + a.dur, len)]);
        return (
          <div key={a.name} className="rbar-lane">
            {segs.map(([s0, s1], j) => (
              <span key={j} style={{ left: `${(s0 / len) * 100}%`, width: `${((s1 - s0) / len) * 100}%`, background: LANE[i % LANE.length] }} />
            ))}
          </div>
        );
      })}
      <div className="rbar-txt small">
        {t.abilities.some((a) => a.recharges && timing === 'relaunch')
          ? <span className="ok">⟳ ×{Math.max(...t.abilities.map((a) => a.casts))}</span>
          : t.abilities.every((a) => a.on >= (t.fight ?? Infinity) - 0.1) ? <span className="ok">cubre todo</span>
          : <span className="warn">sin recarga</span>}
      </div>
    </div>
  );
}
