import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Search } from 'lucide-react';
import api, { assetUrl } from '../api';

const inr = (n) => Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 });

/**
 * Server-backed product search — returns all matches for the query (not a fixed local slice).
 */
export default function ProductPicker({ onSelect, placeholder = 'Select product to add…' }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const wrapRef = useRef(null);
  const timerRef = useRef(null);

  useEffect(() => {
    const onDoc = (e) => {
      if (!wrapRef.current?.contains(e.target)) setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);

  const load = async (term = '') => {
    setLoading(true);
    try {
      const { data } = await api.get('/products', {
        params: {
          q: term.trim() || undefined,
          limit: 200,
          page: 1,
        },
      });
      setItems(data.items || []);
      setTotal(data.total || 0);
    } catch {
      setItems([]);
      setTotal(0);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!open) return undefined;
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      load(q);
    }, 220);
    return () => clearTimeout(timerRef.current);
  }, [open, q]);

  return (
    <div className="product-picker" ref={wrapRef}>
      <button
        type="button"
        className="product-picker-trigger"
        onClick={() => {
          const next = !open;
          setOpen(next);
          if (next) load(q);
        }}
      >
        <span>{placeholder}</span>
        <ChevronDown size={16} />
      </button>
      {open && (
        <div className="product-picker-menu">
          <div className="product-picker-search">
            <Search size={14} />
            <input
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search name, brand, spec, category…"
            />
          </div>
          <div className="product-picker-list">
            {loading && <div className="product-picker-empty">Searching…</div>}
            {!loading &&
              items.map((p) => (
                <button
                  type="button"
                  key={p._id}
                  className="product-picker-item"
                  onClick={() => {
                    onSelect?.(p);
                    setOpen(false);
                    setQ('');
                  }}
                >
                  {p.image ? (
                    <img src={assetUrl(p.image)} alt="" />
                  ) : (
                    <div className="product-picker-ph">OI</div>
                  )}
                  <div className="product-picker-meta">
                    <strong>{p.name}</strong>
                    <span>
                      ₹ {inr(p.rate)} · {p.category?.name || 'Uncategorized'}
                      {p.brand ? ` · ${p.brand}` : ''}
                    </span>
                  </div>
                </button>
              ))}
            {!loading && !items.length && (
              <div className="product-picker-empty">No products found</div>
            )}
          </div>
          {!loading && total > items.length && (
            <div className="product-picker-foot">
              Showing {items.length} of {total} — refine search to narrow
            </div>
          )}
          {!loading && total > 0 && total <= items.length && (
            <div className="product-picker-foot">{total} product{total === 1 ? '' : 's'}</div>
          )}
        </div>
      )}
    </div>
  );
}
