import { useEffect, useMemo, useRef, useState } from 'react';
import { computeOffer, fmt, resizeImage, PRESETS, buildPresetFiles } from './offer.js';

const CAT = { cosmetic: ['#e0a100', 'Cosmetic'], functional_risk: ['#d6336c', 'Functional risk'], missing_item: ['#2b7de9', 'Missing item'], model_mismatch: ['#7c3aed', 'Model mismatch'] };
const api = async (url, opts) => {
  const r = await fetch(url, opts);
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `Request failed (${r.status})`);
  return r.status === 204 ? null : r.json();
};

export default function App() {
  const [files, setFiles] = useState([]);
  const [form, setForm] = useState({ title: '', askingPrice: '', currency: '₹', description: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [current, setCurrent] = useState(null);
  const [history, setHistory] = useState([]);
  const [histError, setHistError] = useState('');
  const [active, setActive] = useState(new Set());
  const [imgIdx, setImgIdx] = useState(0);
  const [focusId, setFocusId] = useState(null);
  const [copied, setCopied] = useState(false);
  const fileRef = useRef();

  const loadHistory = () => api('/api/inspections').then((h) => { setHistory(h); setHistError(''); }).catch((e) => setHistError(e.message));
  useEffect(() => { loadHistory(); }, []);

  const open = (insp) => { setCurrent(insp); setActive(new Set(insp.analysis.findings.map((f) => f.id))); setImgIdx(0); setFocusId(null); };

  async function addFiles(list) {
    const picked = [...list].filter((f) => ['image/jpeg', 'image/png', 'image/webp'].includes(f.type)).slice(0, 4 - files.length);
    const resized = await Promise.all(picked.map((f) => resizeImage(f)));
    setFiles((p) => [...p, ...resized].slice(0, 4));
  }
  async function submit(overrideFiles, overrideForm) {
    const fs = overrideFiles || files, f = overrideForm || form;
    setError('');
    if (!fs.length) return setError('Add at least one photo.');
    setBusy(true);
    try {
      const fd = new FormData();
      fs.forEach((x) => fd.append('images', x));
      Object.entries(f).forEach(([k, v]) => fd.append(k, v));
      const saved = await api('/api/inspections', { method: 'POST', body: fd });
      open(saved); loadHistory();
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  async function usePreset(p) {
    const fs = await buildPresetFiles(p);
    const f = { title: p.title, askingPrice: p.askingPrice, currency: p.currency, description: p.description };
    setFiles(fs); setForm(f); submit(fs, f);
  }
  async function openSaved(id) { try { open(await api(`/api/inspections/${id}`)); } catch (e) { setError(e.message); } }
  async function remove(id) {
    try { await api(`/api/inspections/${id}`, { method: 'DELETE' }); if (current?.id === id) setCurrent(null); loadHistory(); } catch (e) { setError(e.message); }
  }

  const previews = useMemo(() => files.map((f) => URL.createObjectURL(f)), [files]);
  const findings = current?.analysis.findings || [];
  const offer = current ? computeOffer(current.askingPrice, findings, active) : null;
  const toggle = (id) => setActive((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const copyQs = async () => {
    await navigator.clipboard.writeText(current.analysis.sellerQuestions.map((q, i) => `${i + 1}. ${q}`).join('\n'));
    setCopied(true); setTimeout(() => setCopied(false), 1500);
  };
  const item = current?.analysis.identifiedItem;

  return (
    <div className="app">
      <header><h1>Listing Flaw &amp; Fair-Offer Inspector</h1><p>Check a secondhand listing's photos, then go in with a number you can defend.</p></header>

      <section className="panel form">
        <h2>New inspection</h2>
        <div className={'drop' + (files.length >= 4 ? ' full' : '')} onClick={() => fileRef.current.click()}
          onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); addFiles(e.dataTransfer.files); }}>
          Drop 1–4 photos here or click to choose
          <input ref={fileRef} hidden type="file" multiple accept="image/jpeg,image/png,image/webp" onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} />
        </div>
        <div className="thumbs">{previews.map((src, i) => (
          <div key={src} className="thumb"><img src={src} alt={`Photo ${i + 1}`} />
            <button aria-label="Remove photo" onClick={() => setFiles(files.filter((_, j) => j !== i))}>×</button></div>))}</div>
        <label>Listing title<input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></label>
        <div className="row">
          <label>Asking price<input type="number" min="1" value={form.askingPrice} onChange={(e) => setForm({ ...form, askingPrice: e.target.value })} /></label>
          <label>Currency<select value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value })}><option>₹</option><option>$</option><option>€</option></select></label>
        </div>
        <label>Seller description<textarea rows="4" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></label>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="row">
          <button className="primary" disabled={busy} onClick={() => submit()}>{busy ? 'Inspecting… this can take a minute' : 'Inspect listing'}</button>
        </div>
        <div className="presets">Try a sample: {PRESETS.map((p) => <button key={p.name} className="ghost" disabled={busy} onClick={() => usePreset(p)}>{p.name}</button>)}</div>
      </section>

      <section className="panel viewer">
        {!current ? <p className="empty">{busy ? 'Looking over your photos…' : 'Run an inspection or open a saved one to see flaws pinned on the photos.'}</p> : (<>
          <div className="item">
            <strong>{item.visuallyVerifiedModel}</strong> <span className={'badge ' + item.modelMatchConfidence}>{item.modelMatchConfidence === 'high' ? 'Model matches listing' : item.modelMatchConfidence === 'mismatch' ? 'Model mismatch' : 'Model uncertain'}</span>
            {item.mismatchNote && <p className="note">{item.mismatchNote}</p>}
          </div>
          <div className="canvas">
            <img src={current.images[imgIdx]} alt={`Listing photo ${imgIdx + 1}`} />
            {findings.map((f, i) => f.imageIndex === imgIdx && (
              <button key={f.id} className={'box' + (focusId === f.id ? ' focus' : '') + (active.has(f.id) ? '' : ' off')}
                style={{ '--c': CAT[f.category][0], top: `${f.box2d[0] / 10}%`, left: `${f.box2d[1] / 10}%`, width: `${(f.box2d[3] - f.box2d[1]) / 10}%`, height: `${(f.box2d[2] - f.box2d[0]) / 10}%` }}
                onMouseEnter={() => setFocusId(f.id)} onMouseLeave={() => setFocusId(null)} onClick={() => setFocusId(f.id)} title={f.label}><span>{findings.indexOf(f) + 1}</span></button>))}
          </div>
          <div className="tabs">{current.images.map((s, i) => <button key={i} className={i === imgIdx ? 'sel' : ''} onClick={() => setImgIdx(i)}><img src={s} alt={`Photo ${i + 1}`} /></button>)}</div>

          <h2>Flaws found</h2>
          {!findings.length && <p className="empty">No visible flaws were found in these photos.</p>}
          <ul className="findings">{findings.map((f, i) => (
            <li key={f.id} className={focusId === f.id ? 'focus' : ''} onMouseEnter={() => { setFocusId(f.id); setImgIdx(f.imageIndex); }} onMouseLeave={() => setFocusId(null)}>
              <label><input type="checkbox" checked={active.has(f.id)} onChange={() => toggle(f.id)} />
                <span className="dot" style={{ background: CAT[f.category][0] }} /><b>{i + 1}. {f.label}</b> <em>{CAT[f.category][1]} · −{f.suggestedDeductionPct}%</em></label>
              <p>{f.detail}</p></li>))}</ul>

          <div className="offer">
            <div><span>Opening offer</span><strong>{fmt(current.currency, offer.openingOffer)}</strong></div>
            <div><span>Fair ceiling</span><strong>{fmt(current.currency, offer.fairCeiling)}</strong></div>
            <p>Asking {fmt(current.currency, current.askingPrice)} less {offer.totalPct}% (7% negotiation room plus checked flaws, capped at 50%).</p>
          </div>
          {current.analysis.missingAccessories.length > 0 && <p><b>Possibly missing:</b> {current.analysis.missingAccessories.join(', ')}</p>}
          <button className="primary" disabled={!current.analysis.sellerQuestions.length} onClick={copyQs}>{copied ? 'Copied' : 'Copy seller questions'}</button>
        </>)}
      </section>

      <aside className="panel history">
        <h2>Saved inspections</h2>
        {histError && <p className="error">{histError}</p>}
        {!history.length && !histError && <p className="empty">Nothing saved yet.</p>}
        <div className="strip">{history.map((h) => (
          <div key={h.id} className={'card' + (current?.id === h.id ? ' sel' : '')}>
            <button onClick={() => openSaved(h.id)}><img src={h.thumb} alt="" /><b>{h.title}</b><span>{fmt(h.currency, h.askingPrice)} · {h.findings} flaws</span></button>
            <button className="x" aria-label={`Delete ${h.title}`} onClick={() => remove(h.id)}>×</button></div>))}</div>
      </aside>
    </div>
  );
}
