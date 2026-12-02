import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from './api';
import { CharacterPicker } from './components/CharacterPicker';
import { SkillTree } from './components/SkillTree';
import { ArmySetup } from './components/ArmySetup';
import { ArmoryPanel } from './components/ArmoryPanel';
import { SpellSlotsPanel } from './components/SpellSlotsPanel';
import { InitiativesPanel } from './components/InitiativesPanel';
import { ForgeCatalog } from './components/ForgeCatalog';
import { Flag, GameIcon, setGroupIcons } from './gameIcons';
import { AbilitiesPanel } from './components/AbilitiesPanel';
import { ActiveAbilities } from './components/ActiveAbilities';
import { ArmyMagic } from './components/ArmyMagic';
import { ArmiesPanel } from './components/ArmiesPanel';
import { LordLink } from './components/LordLink';
import { UnitCard } from './components/UnitCard';
import { DpsPanel } from './components/DpsPanel';
import { ArmyDescription } from './components/ArmyDescription';
import { BuildSummary } from './components/BuildSummary';
import { TechTree } from './components/TechTree';
import { PyramidGraph } from './components/PyramidGraph';
import { TechSummary } from './components/TechSummary';
import { UnitBuffSummary } from './components/UnitBuffSummary';
import { armyLink, clearArmyLink, readArmyLink } from './share';
import type { SharedList } from './share';
import { SpellViewer } from './components/SpellViewer';
import { UnitCompare } from './components/UnitCompare';
import { ErrorBoundary } from './components/ErrorBoundary';
import { isRoR } from './unitGroups';
import { emptyBuild } from './treeLogic';
import { campaignForLord, campaignUnits } from './campaign';
import { CampaignStart } from './components/CampaignStart';
import { CharInfo } from './components/CharInfo';
import { CharUnits } from './components/CharUnits';
import type { AbilityState, ArmyState, BuildSelection, CampaignFaction, CharacterSummary, CharacterTree, ComputedCard, ComputeResult, Meta, SavedBuild, UnitData } from './types';

const STORAGE_KEY = 'wh3-planner:army';
const FACTION_KEY = 'wh3-planner:faction';
const DEFAULT_FACTION = 'wh_main_sc_chs_chaos';
const EMPTY: ArmyState = { lord: null, heroes: [], units: [], activeAbilities: [], inAura: true };

/** Por unidad: bufos que recibe con rango 0 y los que gana al subir de rango.
 *  Una línea por habilidad: "Habilidad (Quién): efecto a stats; otro efecto…" */
export type RosterBuffs = Record<string, { now: string[]; r7: string[] }>;

const PCT_STATS = new Set(['resPhysical', 'resMissile', 'resMagic', 'resFlame', 'resWard', 'shield']);

function buffSources(now: ComputeResult, r7: ComputeResult, labels: Record<string, string>): RosterBuffs {
  // habilidad → efecto ("+5%", "+3%/rango"…) → stats que toca
  const effects = (c: ComputeResult['cards'][number]) => {
    const m = new Map<string, Map<string, Set<string>>>();
    const put = (skill: string, eff: string, stat: string) => {
      const e = m.get(skill) ?? new Map<string, Set<string>>();
      m.set(skill, e);
      e.set(eff, (e.get(eff) ?? new Set()).add(stat));
    };
    for (const [stat, line] of Object.entries(c.stats))
      for (const x of line.contributions) {
        const perRank = x.conditional ? /^(-?[\d.]+)(%?) × rango/.exec(x.conditional) : null;
        const eff = perRank
          ? `${Number(perRank[1]) > 0 ? '+' : ''}${perRank[1]}${perRank[2]} por rango`
          : x.how === 'mult'
            ? `×${x.value}`
            : `${x.value > 0 ? '+' : ''}${x.value}${x.how === 'pct' || PCT_STATS.has(stat) ? '%' : ''}`;
        put(`${x.source} (${x.from})`, eff, labels[stat] ?? stat);
      }
    for (const a of c.attributes) if (a.from) put(a.from, 'atributo', a.name);
    return m;
  };
  const text = (eff: string, stats: Set<string>) => (eff === 'atributo' ? [...stats].join(', ') : `${eff} ${[...stats].join(', ')}`);
  const out: RosterBuffs = {};
  const nowMap = new Map(now.cards.filter((c) => c.kind === 'unit').map((c) => [c.id, effects(c)]));
  for (const c of r7.cards) {
    if (c.kind !== 'unit') continue;
    const n = nowMap.get(c.id) ?? new Map();
    const nowLines = [...n].map(([skill, e]) => `${skill}: ${[...e].map(([eff, s]) => text(eff, s)).join('; ')}`);
    // Lo que solo aparece al subir de rango (efectos nuevos de una habilidad, o habilidades nuevas)
    const extra: string[] = [];
    for (const [skill, e] of effects(c)) {
      const before = n.get(skill);
      const fresh = [...e].filter(([eff]) => !before?.has(eff));
      if (fresh.length) extra.push(`${skill}: ${fresh.map(([eff, s]) => text(eff, s)).join('; ')}`);
    }
    if (nowLines.length || extra.length) out[c.id] = { now: nowLines, r7: extra };
  }
  return out;
}

// Un ejército guardado en el navegador por facción
const armyKey = (f: string) => (f === DEFAULT_FACTION ? STORAGE_KEY : `${STORAGE_KEY}:${f}`);

/** Ejércitos guardados con huecos (héroes null por un JSON con arreglo disperso) rompían la página */
function cleanArmy(a: ArmyState): ArmyState {
  return {
    ...a,
    lord: a.lord && a.lord.character ? a.lord : null,
    heroes: (a.heroes ?? []).filter((h): h is NonNullable<typeof h> => !!h && !!h.character),
    units: (a.units ?? []).filter((u) => !!u && !!u.card),
    activeAbilities: a.activeAbilities ?? [],
  };
}

function loadLocal(faction: string): ArmyState {
  try {
    const raw = localStorage.getItem(armyKey(faction));
    return cleanArmy(raw ? { ...EMPTY, ...JSON.parse(raw), faction } : { ...EMPTY, faction });
  } catch {
    return { ...EMPTY, faction };
  }
}

function loadFaction(): string {
  try {
    return localStorage.getItem(FACTION_KEY) ?? DEFAULT_FACTION;
  } catch {
    return DEFAULT_FACTION;
  }
}

type Tab = 'lord' | 'techs' | number; // número = índice de héroe

const PAGE_KEY = 'wh3-planner:page';
type Page = 'chars' | 'techs' | 'mechs' | 'army' | 'dps' | 'compare' | 'spells';
const PAGES: Page[] = ['chars', 'techs', 'mechs', 'army', 'dps', 'compare', 'spells'];

