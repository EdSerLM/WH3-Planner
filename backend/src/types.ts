// ---------- Datos crudos (tal como vienen de los JSON extraídos) ----------

export interface RawAbilityPhase {
  dur: number;
  tf?: boolean; // afecta aliados
  te?: boolean; // afecta enemigos
  ts?: boolean; // afecta a sí mismo
  type?: string;
  mag?: boolean; // vuelve mágicos los ataques
  fire?: boolean; // vuelve flamígeros los ataques
  /** Imbuir: los ataques aplican este efecto de contacto a los enemigos que golpean */
  imb?: { n: string; dur: number; stats: { stat: string; how: string; v: number; d: string }[] };
  stats: { stat: string; how: 'add' | 'mult' | string; v: number; d: string }[];
  attr: string[];
  /** Daño por segundo a cada entidad (y máximo de entidades) mientras dura la fase */
  dot?: number; dotMax?: number;
  /** Curación: % de la vida por segundo; res = revive modelos */
  heal?: number; res?: boolean;
}

export interface RawAbility {
  key: string;
  name: string;
  /** Icono del juego (ui/battle ui/ability_icons/<img>.png) */
  img?: string;
  spell?: boolean;
  type?: string;
  over?: string;
  active?: number;
  range?: number;
  mana?: number;
  cd?: number;
  tf?: boolean;
  te?: boolean;
  ts?: boolean;
  tg?: boolean;
  /** Restricciones de objetivo del juego (special_ability_to_invalid_target_flags): a quién NO afecta */
  inv?: string[];
  hidden?: boolean;
  phases: RawAbilityPhase[];
  dmg?: SpellDamage | null;
  /** Alcance para lanzarlo */
  reach?: number | null;
}

/** Daño directo de un hechizo: proyectil (con explosión o vórtice), vórtice o bombardeo */
export interface SpellDamage {
  kind: 'projectile' | 'vortex' | 'bombardment';
  /** Daño base y perforante (vórtices: por entidad y tic) */
  dmg?: number; ap?: number;
  /** Proyectiles en total (bombardeos: todos los que caen) */
  n?: number;
  vInf?: number; vLarge?: number; mag?: boolean; fire?: boolean;
  /** Explosión al impactar */
  ex?: { dmg?: number; ap?: number; r?: number };
  /** Vórtice: duración, radio (r0 = radio inicial si crece), velocidad, si daña aliados y el vórtice que sigue */
  dur?: number; r?: number; r0?: number; spd?: number; allies?: boolean; next?: SpellDamage;
  vortex?: SpellDamage;
  /** Bombardeo: dispersión */
  spread?: number;
}

export interface LoreInfo {
  key: string; name: string; img?: string; color?: [number, number, number];
  /** Saber general (no el de un personaje concreto) */
  main: boolean;
  spells: { normal: RawAbility; over?: RawAbility }[];
}

export interface RawLevel {
  e: { k: string; d: string }[];
  ab?: string[];
  u?: number; // índice en unitLists
  ar?: number; // se desbloquea sola en este rango
  ur?: number; // requiere este rango
  ms?: CharacterStats; // stats con montura
}

export interface RawSkill {
  sk: string;
  n: string;
  d?: string;
  img?: string;
  lv: RawLevel[];
}

export interface RawNode {
  k: string; // clave del nodo
  s: string; // clave de la habilidad (en skills)
  t: number; // columna (tier)
  i: number; // fila (indent)
  poc?: number; // puntos al crear
  rnp?: number; // nº de padres requeridos (de parent_subset_required)
  vis?: boolean;
  bg?: boolean;
  pr?: string[] | null; // padres obligatorios
  psr?: string[] | null; // subconjunto de padres
  ra?: boolean | null;
  bx?: boolean | null;
}

export interface CharacterStats {
  run_speed?: number;
  size?: string;
  hit_points: number;
  bonus_hit_points: number;
  armour: number;
  missile_block_chance?: number;
  morale: number;
  damage_mod_flame?: number;
  damage_mod_magic?: number;
  damage_mod_physical?: number;
  damage_mod_missile?: number;
  damage_mod_all?: number;
  melee_attack: number;
  melee_defence: number;
  charge_bonus: number;
  bonus_v_large?: number;
  bonus_v_infantry?: number;
  damage: number;
  ap_damage: number;
  splash_attack_max_attacks?: number;
  melee_attack_interval: number;
  is_flaming?: boolean;
  is_magical?: boolean;
  barrier?: number;
  attributes?: string[];
  abilities?: string[];
  unit?: string;
}

