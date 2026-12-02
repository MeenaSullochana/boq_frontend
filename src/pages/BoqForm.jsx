import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { Plus, Trash2 } from 'lucide-react';
import api, { assetUrl } from '../api';
import { useAuth } from '../context/AuthContext';
import ProductPicker from '../components/ProductPicker';
import {
  FORMULA_OPTIONS,
  FORMULA_TYPES,
  calcLineItem,
  cleanSpecification,
  formulaNeedsDims,
  isAreaFormula,
  isHeaderItem,
  quantityFromSavedItem,
  resolveFormulaType,
  resolveProductBoqInfo,
} from '../utils/boqFormula';

function catLabel(cat) {
  if (!cat) return '';
  return cat.name || '';
}

const inr = (n) => Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 });

const blankDeduction = () => ({
  label: 'Door deduction',
  nos: -1,
  width: '',
  height: '',
  depth: '',
  qty: 0,
});

const blankItem = (overrides = {}) => ({
  product: '',
  categoryId: '',
  categoryLabel: '',
  specification: '',
  brand: '',
  image: '',
  unit: 'Nos',
  formulaType: FORMULA_TYPES.NONE,
  width: '',
  height: '',
  depth: '',
  nos: 1,
  quantity: 1,
  grossQty: 0,
  deductions: [],
  qty: 1,
  rate: 0,
  amount: 0,
  remarks: '',
  rowType: 'item',
  isSectionHeader: false,
  ...overrides,
});

function applyCalc(item) {
  if (isHeaderItem(item)) {
    return {
      ...item,
      rate: 0,
      amount: 0,
      qty: 0,
      nos: 1,
      isSectionHeader: true,
    };
  }
  const calc = calcLineItem(item);
  return {
    ...item,
    rowType: 'item',
    isSectionHeader: false,
    formulaType: calc.formulaType,
    nos: 1,
    quantity: calc.quantity,
    formulaArea: calc.formulaArea,
    grossQty: calc.grossQty,
    deductions: calc.deductions,
    deductTotal: calc.deductTotal,
    qty: calc.qty,
    rate: calc.rate,
    amount: calc.amount,
  };
}