export default function App() {
  const [meta, setMeta] = useState<Meta | null>(null);
  const [characters, setCharacters] = useState<CharacterSummary[]>([]);
  const [units, setUnits] = useState<UnitData[]>([]);
  const [trees, setTrees] = useState<Record<string, CharacterTree>>({});
  const [faction, setFaction] = useState<string>(loadFaction);
  const [campaigns, setCampaigns] = useState<CampaignFaction[]>([]);
  const [picking, setPicking] = useState(false);
  const [factions, setFactions] = useState<{ key: string; name: string; flag?: string }[]>([]);
  const [army, setArmy] = useState<ArmyState>(() => loadLocal(loadFaction()));
  const [result, setResult] = useState<ComputeResult | null>(null);
  const [tab, setTab] = useState<Tab>('lord');
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<SavedBuild[]>([]);
  const [currentId, setCurrentId] = useState<string | undefined>();
  const [buildName, setBuildName] = useState('');
  const [view, setView] = useState<'cards' | 'campaign'>('cards');
  // Página: personajes y tecnologías, ejército, o DPS (se recuerda)
  const [page, setPageState] = useState<Page>(() => {
    try {
      const p = localStorage.getItem(PAGE_KEY);
      return PAGES.includes(p as Page) ? (p as Page) : 'chars';
    } catch {
      return 'chars';
    }
  });
  const setPage = (p: Page) => {
    setPageState(p);
    try {
      localStorage.setItem(PAGE_KEY, p);
    } catch {
      /* sin almacenamiento */
    }
    window.scrollTo({ top: 0 });
  };
  const [leftView, setLeftView] = useState<'tree' | 'summary' | 'gifts' | 'spells' | 'initiatives'>('tree');
  // Tarjeta elegida abajo para ver sus bufos acumulados ("kind:id")
  const [picked, setPicked] = useState<string | null>(null);
  const summaryRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (picked) summaryRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [picked]);

  // Carga inicial
  useEffect(() => {
    Promise.all([api.meta(), api.characterFactions(), api.builds()])
      .then(([m, f, b]) => {
        setGroupIcons(m.groupIcons);
        setMeta(m);
        setFactions(f.factions);
        setSaved(b);
        // Si la facción guardada no existe en estos datos, volver a la de por defecto
        if (!f.factions.some((x) => x.key === faction)) changeFaction(f.default);
      })
      .catch((e) => setError(`No se pudo conectar con el backend (${e.message}). ¿Está corriendo en el puerto 3001?`));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Personajes y roster de la facción elegida
  useEffect(() => {
    try {
      localStorage.setItem(FACTION_KEY, faction);
    } catch {
      /* sin almacenamiento */
    }
    Promise.all([api.characters(faction), api.units(faction), api.campaign(faction).catch(() => [] as CampaignFaction[])])
      .then(([c, u, camp]) => {
        setCharacters(c);
        setUnits(u);
        setCampaigns(camp);
        // Ejércitos guardados con las cartas viejas (twwstats): se cambian por la clave de la unidad del juego
        const ids = new Set(u.map((x) => x.card));
        const byArt = new Map(u.filter((x) => x.cardArt).map((x) => [x.cardArt!, x.card]));
        // Exaltados agregados a mano antes de usar los datos del juego (id con "_exalted")
        for (const x of u) if (/_1$/.test(x.card)) byArt.set(`${x.card}_exalted`, x.card);
        setArmy((a) =>
          a.units.some((x) => !ids.has(x.card) && byArt.has(x.card))
            ? { ...a, units: a.units.map((x) => (!ids.has(x.card) && byArt.has(x.card) ? { ...x, card: byArt.get(x.card)! } : x)) }
            : a,
        );
      })
      .catch((e) => setError(e.message));
  }, [faction]);

  // Compartir por enlace: copia la URL con el ejército; al abrir un enlace así, se carga ese ejército
  const [shareMsg, setShareMsg] = useState('');
  const flash = (m: string) => { setShareMsg(m); setTimeout(() => setShareMsg(''), 2500); };
  async function shareArmy() {
    try {
      const url = await armyLink({ faction, name: buildName.trim(), army });
      if (navigator.share && /Android|iPhone|iPad/i.test(navigator.userAgent)) {
        await navigator.share({ title: buildName.trim() || 'Ejército', url }).catch(() => undefined);
        return;
      }
      await navigator.clipboard.writeText(url);
      flash('✓ Enlace copiado');
    } catch {
      flash('No se pudo copiar');
    }
  }
  useEffect(() => {
    const onHash = () => readArmyLink().then((s) => {
      if (!s) return;
      clearArmyLink();
      if ('list' in s) { importArmies(s); return; }
      changeFaction(s.faction, cleanArmy({ ...EMPTY, ...s.army, faction: s.faction }));
      setCurrentId(undefined);
      setBuildName(s.name ?? '');
      setPage('army');
    }).catch(() => { clearArmyLink(); setError('El enlace del ejército está dañado o incompleto.'); });
    onHash();
    // Si se pega un enlace en la misma pestaña solo cambia el #, sin recargar la página
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Varios ejércitos por enlace: se agregan a «Mis ejércitos» de esa facción (sin repetir los que ya están)
  const [armiesStamp, setArmiesStamp] = useState(0);
  function importArmies(s: SharedList) {
    const k = `wh3-planner:armies:${s.faction}`;
    let cur: { id: string; name: string; army: unknown }[] = [];
    try { const v = JSON.parse(localStorage.getItem(k) ?? '[]'); if (Array.isArray(v)) cur = v; } catch { /* vacío */ }
    const seen = new Set(cur.map((x) => JSON.stringify(x.army)));
    const add = s.list.filter((x) => !seen.has(JSON.stringify(x.army))).map((x, i) => ({ id: `link:${Date.now()}:${i}`, name: x.name, army: x.army }));
    try { localStorage.setItem(k, JSON.stringify([...cur, ...add])); } catch { /* sin almacenamiento */ }
    if (s.faction !== faction) changeFaction(s.faction);
    setArmiesStamp((n) => n + 1);
    setPage('army');
    flash(add.length ? `✓ ${add.length} ejércitos agregados` : 'Ya tenías esos ejércitos');
  }

  // Tema de color según la raza (Slaanesh morado, Catai jade, Nurgle verde…)
  useEffect(() => {
    const code = /_sc_([a-z]+)_/.exec(faction)?.[1];
    if (code) document.documentElement.dataset.race = code;
    else delete document.documentElement.dataset.race;
  }, [faction]);

  function changeFaction(f: string, next?: ArmyState) {
    setFaction(f);
    setArmy(next ?? loadLocal(f));
    setTab('lord');
    if (!next) {
      setCurrentId(undefined);
      setBuildName('');
    }
  }

  const ensureTree = useCallback(
    async (key: string) => {
      if (trees[key]) return trees[key];
      const t = await api.character(key);
      setTrees((prev) => ({ ...prev, [key]: t }));
      return t;
    },
    [trees],
  );

  // Cargar árboles de lo que ya está en el ejército (p. ej. al abrir un build)
  useEffect(() => {
    const keys = [army.lord?.character, ...army.heroes.map((h) => h.character)].filter(Boolean) as string[];
    keys.filter((k) => !trees[k]).forEach((k) => ensureTree(k).catch(() => {}));
  }, [army.lord, army.heroes, trees, ensureTree]);

  // Guardar en el navegador y recalcular
  useEffect(() => {
    try {
      localStorage.setItem(armyKey(army.faction ?? DEFAULT_FACTION), JSON.stringify(army));
    } catch {
      /* sin almacenamiento */
    }
    const t = setTimeout(() => {
      api
        .compute(army)
        .then((r) => {
          setResult(r);
          setError(null);
        })
        .catch((e) => setError(e.message));
    }, 120);
    return () => clearTimeout(t);
  }, [army]);

  // Vista previa: qué unidades del roster reciben bufos permanentes del señor, héroes y tecnologías.
  // Se calcula con todo el roster (1 de cada) y sin habilidades activas; una pasada en rango 0 y otra en rango 9.
  const [rosterBuffs, setRosterBuffs] = useState<RosterBuffs>({});
  // Tarjetas del roster con tus bufos (rango 0), para la ficha de cada unidad
  const [rosterCards, setRosterCards] = useState<Record<string, ComputedCard>>({});
  // Las mismas sin auras ni activas: lo que el árbol da siempre, para la parte del personaje
  const [rosterCardsCalm, setRosterCardsCalm] = useState<Record<string, ComputedCard>>({});
  useEffect(() => {
    if (!units.length || (!army.lord && !army.heroes.length && !army.techs?.length)) {
      setRosterBuffs({});
      setRosterCards({});
      setRosterCardsCalm({});
      return;
    }
    const base: ArmyState = { ...army, activeAbilities: [], units: [] };
    const t = setTimeout(() => {
      Promise.all([
        api.compute({ ...base, units: units.map((u) => ({ card: u.card, count: 1, rank: 0 })) }),
        api.compute({ ...base, units: units.map((u) => ({ card: u.card, count: 1, rank: 9 })) }),
        api.compute({ ...base, inAura: false, units: units.map((u) => ({ card: u.card, count: 1, rank: 0 })) }),
      ])
        .then(([now, r7, calm]) => {
          setRosterBuffs(buffSources(now, r7, meta?.statLabels ?? {}));
          setRosterCards(Object.fromEntries(now.cards.filter((c) => c.kind === 'unit').map((c) => [c.id, c])));
          setRosterCardsCalm(Object.fromEntries(calm.cards.filter((c) => c.kind === 'unit').map((c) => [c.id, c])));
        })
        .catch(() => {
          setRosterBuffs({});
          setRosterCards({});
          setRosterCardsCalm({});
        });
    }, 300);
    return () => clearTimeout(t);
    // Solo cambia con lo que da bufos, no al agregar o quitar unidades
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [units, meta, army.lord, army.heroes, army.techs, army.techTree, army.techVariant, army.inAura]);

  const usedSlots = (army.lord ? 1 : 0) + army.heroes.length + army.units.reduce((s, u) => s + u.count, 0);

  const setLord = async (key: string) => {
    const t = await ensureTree(key);
    // Un señor legendario fija su facción de campaña (Festus → Los Fecundos); los genéricos respetan la elegida
    const camp = campaignForLord(campaigns, key);
    setArmy((a) => ({ ...a, lord: emptyBuild(t), ...(camp ? { campaign: camp } : {}) }));
    setTab('lord');
  };
  /** Pantalla de campaña: cambia de raza si hace falta, fija la facción de campaña y pone a su señor legendario */
  const pickCampaign = async (race: string, camp: string | undefined, leader?: string) => {
    setPicking(false);
    const base = race === faction ? army : loadLocal(race);
    let next: ArmyState = { ...base, faction: race, campaign: camp };
    // El señor elegido reemplaza al que había, salvo que ya sea él (los genéricos se reemplazan también: en el juego empiezas con el legendario)
    if (leader && base.lord?.character !== leader) {
      const t = await ensureTree(leader);
      next = { ...next, lord: emptyBuild(t) };
    }
    if (race !== faction) changeFaction(race, next);
    else setArmy(next);
    setTab('lord');
  };
  const setHero = async (i: number, key: string) => {
    const t = await ensureTree(key);
    setArmy((a) => {
      const heroes = [...a.heroes];
      // Nunca dejar huecos: si el índice ya no existe (se quitó un héroe o doble clic), se agrega al final
      if (i < heroes.length) heroes[i] = emptyBuild(t);
      else heroes.push(emptyBuild(t));
      return { ...a, heroes };
    });
  };
  const addHero = () => {
    if (usedSlots >= 20) return;
    const first = characters.find((c) => c.type === 'hero' && !c.legendary) ?? characters.find((c) => c.type === 'hero' && (!army.campaign || ((!c.factions || c.factions.includes(army.campaign)) && !c.notFactions?.includes(army.campaign))));
    if (!first) return;
    const i = army.heroes.length;
    setHero(i, first.key).then(() => setTab(i));
  };
  const removeHero = (i: number) => {
    setArmy((a) => ({ ...a, heroes: a.heroes.filter((_, j) => j !== i) }));
    setTab('lord');
  };
  const updateSelection = (sel: BuildSelection) => {
    setArmy((a) => {
      if (tab === 'lord') return { ...a, lord: sel };
      if (tab === 'techs') return a;
      if (tab >= a.heroes.length) return a;
      const heroes = [...a.heroes];
      heroes[tab] = sel;
      return { ...a, heroes };
    });
  };

  const currentSel = tab === 'lord' ? army.lord : tab === 'techs' ? null : army.heroes[tab] ?? null;
  const currentTree = currentSel ? trees[currentSel.character] : undefined;
  const currentInfo = result?.builds.find((b) => b.character === currentSel?.character);
  // Roster que puede tener la facción de campaña elegida (todo si no hay filtro)
  // Unidades del ejército que no están en la lista de la facción (de partidas: confederaciones, regalos, otras culturas):
  // se piden aparte para que tengan nombre, imagen y coste
  const [foreignUnits, setForeignUnits] = useState<UnitData[]>([]);
  useEffect(() => {
    const have = new Set([...units, ...foreignUnits].map((u) => u.card));
    const missing = [...new Set(army.units.map((x) => x.card))].filter((k) => !have.has(k));
    if (!units.length || !missing.length) return;
    Promise.all(missing.map((k) => api.unit(k).catch(() => null))).then((list) => {
      const got = list.filter((u): u is UnitData => !!u);
      if (got.length) setForeignUnits((prev) => [...prev, ...got.filter((u) => !prev.some((p) => p.card === u.card))]);
    });
  }, [army.units, units, foreignUnits]);
  const armyUnits = useMemo(() => (foreignUnits.length ? [...units, ...foreignUnits.filter((f) => !units.some((u) => u.card === f.card))] : units), [units, foreignUnits]);
  const rosterUnits = useMemo(() => {
    const allowed = campaignUnits(campaigns.find((c) => c.key === army.campaign));
    return allowed ? units.filter((u) => allowed.has(u.card)) : units;
  }, [units, campaigns, army.campaign]);
  // En el árbol del personaje: mostrar o no los Regimientos de Renombre (se recuerda)
  const [charRoR, setCharRoR] = useState(() => { try { return localStorage.getItem('wh3-planner:char-ror') !== '0'; } catch { return true; } });
  useEffect(() => { try { localStorage.setItem('wh3-planner:char-ror', charRoR ? '1' : '0'); } catch { /* sin almacenamiento */ } }, [charRoR]);
  const charUnits = useMemo(() => (charRoR ? rosterUnits : rosterUnits.filter((u) => !isRoR(u))), [rosterUnits, charRoR]);

  // Se enciende por personaje ("habilidad@personaje"): la misma habilidad puede estar en el árbol del señor y de un héroe
  const toggleAbility = (ab: AbilityState) =>
    setArmy((a) => ({
      ...a,
      activeAbilities: ab.active
        ? a.activeAbilities.filter((k) => k !== ab.id && k !== ab.key)
        : [...a.activeAbilities.filter((k) => k !== ab.key), ab.id],
    }));
  /** Activables que solo afectan al propio personaje: van dentro de su tarjeta */
  const selfAbilities = (c: { id: string; kind: string }) =>
    c.kind === 'unit' ? [] : (result?.abilities ?? []).filter((a) => !a.passive && a.mode === 'self' && a.hasBattleStats && a.ownerKey === c.id);

  const save = async () => {
    const name = buildName.trim() || 'Ejército sin nombre';
    const b = await api.saveBuild({ id: currentId, name, army: { ...army, faction } });
    setCurrentId(b.id);
    setSaved(await api.builds());
  };
  const open = (b: SavedBuild) => {
    const f = b.army.faction ?? DEFAULT_FACTION;
    const next = cleanArmy({ ...EMPTY, ...b.army, faction: f });
    if (f !== faction) changeFaction(f, next);
    else setArmy(next);
    setCurrentId(b.id);
    setBuildName(b.name);
    setTab('lord');
  };
  const remove = async (id: string) => {
    await api.deleteBuild(id);
    if (id === currentId) setCurrentId(undefined);
    setSaved(await api.builds());
  };

  const cards = result?.cards ?? [];
  const charCards = cards.filter((c) => c.kind !== 'unit');
  const unitCards = cards.filter((c) => c.kind === 'unit');
  const cardKey = (c: { kind: string; id: string }) => `${c.kind}:${c.id}`;
  const pickedCard = picked ? cards.find((c) => cardKey(c) === picked) : undefined;
  const togglePick = (c: { kind: string; id: string }) => setPicked((p) => (p === cardKey(c) ? null : cardKey(c)));
  // Tarjeta del personaje que se está editando (en Tecnologías se muestra la del señor)
  const sideSel = tab === 'techs' ? army.lord : currentSel;
  const sideKind = tab === 'lord' || tab === 'techs' ? 'lord' : 'hero';
  const sideCard = sideSel ? cards.find((c) => c.id === sideSel.character && c.kind === sideKind) : undefined;
  const labels = meta?.statLabels ?? ({} as Meta['statLabels']);
  // Mecánicas de facción: personajes del ejército (señor y héroes) que tienen alguna en esta campaña
  const mechChars = [army.lord ? { tab: 'lord' as Tab, sel: army.lord } : null, ...army.heroes.map((h, i) => ({ tab: i as Tab, sel: h }))]
    .filter((x): x is { tab: Tab; sel: BuildSelection } => !!x)
    .map((x) => ({ ...x, tree: trees[x.sel.character], name: characters.find((c) => c.key === x.sel.character)?.name ?? '' }))
    .map((x) => ({ ...x, sets: visibleSets(x.tree?.initiativeSets, army.campaign) }))
    .filter((x) => x.sets.length > 0);
  const mechTab: Tab = mechChars.some((m) => m.tab === tab) ? tab : mechChars[0]?.tab ?? 'lord';
  const mechSel = mechTab === 'lord' ? army.lord : typeof mechTab === 'number' ? army.heroes[mechTab] ?? null : null;
  const mechTree = mechSel ? trees[mechSel.character] : undefined;
  const mechCard = mechSel ? cards.find((c) => c.id === mechSel.character && c.kind === (mechTab === 'lord' ? 'lord' : 'hero')) : undefined;
  // En la página de mecánicas, el personaje que se edita es el de su pestaña
  useEffect(() => {
    if (page === 'mechs' && mechChars.length && mechTab !== tab) setTab(mechTab);
    if (page === 'chars' && tab === 'techs') setTab('lord');
    if (leftView === 'initiatives') setLeftView('tree');
  }, [page, mechTab, tab, mechChars.length, leftView]);
  const legendaryKeys = useMemo(() => characters.filter((c) => c.legendary).map((c) => c.key), [characters]);
  // Nombres del juego por grupo (para nombrar a los genéricos en la crónica): se cargan los que hacen falta
  const [nameLists, setNameLists] = useState<Record<string, { m: string[]; f: string[]; sm: string[]; sf: string[] }>>({});
  useEffect(() => {
    const groups = [...new Set([army.lord, ...army.heroes].map((b) => (b ? characters.find((c) => c.key === b.character)?.namesGroup : undefined)).filter((g): g is string => !!g && !nameLists[g]))];
    for (const g of groups) api.names(g).then((l) => setNameLists((m) => ({ ...m, [g]: l }))).catch(() => {});
  }, [army.lord, army.heroes, characters, nameLists]);
  // Títulos que da la facción a cada personaje (cargo del Consejo o de la corte, Nombres de poder, votos): para la crónica
  const charTitles = useMemo(() => {
    const out: Record<string, { court?: { role: string; court: string }[]; names?: string[]; vow?: string; trait?: { name: string; desc?: string }; given?: string; female?: boolean }> = {};
    for (const sel of [army.lord, ...army.heroes]) {
      if (!sel) continue;
      const t = trees[sel.character];
      if (!t) continue;
      const picked = new Set(sel.items ?? []);
      const court = (t.initiativeSets ?? []).filter((st) => st.category === 'COURT').flatMap((st) => st.items.filter((i) => picked.has(i.key)).map((i) => ({ role: i.name, court: st.name.replace(/\s*\([^)]*\)\s*$/, '') })));
      const names = (t.spellSlots ?? []).filter((x) => x.rarity === 'name').flatMap((x) => x.options.filter((o) => picked.has(o.key)).map((o) => (/"([^"]+)"/.exec(o.name)?.[1] ?? o.name)));
      const vows = (t.initiativeSets ?? []).filter((st) => st.category === 'VOWS').flatMap((st) => st.items.filter((i) => picked.has(i.key)));
      const vow = vows.sort((a, b) => (b.tier ?? 0) - (a.tier ?? 0))[0]?.name;
      // Rasgo innato elegido (o el que trae por defecto) con su texto del juego
      const innateKey = sel.innate === undefined ? t.defaultInnate : sel.innate;
      const inn = innateKey ? t.background.find((b) => b.key === innateKey) : undefined;
      const trait = inn && inn.name && !/^wh\d?_/.test(inn.name) ? { name: inn.name, desc: inn.description } : undefined;
      // Nombre propio para los genéricos: uno fijo de la lista del juego (según su cultura y género)
      const summ = characters.find((c) => c.key === sel.character);
      const nl = summ?.namesGroup ? nameLists[summ.namesGroup] : undefined;
      let given: string | undefined;
      // Género: el del juego, salvo que el título sea masculino ("Señor Shugengan", "Aeda Mágico"): manda la gramática
      const female = !!summ?.female && !/^(Señor|Rey|Príncipe|Caudillo|Kaudillo|Jefe|Gran Chamán|Paladín|Héroe|Maestro|Capitán|General)\b|^\S+o\b/.test((summ?.name ?? '').replace(/\s*\(.*$/, ''));
      if (summ && !summ.legendary && nl) {
        // Sin nombres de legendarios (Morathi, Hellebron…) para no confundir
        const legendNames = new Set(characters.filter((c) => c.legendary).flatMap((c) => c.name.split(/[\s,]+/)));
        const pool = (female ? nl.f : nl.m).filter((n) => !legendNames.has(n));
        const sur = (female ? nl.sf : nl.sm).filter((n) => !legendNames.has(n) && !/^(los|las) /.test(n));
        let h = 0; for (const ch of sel.character + (army.heroes.indexOf(sel) + 1)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
        // Apodos con artículo en minúscula, como en el juego ("Richart el Pío", "Felnylsal la espada de…")
        if (pool.length) given = `${pool[h % pool.length]}${sur.length ? ` ${sur[(h >>> 8) % sur.length].replace(/^(El|La) /, (m) => m.toLowerCase())}` : ''}`;
      }
      out[sel.character] = { court: court.length ? court : undefined, names: names.length ? names : undefined, vow, trait, given, female: summ?.legendary ? summ.female : female };
    }
    return out;
  }, [army.lord, army.heroes, trees, characters, nameLists]);
  const heroTabName = (h: BuildSelection) => characters.find((c) => c.key === h.character)?.name ?? 'Héroe';

  const campaignGrouped = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const c of result?.campaign ?? []) m.set(`${c.owner} — ${c.skill}`, [...(m.get(`${c.owner} — ${c.skill}`) ?? []), c.text]);
    return [...m.entries()];
  }, [result]);

  return (
    <div className="app">
      <header>
        <h1>WH3 Planner</h1>
        <button className="faction-pick cs-open" onClick={() => setPicking(true)} title="Elegir raza y campaña (como en el juego)">
          <Flag flag={campaigns.find((c) => c.key === army.campaign)?.flag ?? factions.find((f) => f.key === faction)?.flag} size={34} />
          <span className="cs-cur">
            <b>{campaigns.find((c) => c.key === army.campaign)?.name ?? 'Batalla libre'}</b>
            <span className="muted small">{factions.find((f) => f.key === faction)?.name ?? ''} · cambiar ▾</span>
          </span>
        </button>
        {picking && <CampaignStart faction={faction} campaign={army.campaign} onPick={pickCampaign} onClose={() => setPicking(false)} />}
        <div className="saves">
          <input placeholder="Nombre del ejército" value={buildName} onChange={(e) => setBuildName(e.target.value)} />
          <button onClick={save}>{currentId ? 'Guardar cambios' : 'Guardar'}</button>
          <button className="ghost" title="Copiar un enlace con este ejército para mandarlo" onClick={shareArmy}>{shareMsg || '🔗 Compartir'}</button>
          <button
            className="ghost"
            onClick={() => {
              setArmy({ ...EMPTY, faction });
              setCurrentId(undefined);
              setBuildName('');
            }}
          >
            Nuevo
          </button>
          {saved.length > 0 && (
            <select
              value=""
              onChange={(e) => {
                const b = saved.find((s) => s.id === e.target.value);
                if (b) open(b);
              }}
            >
              <option value="">Abrir guardado…</option>
              {saved.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
          )}
          {currentId && <button className="ghost danger" onClick={() => remove(currentId)}>Borrar</button>}
        </div>
      </header>

      {error && <div className="error">{error}</div>}
      {meta?.sources.missingGameData && (
        <div className="error">
          Faltan los datos del juego en esta computadora. Corre <code>npm run extraer -- "&lt;carpeta data del juego&gt;"</code> en backend, o copia
          {' '}<code>backend/data/raw/wh3_all_skills.json</code>, <code>wh3_all_units.json</code> y <code>backend/data/loc-es/</code> desde tu PC.
        </div>
      )}

      <nav className="page-tabs">
        <button className={page === 'chars' ? 'active' : ''} onClick={() => setPage('chars')}>
          <span className="pt-title"><GameIcon path="unitcat/commander" emoji="👑" size={20} /> Señor y héroes</span>
          <span className="pt-sub">
            {army.lord ? characters.find((c) => c.key === army.lord!.character)?.name ?? 'Señor' : 'sin señor'}
            {army.heroes.length ? ` · ${army.heroes.length} héroe${army.heroes.length === 1 ? '' : 's'}` : ''}
          </span>
        </button>
        <button className={page === 'techs' ? 'active' : ''} onClick={() => setPage('techs')}>
          <span className="pt-title"><GameIcon path="skills/campaign_technology" emoji="🔬" size={20} /> Tecnologías</span>
          <span className="pt-sub">{army.techs?.length ? `${army.techs.length} investigadas` : 'ninguna investigada'}</span>
        </button>
        <button className={page === 'mechs' ? 'active' : ''} onClick={() => setPage('mechs')}>
          <span className="pt-title"><GameIcon path="skills/campaign_devotion" emoji="🌟" size={20} /> Mecánicas de facción</span>
          <span className="pt-sub">{[mechChars.length ? mechTabLabel(mechChars.flatMap((m) => m.sets), army.campaign) : '', faction === 'wh_main_sc_dwf_dwarfs' && army.lord ? '⚒️ Forja rúnica' : ''].filter(Boolean).join(' / ') || 'tu señor no tiene'}</span>
        </button>
        <button className={page === 'army' ? 'active' : ''} onClick={() => setPage('army')}>
          <span className="pt-title"><GameIcon path="skills/campaign_army" emoji="⚔️" size={20} /> Ejército</span>
          <span className="pt-sub">{usedSlots} / 20 · {army.units.reduce((n, u) => n + u.count, 0)} unidades</span>
        </button>
        <button className={page === 'dps' ? 'active' : ''} onClick={() => setPage('dps')}>
          <span className="pt-title"><GameIcon path="skills/battle_damage" emoji="📊" size={20} /> DPS</span>
          <span className="pt-sub">contra cada objetivo</span>
        </button>
        <button className={page === 'compare' ? 'active' : ''} onClick={() => setPage('compare')}>
          <span className="pt-title"><GameIcon path="skills/character_attack" emoji="⚖️" size={20} /> Comparar</span>
          <span className="pt-sub">lado a lado</span>
        </button>
        <button className={page === 'spells' ? 'active' : ''} onClick={() => setPage('spells')}>
          <span className="pt-title"><GameIcon path="skills/battle_magic" emoji="📖" size={20} /> Hechizos</span>
          <span className="pt-sub">normal y sobrecargado</span>
        </button>
      </nav>

      {page === 'spells' && (
        <ErrorBoundary label="el visor de hechizos" resetKey="spells">
          <SpellViewer />
        </ErrorBoundary>
      )}

      {page === 'compare' && (
        <ErrorBoundary label="el comparador" resetKey="compare">
          <UnitCompare army={army} cards={cards} />
        </ErrorBoundary>
      )}

      {page === 'techs' && (
      <ErrorBoundary label="las tecnologías" resetKey={`${faction}|techs`}>
      <main>
        <section className="left">
          <TechTree
            faction={faction}
            treeKey={army.techTree}
            variant={army.techVariant}
            researched={army.techs ?? []}
            onChange={(p) => setArmy((a) => ({ ...a, ...p }))}
            units={units}
            characters={characters}
            campaign={campaigns.find((c) => c.key === army.campaign)}
            labels={labels}
            armyChars={[...(army.lord ? [`lord:${army.lord.character}`] : []), ...army.heroes.map((h) => `hero:${h.character}`)]}
          />
          {/* Pirámide Negra (Legiones No Muertas) y otros grafos del juego: se investigan como tecnologías */}
          <PyramidGraph faction={faction} researched={army.techs ?? []} onChange={(p) => setArmy((a) => ({ ...a, ...p }))} units={rosterUnits} characters={characters} labels={labels}
            armyChars={[...(army.lord ? [`lord:${army.lord.character}`] : []), ...army.heroes.map((h) => `hero:${h.character}`)]} />
        </section>
        <aside className="right">
          <TechSummary researched={army.techs ?? []} />
        </aside>
      </main>
      </ErrorBoundary>
      )}

      {page === 'mechs' && (
      <ErrorBoundary label="las mecánicas" resetKey={`${faction}|mechs|${String(tab)}`}>
      <main>
        <section className="left">
          {mechChars.length ? (
            <>
              <nav className="tabs">
                {mechChars.map((m) => (
                  <button key={String(m.tab)} className={mechTab === m.tab ? 'active' : ''} onClick={() => setTab(m.tab)}>
                    {m.tab === 'lord' ? 'Señor' : 'Héroe'}: {m.name} · {mechTabLabel(m.sets, army.campaign)}
                  </button>
                ))}
              </nav>
              {mechSel && mechTree && (
                <InitiativesPanel
                  tree={mechTree} selection={mechSel} onChange={updateSelection} campaign={army.campaign}
                  army={mechTab === 'lord' ? {
                    units: army.units, roster: rosterUnits, used: usedSlots,
                    charUnits: [army.lord, ...army.heroes].map((b) => (b ? trees[b.character]?.unit : undefined)).filter((u): u is string => !!u),
                    onUnits: (u) => setArmy((a) => ({ ...a, units: u })),
                  } : undefined}
                />
              )}
            </>
          ) : faction === 'wh_main_sc_dwf_dwarfs' && army.lord ? null : (
            <p className="muted">
              {army.lord ? 'Ni tu señor ni tus héroes tienen mecánicas de facción en esta campaña.' : 'Elige un señor en «Señor y héroes» para ver las mecánicas de su facción.'}
            </p>
          )}
          {faction === 'wh_main_sc_dwf_dwarfs' && army.lord && trees[army.lord.character] && (
            <ForgeCatalog tree={trees[army.lord.character]} faction={faction} campaign={army.campaign} />
          )}
        </section>
        <aside className="right">
          <div className="char-card-box">
            {mechCard ? <UnitCard card={mechCard} labels={labels} selfAbilities={selfAbilities(mechCard)} onToggleAbility={toggleAbility} /> : <p className="muted small">La tarjeta del personaje aparece aquí.</p>}
          </div>
        </aside>
      </main>
      </ErrorBoundary>
      )}

      {page === 'chars' && (
      <ErrorBoundary label="el personaje" resetKey={`${faction}|${String(tab)}|${leftView}|${currentSel?.character}`}>
      <main>
        <section className="left">
          <nav className="tabs">
            <button className={tab === 'lord' ? 'active' : ''} onClick={() => setTab('lord')}>
              Señor{army.lord ? `: ${characters.find((c) => c.key === army.lord!.character)?.name ?? ''}` : ''}
            </button>
            {army.heroes.map((h, i) => (
              <button key={i} className={tab === i ? 'active' : ''} onClick={() => setTab(i)}>
                Héroe: {heroTabName(h)}
              </button>
            ))}
            <button className="ghost" onClick={addHero} disabled={usedSlots >= 20}>+ Héroe</button>
          </nav>

          {tab === 'techs' ? null : (
          <>
          <div className="char-bar">
            {tab === 'lord' ? (
              <CharacterPicker characters={characters} type="lord" value={army.lord?.character ?? null} onChange={setLord} />
            ) : (
              <>
                <CharacterPicker characters={characters} type="hero" value={army.heroes[tab]?.character ?? null} onChange={(k) => setHero(tab, k)} campaign={army.campaign} />
                <button className="ghost danger" onClick={() => removeHero(tab)}>Quitar héroe</button>
              </>
            )}
            {currentSel && currentTree && (
              <CharInfo character={currentSel.character} kind={tab === 'lord' ? 'lord' : 'hero'} units={charUnits} history={currentTree.history}
                howToPlay={tab === 'lord' ? campaigns.find((c) => c.key === army.campaign)?.howToPlay : undefined}
                factionName={campaigns.find((c) => c.key === army.campaign)?.name} />
            )}
          </div>

          {currentSel && currentTree ? (
            <>
              <nav className="tabs sub">
                <button className={leftView === 'tree' ? 'active' : ''} onClick={() => setLeftView('tree')}>Árbol de habilidades</button>
                {currentTree.armory && (
                  <button className={leftView === 'gifts' ? 'active' : ''} onClick={() => setLeftView('gifts')} title="Piezas del Príncipe Demonio: cabeza, torso, brazos, alas, armas...">
                    ✴️ Dones (piezas)
                  </button>
                )}
                {currentTree.spellSlots?.length ? (
                  <button className={leftView === 'spells' ? 'active' : ''} onClick={() => setLeftView('spells')} title="Elige el saber de cada espacio de hechizo">
                    {currentTree.spellSlots.every((x) => x.rarity === 'name') ? <><GameIcon path="skills/character_magic" emoji="👑" size={14} /> Nombres de poder</> : <><GameIcon path="skills/character_magic" emoji="🔮" size={14} /> Hechizos (fragmentos)</>}
                  </button>
                ) : null}
                {visibleSets(currentTree.initiativeSets, army.campaign).length ? (
                  <button className="ghost" onClick={() => setPage('mechs')} title="Las mecánicas de facción tienen su propia pestaña arriba">
                    {mechTabLabel(currentTree.initiativeSets ?? [], army.campaign)} →
                  </button>
                ) : null}
                <button className={leftView === 'summary' ? 'active' : ''} onClick={() => setLeftView('summary')}>Efectos acumulados</button>
              </nav>
              {leftView === 'gifts' && currentTree.armory ? (
                <ArmoryPanel tree={currentTree} selection={currentSel} onChange={updateSelection} />
              ) : leftView === 'spells' && currentTree.spellSlots?.length ? (
                <SpellSlotsPanel tree={currentTree} selection={currentSel} onChange={updateSelection} />
              ) : leftView !== 'summary' ? (
                <SkillTree tree={currentTree} selection={currentSel} onChange={updateSelection} info={currentInfo} banners={result?.bannerOptions?.[currentTree.key]} campaign={army.campaign} />
              ) : (
                <BuildSummary
                  summary={currentInfo?.summary}
                  card={cards.find((c) => c.id === currentSel.character && c.kind === (tab === 'lord' ? 'lord' : 'hero'))}
                  labels={labels}
                  isHero={tab !== 'lord'}
                />
              )}
              {/* Debajo del árbol, los dones (Daniel), los hechizos y las mecánicas: a qué unidades llega lo elegido */}
              {leftView !== 'summary' && (
                <CharUnits owner={currentTree.name} units={charUnits} showRoR={charRoR} onShowRoR={setCharRoR} rosterCards={rosterCardsCalm} buffs={rosterBuffs} labels={labels}
                  abilityNames={(result?.abilities ?? []).filter((a) => a.owner === currentTree.name).map((a) => a.name)}
                  character={currentSel.character} kind={tab === 'lord' ? 'lord' : 'hero'}
                  tree={currentTree} selection={currentSel} onChange={updateSelection} />
              )}
            </>
          ) : currentSel ? (
            <p className="muted">Cargando árbol…</p>
          ) : (
            <p className="muted">Elige un personaje para ver su árbol de habilidades.</p>
          )}
          </>
          )}
        </section>

        <aside className="right">
          {(
            <>
              <div className="char-card-box">
                {sideCard ? (
                  <UnitCard card={sideCard} labels={labels} selfAbilities={selfAbilities(sideCard)} onToggleAbility={toggleAbility} hideNotes={page === 'chars'} />
                ) : (
                  <p className="muted small">
                    {sideSel ? 'Calculando tarjeta…' : `Elige un ${sideKind === 'lord' ? 'señor' : 'héroe'} para ver su tarjeta aquí.`}
                  </p>
                )}
              </div>
              <LordLink result={result} kind={sideKind} name={sideCard?.baseName ?? sideCard?.name}
                lordName={army.lord ? result?.builds.find((b) => b.character === army.lord!.character)?.name : undefined} />
              <AbilitiesPanel abilities={result?.abilities ?? []} inAura={army.inAura}
                ownerId={sideCard?.id} ownerName={sideCard?.name} onToggle={toggleAbility}
                characters={result?.builds.filter((b, i, l) => l.findIndex((x) => x.character === b.character) === i).map((b) => ({ id: b.character, name: b.name }))}
                onScale={(id, pct) => setArmy((a) => ({ ...a, abilityScale: { ...(a.abilityScale ?? {}), [id]: pct } }))} />
            </>
          )}
        </aside>
      </main>
      </ErrorBoundary>
      )}

      {page === 'army' && (
      <section className="bottom setup-page">
        <ErrorBoundary label="tus ejércitos" resetKey={faction}>
          <ArmiesPanel key={armiesStamp} faction={faction} army={army} characters={characters} units={units}
            onLoad={(a) => setArmy({ ...(a as ArmyState), faction })} factions={factions} onFaction={(f) => changeFaction(f)} />
        </ErrorBoundary>
        <ErrorBoundary label="el roster" resetKey={faction}>
        <ArmySetup
          units={armyUnits}
          army={army.units}
          usedSlots={usedSlots}
          buffs={rosterBuffs}
          rosterCards={rosterCards}
          cards={cards}
          bannerOptions={result?.bannerOptions}
          campaign={campaigns.find((c) => c.key === army.campaign)}
          compact={false}
          onChange={(u) => setArmy((a) => ({ ...a, units: u }))}
          onEditChar={(t) => { setTab(t); setPage('chars'); }}
        />
        </ErrorBoundary>
        <ErrorBoundary label="la descripción del ejército" resetKey={faction}>
          <ArmyDescription cards={cards} units={units} usedSlots={usedSlots} subculture={faction} abilities={result?.abilities} legendary={legendaryKeys} titles={charTitles} />
        </ErrorBoundary>
        {/* Tarjetas/DPS a la izquierda y activables fijas a la derecha: se encienden sin subir y bajar */}
        <div className="army-results">
        <aside className="setup-abilities">
          <ErrorBoundary label="las activables" resetKey={faction}>
          <ArmyMagic abilities={result?.abilities ?? []} effects={[...(result?.campaign ?? []), ...(result?.magic ?? [])]} />
          <ActiveAbilities
            abilities={result?.abilities ?? []}
            active={army.activeAbilities}
            inAura={army.inAura}
            onToggle={toggleAbility}
            onAura={(v) => setArmy((a) => ({ ...a, inAura: v }))}
            showEnemies={false}
          />
          </ErrorBoundary>
        </aside>
        <div className="bottom-main">
        <nav className="tabs">
          <button className={view === 'cards' ? 'active' : ''} onClick={() => setView('cards')}>Tarjetas ({cards.length})</button>
          <button className={view === 'campaign' ? 'active' : ''} onClick={() => setView('campaign')}>Campaña y magia</button>
          <button className="ghost" onClick={() => setPage('dps')} title="El DPS tiene su propia pestaña arriba"><GameIcon path="skills/battle_damage" emoji="📊" size={14} /> DPS →</button>
        </nav>

        <ErrorBoundary label={view === 'cards' ? 'las tarjetas' : 'la campaña'} resetKey={`${faction}|${view}`}>
        {view === 'cards' && (
          <>
            <div ref={summaryRef}>
              {pickedCard && <UnitBuffSummary card={pickedCard} labels={labels} onClose={() => setPicked(null)} />}
            </div>
            {charCards.length > 0 && (
              <div className="cards">
                {charCards.map((c) => (
                  <UnitCard key={cardKey(c)} card={c} labels={labels} selected={picked === cardKey(c)} onSelect={() => togglePick(c)} selfAbilities={selfAbilities(c)} onToggleAbility={toggleAbility} />
                ))}
              </div>
            )}
            <div className="cards">
              {unitCards.map((c) => (
                <UnitCard key={cardKey(c)} card={c} labels={labels} selected={picked === cardKey(c)} onSelect={() => togglePick(c)} selfAbilities={selfAbilities(c)} onToggleAbility={toggleAbility} />
              ))}
            </div>
            {!cards.length && <p className="muted">Elige un señor y agrega unidades en el panel de la izquierda para ver sus tarjetas con bufos.</p>}
            <p className="small muted">
              Clic en el nombre de una tarjeta para ver todos sus bufos acumulados por señor, héroe y tecnologías. Clic en una stat para ver de dónde sale ese número. Los efectos de "rango 7+" y los que crecen por rango dependen del rango que elijas en cada unidad.
            </p>
          </>
        )}

        {view === 'campaign' && (
          <div className="campaign">
            <div>
              <h3>Efectos de campaña</h3>
              {campaignGrouped.length === 0 && <p className="muted">Sin efectos de campaña.</p>}
              <ul>
                {campaignGrouped.map(([k, list]) => (
                  <li key={k}>
                    <b>{k}</b>
                    <div className="small">{list.join(' · ')}</div>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <h3>Magia (costes, recargas, fallos)</h3>
              <ul>
                {(result?.magic ?? []).map((m, i) => (
                  <li key={i} className="small"><b>{m.skill}</b> ({m.owner}): {m.text}</li>
                ))}
              </ul>
            </div>
          </div>
        )}
        </ErrorBoundary>
        </div>
        </div>
      </section>
      )}

      {/* DPS en su propia pestaña: toda la anchura para la tabla, con las activables (y debufos al enemigo) al lado */}
      {page === 'dps' && (
      <section className="bottom dps-page">
        <div className="army-results">
        <aside className="setup-abilities">
          <ErrorBoundary label="las activables" resetKey={faction}>
          <ActiveAbilities
            abilities={result?.abilities ?? []}
            active={army.activeAbilities}
            inAura={army.inAura}
            onToggle={toggleAbility}
            onAura={(v) => setArmy((a) => ({ ...a, inAura: v }))}
            showEnemies
          />
          </ErrorBoundary>
        </aside>
        <div className="bottom-main">
          <ErrorBoundary label="el DPS" resetKey={faction}>
            {cards.length ? (
              <DpsPanel army={army} cards={cards} units={units} ownName={factions.find((f) => f.key === faction)?.name ?? 'Mi facción'} campaign={campaigns.find((c) => c.key === army.campaign)} />
            ) : (
              <p className="muted">Elige un señor y agrega unidades en la pestaña Ejército para comparar su DPS.</p>
            )}
          </ErrorBoundary>
        </div>
        </div>
      </section>
      )}

      <footer className="small muted">
        Datos: {meta?.sources.skills} · {meta?.sources.units}
        {meta?.sources.allUnits ? ` · ${meta.sources.allUnits} unidades de todas las facciones` : ''}.
        {!meta?.sources.gameTrees && ' Para las demás facciones corre npm run extraer con la carpeta data del juego.'}
      </footer>
    </div>
  );
}

// Nombre de la pestaña de mecánicas según las que tiene el personaje (en la facción de campaña elegida)
const MECH_TAB: [RegExp, string][] = [
  [/^PATH_TO_GLORY/, '🌟 Senda a la Gloria'], [/^COURT$/, '🌳 Consejo'], [/^PATRONAGE$/, '🦅 Corte del Rey Fénix'], [/^GLORY$/, '🔥 Gloria demoníaca'],
  [/^DA_PLAN$/, '📜 Da Plan'], [/^DANCE$/, '💃 Danza Eterna'], [/^FORGE$/, '⚒️ Forja de Daith'], [/^CLOAK$/, '💀 Capa de Cráneos'],
  [/^GUNNERY$/, '🔫 Escuela de Artillería'], [/^KISLEV$/, '❄️ Kislev'], [/^HELLFORGE$/, '🔥 Forja Infernal'], [/^GLOTTKIN$/, '🌿 Rituales Podridos'],
  [/^COOKING$/, '🍲 Caldero de Grom'], [/^LAIR$/, '🦇 Guarida de Vampiros'], [/^BREW$/, '⚗️ Brebajes de Ostankya'], [/^MARKS$/, '💜 Marcas de Crueldad'], [/^ULRIC$/, '🐺 Rituales de Ulric'], [/^CHIEF$/, '🪓 Jefes de Tamurkhan'], [/^WORKSHOP$/, '⚙️ Taller de Ikit'], [/^FORGE_BUFF$/, '🔥 Bendiciones de Daith'], [/^PLAGUE$/, '🧪 Plagas de Nurgle'], [/^OFFER_TO_THE_MAW$/, '🍖 Ofrenda a las Fauces'], [/BOOKS_OF_NAGASH/, '📕 Libros de Nagash'], [/^ICE_COURT$/, '❄️ Corte de Hielo'], [/^VOWS$/, '⚜️ Votos'], [/^SHANTY$/, '🏴‍☠️ Saloma perdida'], [/^WHITE_TOWER$/, '📜 Torre Blanca'], [/^ATHEL_TAMARHA$/, '⛓️ Athel Tamarha'], [/^CAVILL$/, '🐺 Cavill'], [/^GRUNGNI$/, '🎈 Espíritu de Grungni'], [/^MALAKAI_ADV$/, '🗺️ Aventuras de Malakai'],
];
/** Mecánicas que se ven con la facción de campaña elegida (las de otra facción se ocultan; las cortes siempre) */
function visibleSets<T extends { category: string; faction?: string; notFaction?: string }>(sets: T[] | undefined, campaign?: string): T[] {
  return (sets ?? []).filter((s) => !(s.notFaction && campaign === s.notFaction) && (!s.faction || !campaign || s.faction === campaign || s.category === 'COURT'));
}
function mechTabLabel(sets: { category: string; faction?: string; notFaction?: string }[], campaign?: string) {
  const mine = visibleSets(sets, campaign);
  const labels = MECH_TAB.filter(([re]) => mine.some((s) => re.test(s.category))).map(([, l]) => l);
  return labels.length === 0 ? '🌟 Mecánicas' : labels.length <= 2 ? labels.join(' / ') : `${labels[0]} +${labels.length - 1}`;
}