export interface RawCharacter {
  name: string;
  key: string;
  type: 'lord' | 'hero';
  rows: (RawNode | null)[][];
  bg: (RawNode | null)[];
  stats: CharacterStats | null;
}

export interface SkillsFile {
  source: string;
  faction: string;
  extracted: string;
  characters: RawCharacter[];
  skills: Record<string, RawSkill>;
  abilities: Record<string, RawAbility>;
  unitLists: string[][];
}

/** Efecto de contacto: lo que el arma o el proyectil le pone al enemigo que golpea (¡Veneno!, Armadura destrozada...) */
export interface ContactEffect { n: string; dur: number; stats: { stat: string; how: string; v: number; d: string }[] }

export interface UnitData {
  /** Efectos de contacto de sus ataques cuerpo a cuerpo y a distancia */
  contact?: { melee?: ContactEffect; missile?: ContactEffect };
  /** Mejoras de campaña que puede comprar la unidad (aspectos de Dríades y Árboles, mejoras de Ogros, genes...) */
  upgrades?: { key: string; name: string; category: string; categoryName: string; banned?: string[]; texts: string[] }[];
  key: string;
  card: string;
  name: string;
  nameEn?: string;
  casteEs?: string;
  caste: string;
  category: string;
  group: string;
  tier: number;
  cost: number;
  /** Campaña: coste de reclutamiento y mantenimiento por turno */
  rc?: number;
  upkeep?: number;
  campaignOnly: boolean;
  /** Regimiento de Renombre (main_units.is_renown del juego) */
  ror?: boolean;
  models: number;
  mounts: number;
  size: string;
  entity: string;
  hpPerModel: number;
  barrier: number;
  speed: number;
  leadership: number;
  ma: number;
  md: number;
  charge: number;
  armour: number;
  shield: number;
  dmg: number;
  ap: number;
  bvl: number;
  bvi: number;
  interval: number;
  splash: number;
  /** Tamaño máximo de objetivo contra el que hace daño en área (melee_weapons.splash_attack_target_size) */
  splashSize?: string;
  /** Objetivo de alta prioridad (main_units.is_high_threat): el daño en área contra él va concentrado */
  highThreat?: boolean;
  /** Carta original de la unidad (paquetes de facción: el id es la clave y varias variantes comparten carta) */
  cardArt?: string;
  magical?: boolean;
  flaming?: boolean;
  missile?: { dmg: number; ap: number; range: number; reload: number; shots: number; ammo: number; bvl: number; bvi: number };
  res: { physical: number; missile: number; magic: number; flame: number; ward: number };
  attrs: string[];
  /** Límite de unidades en campaña (los Regimientos de Renombre son 1) */
  cap?: number;
  /** Solo estas facciones de campaña la pueden tener */
  excl?: string[];
  /** Arte de la carta del juego (archivo en frontend/public/units, sin .png) */
  art?: string;
  /** Descripción corta del juego */
  desc?: string;
  /** Historia de la unidad (texto largo del juego) */
  history?: string;
  /** Puntos fuertes/débiles de la carta del juego (claves de ui_unit_bullet_point_enums) */
  bullets?: string[];
}

export interface UnitsFile {
  source: string;
  faction: string;
  extracted: string;
  units: UnitData[];
}

// ---------- Modelo normalizado ----------

export type StatKey =
  | 'ma' | 'md' | 'armour' | 'charge' | 'ld' | 'dmg' | 'ap' | 'hp' | 'speed'
  | 'bvl' | 'bvi' | 'resPhysical' | 'resMissile' | 'resMagic' | 'resFlame' | 'resWard'
  | 'missileDmg' | 'ammo' | 'reload' | 'range' | 'barrier' | 'shield'
  | 'barrierRate' | 'barrierDelay' | 'barrierHeal';

