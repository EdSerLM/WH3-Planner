import { useEffect, type ReactNode } from 'react';

/** Ventana encima de la página (se cierra con Esc, con ✕ o haciendo clic fuera) */
export function Modal({ title, onClose, head, children, wide }: { title: ReactNode; onClose: () => void; head?: ReactNode; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="roster-modal" onClick={onClose}>
      <div className={'roster-box pick-box' + (wide ? ' wide' : '')} onClick={(e) => e.stopPropagation()}>
        <div className="roster-box-head">
          <h3>{title}</h3>
          {head}
          <button className="ghost" onClick={onClose} title="Cerrar (Esc)">✕ Listo</button>
        </div>
        <div className="pick-body">{children}</div>
      </div>
    </div>
  );
}
