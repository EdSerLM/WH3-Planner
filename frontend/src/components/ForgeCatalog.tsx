import { useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import type { CharacterTree, ItemInfo } from '../types';
import { norm } from '../text';

const CAT: [string, string][] = [
  ['weapon', 'Armas'], ['armour', 'Armaduras'], ['talisman', 'Talismanes'], ['enchanted_item', 'Objetos hechizados'], ['arcane_item', 'Objetos arcanos y runas personales'],
];
const RARITY: Record<string, string> = { common: 'común', uncommon: 'poco común', rare: 'raro', unique: 'único' };
/** «⚒️ Forja rúnica de los Enanos · 300 de Oro del juramento · se fabrica una sola vez» → coste y si es único */
const costOf = (how?: string) => Number(/(\d[\d,.]*) de Oro/.exec(how ?? '')?.[1]?.replace(/[,.]/g, '') ?? 0);
const onlyOnce = (how?: string) => /una sola vez/.test(how ?? '');
const thorek = (how?: string) => /Thorek/.test(how ?? '');

type Row = { key: string; name: string; group: string; cost: number; once: boolean; thorek: boolean; effects: string[]; extra?: string };

/**
 * Forja rúnica de los Enanos como catálogo: todo lo que se fabrica con Oro del juramento, por tipo, con coste y efectos.
 * Los objetos se equipan en la ventana de objetos del personaje y las runas de estandarte en la unidad (pestaña Ejército).
 */
export function ForgeCatalog({ tree, faction, campaign }: { tree: CharacterTree; faction: string; campaign?: string }) {
  const [banners, setBanners] = useState<Awaited<ReturnType<typeof api.lootBanners>>>([]);
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<'cost' | 'name'>('cost');
  useEffect(() => { api.lootBanners(faction, campaign).then(setBanners).catch(() => setBanners([])); }, [faction, campaign]);

  const rows = useMemo(() => {
    const items: Row[] = (tree.items ?? []).filter((i: ItemInfo) => i.how?.startsWith('⚒️')).map((i) => ({
      key: i.key, name: i.name, group: CAT.find(([c]) => c === i.category)?.[1] ?? 'Otros', cost: costOf(i.how), once: onlyOnce(i.how), thorek: thorek(i.how),
      effects: i.effects.map((e) => e.text).filter(Boolean), extra: i.rarity ? RARITY[i.rarity] : undefined,
    }));
    const runes: Row[] = banners.filter((b) => b.how?.startsWith('⚒️')).map((b) => ({
      key: b.key, name: b.name, group: /engineering/.test(b.key) ? 'Runas de ingeniería (máquinas de guerra)' : 'Runas de estandarte (unidades)',
      cost: costOf(b.how), once: onlyOnce(b.how), thorek: thorek(b.how), effects: b.effects.map((e) => e.text).filter(Boolean),
    }));
    const t = norm(q.trim());
    return [...items, ...runes].filter((r) => !t || norm(r.name).includes(t) || r.effects.some((e) => norm(e).includes(t)));
  }, [tree, banners, q]);

  const ORDER = [...CAT.map(([, l]) => l), 'Runas de estandarte (unidades)', 'Runas de ingeniería (máquinas de guerra)', 'Otros'];
  const groups = [...new Set(rows.map((r) => r.group))].sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));
  if (!rows.length && !q) return null;
  return (
    <div className="forge-catalog">
      <h3>⚒️ Forja rúnica</h3>
      <p className="small muted">
        Todo lo que tu facción puede forjar con Oro del juramento. Los objetos se equipan en «Elegir objetos…» del personaje;
        las runas de estandarte e ingeniería, en el estandarte de cada unidad (pestaña Ejército). «Una vez» = se forja una sola vez en la campaña.
      </p>
      <div className="items-search">
        <input value={q} placeholder="Buscar por nombre o efecto (p. ej. armadura, runa de fuego)" onChange={(e) => setQ(e.target.value)} />
        <select value={sort} onChange={(e) => setSort(e.target.value as 'cost' | 'name')}>
          <option value="cost">Por coste</option>
          <option value="name">Por nombre</option>
        </select>
      </div>
      {groups.map((g) => {
        const list = rows.filter((r) => r.group === g).sort((a, b) => (sort === 'cost' ? a.cost - b.cost : 0) || a.name.localeCompare(b.name, 'es'));
        return (
          <div key={g} className="forge-group">
            <div className="trait-group-head">{g} <span className="muted small">({list.length})</span></div>
            <div className="forge-list">
              {list.map((r) => (
                <div key={r.key} className="forge-card">
                  <div className="forge-head">
                    <b>{r.name}</b>
                    <span className="forge-cost" title="Oro del juramento">🪙 {r.cost}</span>
                  </div>
                  <div className="small muted">
                    {[r.extra, r.once ? 'una vez' : '', r.thorek ? 'solo Thorek' : ''].filter(Boolean).join(' · ')}
                  </div>
                  <ul className="small">{r.effects.map((e, i) => <li key={i}>{e}</li>)}</ul>
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}