export default function BoqForm() {
  const { id } = useParams();
  const isEdit = Boolean(id);
  const { isAdmin } = useAuth();
  const navigate = useNavigate();

  const [categories, setCategories] = useState([]);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({
    title: 'FESTON INTERIOR WORKS COSTING',
    clientName: '',
    location: '',
    kindAttn: '',
    billDate: new Date().toISOString().slice(0, 10),
    discount: 0,
    applyGst: false,
    gstPercent: 18,
    items: [blankItem()],
  });

  useEffect(() => {
    if (isEdit && !isAdmin) {
      toast.error('Staff cannot edit BOQ');
      navigate('/boq');
      return;
    }
    (async () => {
      try {
        const { data: cats } = await api.get('/categories', { params: { type: 'category' } });
        setCategories(cats);
        if (isEdit) {
          const { data } = await api.get(`/boq/${id}`);
          setForm({
            title: data.title,
            clientName: data.clientName,
            location: data.location || '',
            kindAttn: data.kindAttn || '',
            billDate: data.billDate ? data.billDate.slice(0, 10) : '',
            discount: data.discount || 0,
            applyGst: data.applyGst === true || data.gstExtra === true,
            gstPercent: data.gstPercent || 18,
            items: data.items?.length
              ? data.items.map((i) => {
                  const rowType =
                    i.rowType ||
                    (i.isSectionHeader ? 'heading' : 'item');
                  const base = {
                    ...blankItem(),
                    ...i,
                    product: i.product || '',
                    categoryId: i.categoryId || '',
                    image: i.image || '',
                    width: i.width || '',
                    height: i.height || '',
                    depth: i.depth || '',
                    formulaType: i.formulaType || FORMULA_TYPES.NONE,
                    quantity: quantityFromSavedItem(i),
                    nos: 1,
                    remarks: i.remarks || '',
                    rowType,
                    isSectionHeader: rowType === 'heading' || rowType === 'subheading',
                    specification: cleanSpecification(i.specification || ''),
                    deductions: (i.deductions || []).map((d) => ({
                      label: d.label || 'Deduction',
                      nos: d.nos ?? -1,
                      width: d.width || '',
                      height: d.height || '',
                      depth: d.depth || '',
                      qty: d.qty || 0,
                    })),
                  };
                  return applyCalc(base);
                })
              : [blankItem()],
          });
        }
      } catch (err) {
        toast.error(err.response?.data?.message || 'Failed to load');
      }
    })();
  }, [id]);

  const subtotal = useMemo(
    () =>
      form.items
        .filter((i) => !isHeaderItem(i))
        .reduce((s, i) => s + Number(i.amount || 0), 0),
    [form.items]
  );
  const total = Math.max(0, subtotal - Number(form.discount || 0));
  const gstAmount = form.applyGst ? (total * Number(form.gstPercent || 18)) / 100 : 0;
  const grandTotal = total + gstAmount;

  const updateItem = (idx, patch) => {
    setForm((prev) => {
      const items = [...prev.items];
      let next = { ...items[idx], ...patch };

      if (!isHeaderItem(next)) {
        if (patch.categoryId !== undefined) {
          const cat = categories.find((c) => c._id === patch.categoryId);
          next.categoryLabel = catLabel(cat);
          next.formulaType = resolveFormulaType(next, cat);
          if (isAreaFormula(cat?.formulaType)) {
            next.unit = next.unit === 'Nos' || next.unit === 'Rft' || next.unit === 'Lumpsum' ? 'Sft' : next.unit;
          }
        }
        if (patch.unit !== undefined) {
          const u = String(patch.unit).toLowerCase();
          if ((u === 'sft' || u === 'sqm') && next.formulaType === FORMULA_TYPES.NONE) {
            next.formulaType = FORMULA_TYPES.W_H;
          }
          if (u === 'nos' || u === 'rft' || u === 'lumpsum') {
            if (patch.formulaType === undefined) next.formulaType = FORMULA_TYPES.NONE;
          }
        }

        if (patch.formulaType === FORMULA_TYPES.NONE) {
          next.width = '';
          next.height = '';
          next.depth = '';
          next.deductions = [];
        }

        if (patch.specification !== undefined) {
          next.specification = cleanSpecification(patch.specification);
        }

        next = applyCalc(next);
      }

      items[idx] = next;
      return { ...prev, items };
    });
  };

  const addDeduction = (idx) => {
    setForm((prev) => {
      const items = [...prev.items];
      const item = items[idx];
      if (!formulaNeedsDims(item.formulaType)) return prev;
      const deductions = [...(item.deductions || []), blankDeduction()];
      items[idx] = applyCalc({ ...item, deductions });
      return { ...prev, items };
    });
  };

  const updateDeduction = (itemIdx, dedIdx, patch) => {
    setForm((prev) => {
      const items = [...prev.items];
      const item = items[itemIdx];
      const deductions = [...(item.deductions || [])];
      deductions[dedIdx] = { ...deductions[dedIdx], ...patch };
      items[itemIdx] = applyCalc({ ...item, deductions });
      return { ...prev, items };
    });
  };

  const removeDeduction = (itemIdx, dedIdx) => {
    setForm((prev) => {
      const items = [...prev.items];
      const item = items[itemIdx];
      const deductions = (item.deductions || []).filter((_, i) => i !== dedIdx);
      items[itemIdx] = applyCalc({ ...item, deductions });
      return { ...prev, items };
    });
  };

  const addProductLine = (p) => {
    if (!p?._id) return;
    const cat =
      categories.find((c) => c._id === (p.category?._id || p.category)) || p.category || null;
    const label = catLabel(cat);
    const { unit, formulaType } = resolveProductBoqInfo(p, cat);
    const base = applyCalc({
      ...blankItem(),
      product: p._id,
      categoryId: cat?._id || '',
      categoryLabel: label,
      specification: cleanSpecification(p.specification || p.name || ''),
      brand: p.brand || '',
      image: p.image || '',
      unit,
      formulaType,
      rate: p.rate || 0,
      quantity: 1,
      nos: 1,
      remarks: '',
    });

    setForm((prev) => {
      const cleaned = prev.items.filter((i) => i.specification || isHeaderItem(i) || i.image);
      const nextItems = [...cleaned, base];
      return { ...prev, items: nextItems.length ? nextItems : [base] };
    });
  };

  const addHeading = (level = 'heading') => {
    const isSub = level === 'subheading';
    setForm((prev) => ({
      ...prev,
      items: [
        ...prev.items,
        blankItem({
          rowType: isSub ? 'subheading' : 'heading',
          isSectionHeader: true,
          specification: isSub ? 'Sub heading' : 'Heading',
          categoryLabel: isSub ? 'Sub heading' : 'Heading',
        }),
      ],
    }));
  };

  const removeItem = (idx) => {
    setForm((prev) => ({
      ...prev,
      items: prev.items.length === 1 ? [blankItem()] : prev.items.filter((_, i) => i !== idx),
    }));
  };

  const save = async (e) => {
    e.preventDefault();
    if (!form.clientName) return toast.error('Client name required');

    for (const i of form.items) {
      if (isHeaderItem(i) || !i.specification) continue;
      if (i.formulaType === FORMULA_TYPES.W_H) {
        if (!(Number(i.width) > 0) || !(Number(i.height) > 0)) {
          return toast.error(`Enter Width & Height for: ${i.specification.slice(0, 40)}`);
        }
      }
      if (i.formulaType === FORMULA_TYPES.W_D) {
        if (!(Number(i.width) > 0) || !(Number(i.depth) > 0)) {
          return toast.error(`Enter Width & Depth for: ${i.specification.slice(0, 40)}`);
        }
      }
      if (i.formulaType === FORMULA_TYPES.W_H_D) {
        if (!(Number(i.width) > 0) || !(Number(i.height) > 0) || !(Number(i.depth) > 0)) {
          return toast.error(`Enter Width, Height & Depth for: ${i.specification.slice(0, 40)}`);
        }
      }
    }

    const items = form.items
      .filter((i) => isHeaderItem(i) || i.specification)
      .map((i) => {
        const product = i.product || null;
        const categoryId = i.categoryId || null;
        if (isHeaderItem(i)) {
          return {
            ...i,
            rowType: i.rowType === 'subheading' ? 'subheading' : 'heading',
            isSectionHeader: true,
            product: undefined,
            categoryId,
            rate: 0,
            amount: 0,
            qty: 0,
            quantity: 1,
            nos: 1,
            remarks: i.remarks || '',
            specification: cleanSpecification(i.specification || i.categoryLabel || 'Heading'),
          };
        }
        const calc = calcLineItem(i);
        return {
          ...i,
          ...calc,
          rowType: 'item',
          isSectionHeader: false,
          product,
          categoryId,
          nos: 1,
          grossQty: calc.grossQty,
          deductions: calc.deductions || [],
          specification: cleanSpecification(i.specification),
          remarks: i.remarks || '',
          image: i.image || '',
        };
      });
    if (!items.length) return toast.error('Add at least one item');

    setBusy(true);
    try {
      const payload = {
        ...form,
        items,
        discount: Number(form.discount) || 0,
        applyGst: Boolean(form.applyGst),
        gstPercent: Number(form.gstPercent) || 18,
      };
      if (isEdit) {
        await api.put(`/boq/${id}`, payload);
        toast.success('BOQ updated');
        navigate(`/boq/${id}`);
      } else {
        const { data } = await api.post('/boq', payload);
        toast.success('BOQ created');
        navigate(`/boq/${data._id}`);
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Save failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="boq-builder">
      <div className="page-head">
        <div>
          <h1>{isEdit ? 'Edit BOQ' : 'Create BOQ Bill'}</h1>
          <p>
            Structure as Heading → Sub heading → Specification. Size dims stay for calculation only — not written into the spec.
          </p>
        </div>
      </div>

      <form onSubmit={save}>
        <div className="panel">
          <div className="form-grid">
            <label className="field full">
              Title
              <input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
            </label>
            <label className="field">
              Client name
              <input
                value={form.clientName}
                onChange={(e) => setForm({ ...form, clientName: e.target.value })}
                required
              />
            </label>
            <label className="field">
              Location
              <input value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} />
            </label>
            <label className="field">
              Kind Attn
              <input value={form.kindAttn} onChange={(e) => setForm({ ...form, kindAttn: e.target.value })} />
            </label>
            <label className="field">
              Date
              <input
                type="date"
                value={form.billDate}
                onChange={(e) => setForm({ ...form, billDate: e.target.value })}
              />
            </label>
            <label className="field">
              Discount
              <input
                type="number"
                value={form.discount}
                onChange={(e) => setForm({ ...form, discount: e.target.value })}
              />
            </label>
            <label className="field">
              Apply GST
              <select
                value={form.applyGst ? 'yes' : 'no'}
                onChange={(e) => setForm({ ...form, applyGst: e.target.value === 'yes' })}
              >
                <option value="no">No</option>
                <option value="yes">Yes</option>
              </select>
            </label>
            <label className="field">
              GST %
              <input
                type="number"
                value={form.gstPercent}
                disabled={!form.applyGst}
                onChange={(e) => setForm({ ...form, gstPercent: e.target.value })}
              />
            </label>
            <label className="field full">
              Quick add product
              <ProductPicker onSelect={addProductLine} />
            </label>
          </div>
        </div>

        <div className="panel">
          <div className="panel-title">
            <h2>Line items</h2>
            <div className="actions">
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => addHeading('heading')}>
                + Heading
              </button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => addHeading('subheading')}>
                + Sub heading
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setForm((p) => ({ ...p, items: [...p.items, blankItem()] }))}
              >
                <Plus size={14} /> Specification
              </button>
            </div>
          </div>

          <div className="boq-item-legend">
            <span><b>Heading</b> → <b>Sub heading</b> → product / specification rows</span>
            <span>W/H/D used for amount only — not added to specification text</span>
            <span>Deductions affect net qty × rate (hidden on printed bill)</span>
          </div>

          <div className="item-rows">
            {form.items.map((item, idx) => {
              const header = isHeaderItem(item);
              const needsDims = !header && formulaNeedsDims(item.formulaType);
              const hasDeductions = needsDims && (item.deductions || []).length > 0;
              const isSub = item.rowType === 'subheading';

              return (
                <div key={idx} className="item-block">
                  <div
                    className={`item-row ${
                      header
                        ? `is-section ${isSub ? 'is-subheading' : ''}`
                        : `with-image ${needsDims ? 'has-dims' : 'no-dims'}`
                    }`}
                  >
                    {header ? (
                      <>
                        <select
                          value={item.rowType === 'subheading' ? 'subheading' : 'heading'}
                          onChange={(e) =>
                            updateItem(idx, {
                              rowType: e.target.value,
                              isSectionHeader: true,
                            })
                          }
                          title="Row level"
                        >
                          <option value="heading">Heading</option>
                          <option value="subheading">Sub heading</option>
                        </select>
                        <input
                          value={item.specification}
                          onChange={(e) =>
                            updateItem(idx, {
                              specification: e.target.value,
                              categoryLabel: e.target.value,
                            })
                          }
                          placeholder={isSub ? 'Sub heading e.g. Storage unit' : 'Heading e.g. A. M.D Cabin 1 & 2'}
                        />
                        <div /><div /><div /><div /><div />
                      </>
                    ) : (
                      <>
                        <div className="item-thumb">
                          {item.image ? (
                            <img src={assetUrl(item.image)} alt="" />
                          ) : (
                            <span>No img</span>
                          )}
                        </div>
                        <textarea
                          value={item.specification}
                          onChange={(e) => updateItem(idx, { specification: e.target.value })}
                          placeholder="Specification of work"
                          rows={2}
                        />
                        <input
                          value={item.brand}
                          onChange={(e) => updateItem(idx, { brand: e.target.value })}
                          placeholder="Brand"
                        />
                        <select value={item.unit} onChange={(e) => updateItem(idx, { unit: e.target.value })}>
                          <option>Nos</option>
                          <option>Sft</option>
                          <option>Rft</option>
                          <option>Sqm</option>
                          <option>Lumpsum</option>
                        </select>
                        <select
                          value={item.formulaType || FORMULA_TYPES.NONE}
                          onChange={(e) => updateItem(idx, { formulaType: e.target.value })}
                          title="Price formula"
                        >
                          {FORMULA_OPTIONS.map((o) => (
                            <option key={o.value} value={o.value}>{o.label}</option>
                          ))}
                        </select>
                        <input
                          type="number"
                          step="0.01"
                          value={item.quantity}
                          onChange={(e) => updateItem(idx, { quantity: e.target.value })}
                          placeholder="Qty"
                          title="Quantity"
                        />
                        {needsDims && (
                          <>
                            <input
                              type="text"
                              inputMode="decimal"
                              value={item.width}
                              onChange={(e) => updateItem(idx, { width: e.target.value })}
                              placeholder="W 5.5"
                              title="Width feet.inches — 5.5 = 5'5&quot;"
                            />
                            <input
                              type="text"
                              inputMode="decimal"
                              value={item.height}
                              onChange={(e) => updateItem(idx, { height: e.target.value })}
                              placeholder="H 5.5"
                              title="Height feet.inches — 5.5 = 5'5&quot;"
                              disabled={item.formulaType === FORMULA_TYPES.W_D}
                              style={item.formulaType === FORMULA_TYPES.W_D ? { opacity: 0.35 } : undefined}
                            />
                            <input
                              type="text"
                              inputMode="decimal"
                              value={item.depth}
                              onChange={(e) => updateItem(idx, { depth: e.target.value })}
                              placeholder="D 2.1"
                              title="Depth feet.inches — 2.1 = 2'1&quot;"
                              disabled={item.formulaType === FORMULA_TYPES.W_H}
                              style={item.formulaType === FORMULA_TYPES.W_H ? { opacity: 0.35 } : undefined}
                            />
                            <input
                              type="number"
                              value={item.formulaArea ?? ''}
                              readOnly
                              title="Gross formula area"
                              placeholder="Area"
                            />
                          </>
                        )}
                        <input
                          type="number"
                          value={item.rate}
                          onChange={(e) => updateItem(idx, { rate: e.target.value })}
                          placeholder="Rate"
                          title="Price / Rate"
                        />
                        <input
                          value={hasDeductions ? `${item.qty} → ₹${inr(item.amount)}` : inr(item.amount)}
                          readOnly
                          title={hasDeductions ? `Net qty ${item.qty} × rate = amount` : 'Amount'}
                        />
                        <input
                          className="remarks-input"
                          value={item.remarks || ''}
                          onChange={(e) => updateItem(idx, { remarks: e.target.value })}
                          placeholder="Remarks"
                          title="Remarks (shown on bill)"
                        />
                      </>
                    )}
                    <button type="button" className="btn btn-danger btn-sm" onClick={() => removeItem(idx)}>
                      <Trash2 size={14} />
                    </button>
                  </div>

                  {!header && needsDims && (
                    <div className="deduct-panel">
                      <div className="deduct-head">
                        <span>
                          Size deductions
                          {hasDeductions && (
                            <>
                              {' · '}Gross <b>{item.grossQty}</b>
                              {' · '}Less <b>{item.deductTotal}</b>
                              {' · '}Net <b>{item.qty}</b>
                              {' · '}× Rate = <b>₹{inr(item.amount)}</b>
                            </>
                          )}
                        </span>
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => addDeduction(idx)}>
                          <Plus size={14} /> Deduction
                        </button>
                      </div>
                      {hasDeductions && (
                        <div className="deduct-rows">
                          <div className="deduct-row deduct-row-head">
                            <span>Label</span>
                            <span>Nos</span>
                            <span>W</span>
                            <span>H</span>
                            <span>D</span>
                            <span>Qty</span>
                            <span />
                          </div>
                          {(item.deductions || []).map((d, di) => (
                            <div key={di} className="deduct-row">
                              <input
                                value={d.label}
                                onChange={(e) => updateDeduction(idx, di, { label: e.target.value })}
                                placeholder="Door deduction"
                              />
                              <input
                                type="number"
                                step="1"
                                value={d.nos}
                                onChange={(e) => updateDeduction(idx, di, { nos: e.target.value })}
                                title="Use −1 to subtract"
                              />
                              <input
                                type="text"
                                inputMode="decimal"
                                value={d.width}
                                onChange={(e) => updateDeduction(idx, di, { width: e.target.value })}
                                placeholder="W"
                              />
                              <input
                                type="text"
                                inputMode="decimal"
                                value={d.height}
                                onChange={(e) => updateDeduction(idx, di, { height: e.target.value })}
                                placeholder="H"
                                disabled={item.formulaType === FORMULA_TYPES.W_D}
                                style={item.formulaType === FORMULA_TYPES.W_D ? { opacity: 0.35 } : undefined}
                              />
                              <input
                                type="text"
                                inputMode="decimal"
                                value={d.depth}
                                onChange={(e) => updateDeduction(idx, di, { depth: e.target.value })}
                                placeholder="D"
                                disabled={item.formulaType === FORMULA_TYPES.W_H}
                                style={item.formulaType === FORMULA_TYPES.W_H ? { opacity: 0.35 } : undefined}
                              />
                              <input type="number" value={d.qty} readOnly />
                              <button
                                type="button"
                                className="btn btn-danger btn-sm"
                                onClick={() => removeDeduction(idx, di)}
                              >
                                <Trash2 size={12} />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="totals">
            <div>TOTAL: ₹ {inr(subtotal)}</div>
            <div>DISCOUNT: ₹ {inr(form.discount)}</div>
            <div>TOTAL (WITHOUT GST): ₹ {inr(total)}</div>
            {form.applyGst && (
              <>
                <div>GST {form.gstPercent}%: ₹ {inr(gstAmount)}</div>
                <div>GRAND TOTAL: ₹ {inr(grandTotal)}</div>
              </>
            )}
          </div>
          <div className="gst-bar">
            {form.applyGst
              ? `GST ${form.gstPercent}% Applied · Grand Total ₹ ${inr(grandTotal)}`
              : 'GST Not Applied'}
          </div>
        </div>

        <div className="actions" style={{ marginTop: 16 }}>
          <button type="button" className="btn btn-secondary" onClick={() => navigate('/boq')}>
            Cancel
          </button>
          <button className="btn btn-primary" disabled={busy}>
            {busy ? 'Saving…' : isEdit ? 'Update BOQ' : 'Create BOQ'}
          </button>
        </div>
      </form>
    </div>
  );
}