export type EffectKind = 'battle' | 'campaign' | 'magic' | 'ability' | 'mount' | 'attribute' | 'other';
export type EffectTarget = 'self' | 'army' | 'lord' | 'chars' | 'none';

export interface ParsedEffect {
  key: string;
  text: string;
  /** Efecto de contacto que reciben los enemigos al ser golpeados por las unidades de unitList */
  contact?: ContactEffect;
  /** Penalización (el juego la pinta en rojo) */
  bad?: boolean;
  /** Icono del efecto (public/effects) */
  icon?: string; // texto en español (oficial si hay loc, si no glosario)
  textEn?: string; // texto original del juego (inglés)
  kind: EffectKind;
  target: EffectTarget;
  stat?: StatKey;
  value?: number;
  pct?: boolean; // el valor es porcentaje (multiplica)
  rank7?: boolean; // solo rango 7+
  units?: string[]; // tarjetas (unit card) a las que aplica; vacío = todo el ejército
  attribute?: string;
  forNames?: string[]; // atributo limitado a unidades con estos nombres (p. ej. "Forsaken")
  /** Datos del juego (db.pack): índice de la lista de unidades (claves de unidad) a las que aplica */
  unitList?: number;
  /** El valor ya viene separado por stat (no duplicar "fuerza del arma" en perforante) */
  exact?: boolean;
  /** A quién aplica, en texto ("infantería no demoníaca") */
  scope?: string;
  /** Rango mínimo de la unidad para que aplique */
  rankMin?: number;
  /** Tipo de cambio a una habilidad concreta (bonus_value_id del juego: duración, recarga, coste...) */
  bv?: string;
  /** Habilidad a la que se aplica ese cambio */
  abilityTarget?: string;
  ability?: string;
  /** Tecnologías "a los personajes": solo señores, solo héroes o solo hechiceros */
  who?: 'lord' | 'hero' | 'wizard';
  /** Habilidad que este efecto quita (p. ej. Stand or Die! reemplaza a Rally!) */
  disable?: string;
  action?: boolean;
}

export interface SkillLevel {
  effects: ParsedEffect[];
  abilities: string[];
  requiredRank?: number;
  autoRank?: number;
  mountStats?: CharacterStats;
}

export interface SkillNode {
  key: string;
  /** Rasgo innato de Altos Elfos: Influencia que cuesta reclutar al personaje con él */
  influence?: number;
  skillKey: string;
  name: string;
  nameEn?: string;
  description?: string;
  col: number;
  row: number;
  pointsOnCreation: number;
  background: boolean;
  visible: boolean;
  parentsRequired: string[];
  parentSubset: string[];
  parentSubsetCount: number;
  levels: SkillLevel[];
  isMount: boolean;
  /** Nombre del icono del juego (ui/campaign ui/skills/<icon>.png) */
  icon?: string;
  /** Hechizos: icono de la habilidad de batalla (/abilities/<icon>.png); manda sobre `icon` */
  abilityIcon?: string;
  /** Tipo de habilidad, para el icono de respaldo */
  category?: 'mount' | 'magic' | 'actions' | 'army' | 'combat' | 'campaign';
  /** Habilidad de fondo oculta que siempre está activa (hechizo inicial, acciones de héroe...) */
  autoActive?: boolean;
}

export interface ExclusiveGroup {
  name: string;
  max: number;
  nodes: string[];
}

export interface CharacterSummary {
  key: string;
  name: string;
  nameEn?: string;
  type: 'lord' | 'hero';
  legendary: boolean;
  /** Facción (subcultura) con la que se arma el árbol */
  faction?: string;  /** Solo estas facciones de campaña lo consiguen (héroes legendarios por misión o script) */
  factions?: string[];
  /** Facciones donde lo sustituye un árbol propio de la facción */
  notFactions?: string[];
  /** Arte de su carta (/units/<art>.png) */
  art?: string;
  /** Mujer según el juego (has_female_name) y su grupo de nombres */
  female?: boolean; namesGroup?: string;
  /** Campaña: mantenimiento por turno y coste de reclutamiento (a pie, sin montura) */
  upkeep?: number; rc?: number;
  /** Saberes de magia: icono y nombre de cada pasiva de saber (más de uno = saber combinado) */
  lore?: { icons: string[]; names: string[] };
}

