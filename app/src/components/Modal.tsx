'use client';

import { ReactNode, useEffect } from 'react';
import { X } from 'lucide-react';

/** Modal shell: title bar, close button, Escape and click outside to close. */
export default function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="modal-backdrop z-50" onClick={onClose}>
      <div className="modal-panel w-full max-w-md" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-line px-5 py-4">
          <h2 className="text-lg font-semibold text-fg">{title}</h2>
          <button onClick={onClose} className="btn-icon h-10 w-10 sm:h-8 sm:w-8" aria-label="Fermer"><X className="h-4 w-4" /></button>
        </div>
        {children}
      </div>
    </div>
  );
}
