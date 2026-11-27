import { useEffect } from 'react';
import { X } from 'lucide-react';
import { useUi } from './uiStore';

/** Generic confirmation for anything that changes a note in a big way. */
export function ConfirmDialog() {
  const req = useUi((s) => s.confirm);
  const ask = useUi((s) => s.ask);
  useEffect(() => {
    if (!req) return;
    const key = (e: KeyboardEvent) => e.key === 'Escape' && ask(null);
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [req, ask]);
  if (!req) return null;
  return (
    <div className="overlay" onMouseDown={() => ask(null)}>
      <div className="modal small confirm" onMouseDown={(e) => e.stopPropagation()} role="alertdialog" aria-label={req.title}>
        <div className="drawer-head">
          <h2>{req.title}</h2>
          <button className="icon-btn" onClick={() => ask(null)} aria-label="Close">
            <X size={16} />
          </button>
        </div>
        <p className="confirm-body">{req.body}</p>
        <div className="modal-actions">
          <button
            className="btn"
            onClick={() => {
              ask(null);
              req.onCancel?.();
            }}
          >
            {req.cancelLabel ?? 'Cancel'}
          </button>
          <button
            className={`btn ${req.danger ? 'danger' : 'primary'}`}
            autoFocus
            onClick={() => {
              ask(null);
              req.onConfirm();
            }}
          >
            {req.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Full-size image viewer. Click or Esc to close. */
export function Lightbox() {
  const src = useUi((s) => s.lightbox);
  const close = () => useUi.getState().setLightbox(null);
  useEffect(() => {
    if (!src) return;
    const key = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [src]);
  if (!src) return null;
  return (
    <div className="overlay lightbox" onMouseDown={close}>
      <img src={src} alt="" />
      <button className="icon-btn lightbox-close" aria-label="Close">
        <X size={18} />
      </button>
    </div>
  );
}