export interface BannerInfo {
  key: string;
  name: string;
  description?: string;
  /** Habilidad del árbol que lo desbloquea (si falta, lo tiene como objeto propio) */
  skill?: string;
  skillName?: string;
  effects: ParsedEffect[];
  /** Lista de unidades que pueden llevarlo (índice en unitLists); sin valor = cualquiera */
  unitList?: number;
  /** Estandarte mágico de botín: puede haber varias copias */
  loot?: boolean;
  /** Cómo se consigue (runas de la forja de los Enanos): «⚒️ Forja rúnica de los Enanos · 300 de Oro del juramento · …» */
  how?: string;
}

export interface CharacterTree extends CharacterSummary {
  rows: SkillNode[][];
  /** Nombre de cada fila (Combate personal, Magia, Bufos al ejército, Campaña...) */
  rowLabels: string[];
  /** Rasgos innatos posibles (el juego asigna uno; los legendarios tienen uno fijo) + ocultos */
  background: SkillNode[];
  defaultInnate: string | null;
  /** Grupos excluyentes presentes en este árbol (claves de nodo) */
  exclusiveGroups: ExclusiveGroup[];
  /** Bloqueos oficiales: nodo -> [habilidad que lo bloquea, nivel] */
  locks: Record<string, { skill: string; level: number }[]>;
  stats: CharacterStats | null;
  /** Objetos propios del legendario (de su misión o exclusivos) */
  items?: ItemInfo[];
  /** En qué es bueno según el juego: puntos fuertes/débiles de su carta y descripción de su unidad */
  role?: { bullets: { name: string; tip?: string; good: boolean }[]; desc?: string };
  /** Historia del personaje (texto largo de su unidad en el juego) */
  history?: string;
  /** Estandartes que desbloquea (con una habilidad o como objeto propio): se le ponen a una unidad o a un personaje */
  banners?: BannerInfo[];
  /** Conjuntos de esos objetos: bonificación extra con todas las piezas */
  itemSets?: { key: string; name: string; items: string[]; effects: ParsedEffect[] }[];
  /** Dones del Príncipe Demonio (Daniel): piezas intercambiables por ranura */
  armory?: ArmoryInfo;
  /** Espacios de hechizo elegibles (Kairos: Fragmentos de hechicería) */
  spellSlots?: SpellSlot[];
  /** Iniciativas del personaje (Senda a la Gloria, Ofrenda a las Fauces, Libros de Nagash...) */
  initiativeSets?: InitiativeSet[];
  /** Unidad del personaje (cuenta para los requisitos de Da Plan) */
  unit?: string;
  /** Acciones de héroe en su ejército que desbloquea su árbol */
  heroActions?: HeroAction[];
}

/** Acción de héroe "Ayudar al ejército" (Formación de asalto, Guardia mortífera, Afilar armas...): da efectos a su ejército */
export interface HeroAction {
  key: string; name: string; icon?: string;
  /** Efectos de habilidad que la desbloquean */
  enable: string[];
  /** Resultados: valor base y efectos (con el valor base) */
  outcomes: { key: string; base: number; effects: ParsedEffect[] }[];
  /** Habilidades que suben el valor: en el nivel lv de la habilidad sk, +v al resultado o */
  buffs?: { sk: string; lv: number; o: string; v: number }[];
}


