import { useCallback, useEffect, useRef, useState } from 'react';
import { Download, ScanText, X } from 'lucide-react';
import { extractImageText, installOcr, listOcrLanguages, ocrDownloadSize, removeOcr, type OcrImage, type OcrLanguage } from '../lib/ocr';
import { isTauri } from '../lib/platform';
import { useSettings } from '../state/settings';
import { useStore } from '../state/store';
import { useUi } from './uiStore';

function useOcrLanguages() {
  const [languages, setLanguages] = useState<OcrLanguage[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    void listOcrLanguages().then(
      (available) => { if (active) setLanguages(available); },
      (reason) => { if (active) setError(String(reason)); },
    );
    return () => { active = false; };
  }, []);
  return { languages, setLanguages, error, setError };
}

function LanguagePicker({ languages, value, disabled, onChange }: {
  languages: OcrLanguage[];
  value: string;
  disabled: boolean;
  onChange: (code: string) => void;
}) {
  return (
    <select aria-label="OCR language" value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)}>
      {languages.map(({ code, name, installed }) => (
        <option key={code} value={code}>{name}{installed ? ' (installed)' : ''}</option>
      ))}
    </select>
  );
}

export function OcrSettings() {
  if (!isTauri) return null;
  return <DesktopOcrSettings />;
}

function DesktopOcrSettings() {
  const { languages, setLanguages, error, setError } = useOcrLanguages();
  const code = useSettings((s) => s.ocrLanguage);
  const selected = languages?.find((language) => language.code === code) ?? languages?.[0];
  const [busy, setBusy] = useState(false);

  const update = async (language: OcrLanguage) => {
    setBusy(true);
    setError(null);
    try {
      setLanguages(await (language.installed ? removeOcr(language.code) : installOcr(language.code)));
    } catch (reason) {
      setError(String(reason));
      void listOcrLanguages().then(setLanguages).catch(() => {});
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="sheet-label">Text recognition (OCR)</div>
      <p className="setting-hint">Install a language to extract text from images. Scratch runs OCR on this PC when you ask.</p>
      {selected && languages && (
        <>
          <div className="setting-row">
            <span>OCR language</span>
            <LanguagePicker languages={languages} value={selected.code} disabled={busy} onChange={(ocrLanguage) => useSettings.getState().set({ ocrLanguage })} />
          </div>
          <div className="setting-row">
            <span>{selected.installed ? 'Available offline' : `${ocrDownloadSize(selected.downloadBytes)} download`}</span>
            <button className="btn small" disabled={busy} onClick={() => void update(selected)}>
              {!selected.installed && <Download size={14} />} {busy ? 'Working…' : selected.installed ? 'Remove language' : 'Install OCR'}
            </button>
          </div>
        </>
      )}
      {!languages && !error && <p className="setting-hint" role="status">Checking installed languages…</p>}
      {error && <p className="import-error" role="alert">{error}</p>}
    </>
  );
}

export function OcrDialog() {
  const source = useUi((s) => s.ocrImage);
  return source ? <OcrForm key={`${source.libraryId}/${source.file}`} source={source} /> : null;
}

function OcrForm({ source }: { source: OcrImage }) {
  const { languages, setLanguages, error, setError } = useOcrLanguages();
  const [code, setCode] = useState(useSettings.getState().ocrLanguage);
  const selected = languages?.find((language) => language.code === code) ?? languages?.[0];
  const [busy, setBusy] = useState<'install' | 'scan' | null>(null);
  const [text, setText] = useState<string | null>(null);
  const operation = useRef<AbortController | null>(null);
  const checkedInitialLanguage = useRef(false);
  useEffect(() => () => operation.current?.abort(), []);

  const close = () => {
    operation.current?.abort();
    useUi.getState().setOcrImage(null);
  };

  const scan = useCallback(async (language: OcrLanguage) => {
    if (operation.current) return;
    const controller = new AbortController();
    operation.current = controller;
    setError(null);
    setText(null);
    try {
      if (!language.installed) {
        setBusy('install');
        const installed = await installOcr(language.code);
        controller.signal.throwIfAborted();
        setLanguages(installed);
      }
      setBusy('scan');
      setText(await extractImageText(source, language.code, controller.signal));
    } catch (reason) {
      if (!controller.signal.aborted) setError(String(reason));
    } finally {
      operation.current = null;
      if (!controller.signal.aborted) setBusy(null);
    }
  }, [source, setError, setLanguages]);

  useEffect(() => {
    if (!selected || checkedInitialLanguage.current) return;
    checkedInitialLanguage.current = true;
    if (selected.installed) void scan(selected);
  }, [selected, scan]);

  return (
    <div className="overlay" onMouseDown={close}>
      <div className="modal small ocr-dialog" role="dialog" aria-modal="true" aria-label="Extract text from image"
        onMouseDown={(event) => event.stopPropagation()} onKeyDown={(event) => event.key === 'Escape' && close()}>
        <div className="drawer-head">
          <h2><ScanText size={17} className="head-icon" /> Extract text from image</h2>
          <button className="icon-btn" aria-label="Close" autoFocus onClick={close}><X size={16} /></button>
        </div>
        <div className="form">
          {selected && languages && (
            <label>
              <span>Image language</span>
              <LanguagePicker languages={languages} value={selected.code} disabled={!!busy} onChange={(value) => {
                setCode(value);
                setText(null);
                setError(null);
              }} />
            </label>
          )}
          {selected && !selected.installed && !busy && <p className="setting-hint">Install {selected.name} to scan this image offline. {ocrDownloadSize(selected.downloadBytes)} download.</p>}
          {busy && <p className="setting-hint" role="status">{busy === 'install' ? 'Downloading OCR…' : 'Extracting text…'}</p>}
          {!languages && !error && <p className="setting-hint" role="status">Checking installed languages…</p>}
          {error && <p className="import-error" role="alert">{error}</p>}
          {text && <textarea className="ocr-result" aria-label="Extracted text" readOnly rows={8} value={text} />}
          {text === '' && <p className="setting-hint" role="status">No text found in this image.</p>}
        </div>
        <div className="modal-actions">
          {text && (
            <button className="btn primary" onClick={() => void navigator.clipboard.writeText(text).then(
              () => useStore.getState().showToast('Extracted text copied'),
              () => setError('Could not copy. You can select and copy the text above.'),
            )}>Copy text</button>
          )}
          {selected && !text && (
            <button className="btn primary" disabled={!!busy} onClick={() => void scan(selected)}>
              {selected.installed ? 'Extract text' : 'Install and extract'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
