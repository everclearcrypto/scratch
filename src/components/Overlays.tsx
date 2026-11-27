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

/** Single text field dialog (naming a library, etc.). */
export function PromptDialog() {
  const req = useUi((s) => s.prompt);
  const close = () => useUi.getState().askText(null);
  if (!req) return null;
  return (
    <div className="overlay" onMouseDown={close}>
      <form
        className="modal small confirm"
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.key === 'Escape' && close()}
        onSubmit={(e) => {
          e.preventDefault();
          const v = String(new FormData(e.currentTarget).get('value') ?? '').trim();
          if (!v && !req.allowEmpty) return;
          close();
          req.onSubmit(v);
        }}
      >
        <div className="drawer-head">
          <h2>{req.title}</h2>
        </div>
        <div className="form">
          <label>
            <span>{req.label}</span>
            <input name="value" autoFocus onFocus={(e) => e.currentTarget.select()} defaultValue={req.initial ?? ''} />
          </label>
        </div>
        <div className="modal-actions">
          <button type="button" className="btn" onClick={close}>
            Cancel
          </button>
          <button type="submit" className="btn primary">
            {req.confirmLabel}
          </button>
        </div>
      </form>
    </div>
  );
}