export interface InitiativeSet {
  key: string; category: string; name: string;
  /** Facción de campaña a la que pertenece (cargos de la corte: Consejo de los Elfos, Congregación de los Antiguos...) */
  faction?: string;
  /** Gloria demoníaca: dios, gloria máxima y línea de umbrales (ofrendas, unidades, dones) como en la pantalla del juego */
  god?: string; top?: number;
  track?: { at: number; kind: string; key: string; n?: string; icon?: string; art?: string }[];
  /** Cuántas se pueden tener activas a la vez (0 = sin límite indicado) */
  max: number;
  /** false = solo informativo (devociones / ascenso a Príncipe Demonio) */
  selectable: boolean;
  items: {
    key: string; name: string; requirement?: string; locked: boolean; effects: ParsedEffect[];
    /** Da Plan: unidades que pide (conjunto y número), imagen de la táctica, nivel y turnos de duración/recarga */
    need?: { s: string; n: number }[]; img?: string; tier?: number; duration?: number; cooldown?: number;
    /** Unidades a las que bonifican sus efectos (para el filtro por unidad) */
    benefits?: string[];
    /** Piezas en filas: fila (objeto, cráneo, provincia...) y etiqueta corta del nivel */
    group?: string; level?: string;
  }[];
  /** Da Plan: conjuntos de unidades que piden las tácticas (nombre, icono y unidades que cuentan) */
  unitSets?: Record<string, { n: string; icon?: string; units: string[] }>;
  /** Mostrar en filas por objeto con un nivel por pieza; nombres de las secciones (tier 1, 2...) */
  rows?: boolean; sections?: string[];
}

export interface SpellSlot {
  key: string; name: string; rarity: string;
  /** Habilidad del árbol que abre el espacio */
  unlockSkill: string; unlockSkillName: string; unlockEffect: string;
  options: { key: string; lore: string; loreKey: string; name: string; effects: ParsedEffect[] }[];
}

export interface ArmoryItem {
  key: string; slot: string; name: string; description?: string;
  /** Dios (khorne, nurgle, slaanesh, tzeentch) o generic */
  god: string; style?: string; cats: string[];
  /** Ranuras que deja vacías (p. ej. brazos con guadaña: sin escudo ni arma de dos manos) */
  blocksSlots: string[];
  effects: ParsedEffect[];
}
export interface ArmoryInfo {
  slots: { key: string; name: string; order: number; mandatory: boolean }[];
  items: ArmoryItem[];
  sets: { key: string; name: string; description?: string; items: string[]; effects: ParsedEffect[] }[];
  /** Equipo inicial (forma base) */
  defaults: string[];
  /** Categoría -> categorías que no se pueden combinar con ella */
  blacklist: Record<string, string[]>;
}

export interface ItemInfo {
  key: string;
  name: string;
  description?: string;
  category: string;
  /** Rango en el que se desbloquea su misión */
  rank?: number;
  questBattle?: boolean;
  /** Cómo se consigue (p. ej. la maquinación del Cambiante que lo da) */
  how?: string;
  effects: ParsedEffect[];
  /** Cuántos personajes distintos pueden llevarlo (1 = solo este) */
  owners?: number;
  /** Objeto de campaña común (botín, seguidor, único del mundo), no propio del personaje */
  generic?: boolean;
  rarity?: 'common' | 'uncommon' | 'rare' | 'unique';
  /** Solo lo tienen estas facciones de campaña (p. ej. la Hueste de los Trillizos) */
  onlyFactions?: string[];
}

export interface AbilityInfo {
  key: string;
  name: string;
  nameEn?: string;
  type?: string;
  duration: number; // -1 = pasiva permanente
  range?: number;
  cooldown?: number;
  mana?: number;
  overcast?: string;
  /** Icono del juego (/abilities/<icon>.png) */
  icon?: string;
  mode: 'self' | 'allies' | 'enemies' | 'none';
  passive: boolean;
  spell?: boolean;
  magicalAttacks: boolean;
  flamingAttacks: boolean;
  stats: { stat: string; how: string; v: number; d: string }[];
  /** Curación sobre uno mismo o aliados: % de la vida por segundo mientras dura */
  heal?: number;
  /** Efecto de contacto que imbuye en los ataques (p. ej. "¡Veneno!") */
  contact?: string;
  /** Efectos que la misma habilidad pone a los enemigos (no se suman a tu ejército) */
  enemyStats?: { stat: string; how: string; v: number; d: string }[];
  attributes: string[];
  /** Restricciones de objetivo del juego: a quién NO afecta (claves de special_ability_invalid_usage_flags) */
  invalidTargets?: string[];
}

// ---------- Peticiones de cálculo ----------

