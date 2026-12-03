import { useEffect, useState } from 'react';
import { api } from '../api';
import type { CharacterTree } from '../types';

type Legend = Awaited<ReturnType<typeof api.legendaries>>[number];
let cache: Promise<Legend[]> | null = null;

/**
 * «Horror informe» del Cambiante: la forma de señor o héroe legendario que adopta en batalla.
 * Con una forma elegida, sus stats son los de ese personaje (más lo que le da su propio árbol), y cuentan sus
 * habilidades «mientras está transformado». Las activables de la forma piden «Broma candente»; sus hechizos, «Mil caras».
 */
export function FormPick({ value, onChange }: { tree?: CharacterTree; value: string | null; onChange: (form: string | null) => void }) {
  const [list, setList] = useState<Legend[]>([]);
  useEffect(() => { (cache ??= api.legendaries()).then(setList).catch(() => setList([])); }, []);
  return (
    <label title="En campaña desbloqueas formas al vencer en batalla a señores y héroes, cuando se unen a la facción donde está infiltrado o con alianzas. Activables de la forma: «Broma candente». Hechizos de la forma: «Mil caras».">
      Forma (Horror informe):{' '}
      <select value={value ?? ''} onChange={(e) => onChange(e.target.value || null)}>
        <option value="">El Cambiante (sin transformar)</option>
        {(['lord', 'hero'] as const).map((t) => (
          <optgroup key={t} label={t === 'lord' ? 'Señores legendarios' : 'Héroes legendarios'}>
            {list.filter((x) => x.type === t).map((x) => <option key={x.key} value={x.key}>{x.name}</option>)}
          </optgroup>
        ))}
      </select>
    </label>
  );
}