export interface BuildSelection {
  character: string; // clave del personaje (skill node set)
  levels: Record<string, number>; // nodo -> nivel comprado
  mount?: string | null; // nodo de montura elegido
  innate?: string | null; // nodo del rasgo innato elegido (undefined = el de por defecto)
  /** Acción de héroe elegida en su ejército (clave de HeroAction) */
  heroAction?: string | null;
  rank?: number; // rango del personaje (1-50); por defecto 50
  items?: string[]; // objetos equipados (claves de ancillary)
  /** Estandarte que lleva este personaje (clave de ancillary; lo da otro personaje del ejército o él mismo) */
  banner?: string | null;
  /** El Cambiante: forma que adopta con «Horror informe» (clave del árbol de ese señor o héroe legendario) */
  form?: string | null;
}

export interface ArmyUnitSelection {
  card: string; // unit card
  count: number;
  /** Rango de veteranía de la unidad (0-9). Si falta, se usa rank7 (true = 7) por compatibilidad. */
  rank?: number;
  /** Obsoleto: antes era el interruptor "R7+". Se sigue leyendo en ejércitos guardados. */
  rank7?: boolean;
  /** Mejoras de unidad elegidas (claves de unit_purchasable_effects) */
  upgrades?: string[];
  /** Estandarte que lleva (clave de ancillary; lo desbloquea un personaje del ejército) */
  banner?: string | null;
}

/** Rango efectivo de una unidad seleccionada (0-9) */
export function unitRank(sel: ArmyUnitSelection): number {
  const r = sel.rank ?? (sel.rank7 ? 7 : 0);
  return Math.max(0, Math.min(9, Math.round(r)));
}

export interface ComputeRequest {
  lord?: BuildSelection | null;
  heroes?: BuildSelection[];
  units: ArmyUnitSelection[];
  activeAbilities?: string[]; // habilidades activas encendidas (afectan a aliados / a sí mismo)
  techs?: string[]; // tecnologías investigadas (claves de tecnología)
  inAura?: boolean; // las unidades están dentro de las auras (35 m)
  /** Cuánto lleva cargada cada pasiva que se acumula en batalla ("habilidad@personaje" -> 0-100 %; sin valor = 100) */
  abilityScale?: Record<string, number>;
  campaign?: string; // facción de campaña del Caos (solo filtra el roster en la interfaz; se guarda con el build)
}

export interface Contribution {
  source: string; // nombre de la habilidad
  from: string; // personaje
  value: number;
  how: 'add' | 'pct' | 'mult';
  conditional?: string; // 'rango 7+', 'activa', 'aura'
}

export interface StatLine {
  stat: StatKey;
  base: number;
  final: number;
  contributions: Contribution[];
}

export interface ComputedCard {
  /** Efectos de contacto extra de sus golpes (mecánicas), además de los de su arma */
  contactFx?: ContactEffect[];
  id: string; // card o clave de personaje
  /** Regimiento de Renombre */
  ror?: boolean;
  name: string;
  /** Arte de la carta del juego (/units/<art>.png) */
  art?: string;
  kind: 'unit' | 'lord' | 'hero';
  count: number;
  rank?: number; // rango de la unidad (0-9)
  rank7?: boolean;
  caste?: string;
  cost?: number;
  models: number;
  size?: string;
  interval: number;
  splash?: number;
  splashSize?: string;
  /** Proyectil del juego (daño base/perforante, proyectiles por disparo, bonus contra tipo); las stats con bufos van en stats */
  missile?: { dmg: number; ap: number; shots: number; bvl: number; bvi: number };
  magicalAttacks: boolean;
  flamingAttacks: boolean;
  stats: Record<StatKey, StatLine>;
  attributes: { name: string; from?: string }[];
  /** Personajes: nombre sin montura, la montura y si tiene nombre propio (para la crónica) */
  baseName?: string; mountName?: string; mountNamed?: boolean;
  /** Texto del juego sobre el personaje (descripción corta de su unidad) */
  lore?: string;
  notes: string[];
}

export interface DpsTarget {
  id: string;
  name: string;
  models: number;
  hpPerModel: number;
  md: number;
  armour: number;
  isLarge: boolean;
  isInfantry: boolean;
  cost?: number;
  res: { physical: number; magic: number; flame: number; ward: number; missile?: number };
  /** Bloqueo de proyectiles del escudo (%), solo de frente */
  shield?: number;
  size?: string;
  highThreat?: boolean;
}
