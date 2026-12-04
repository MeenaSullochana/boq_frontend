import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { ChevronDown, ChevronUp, GripVertical, Plus, Trash2 } from 'lucide-react';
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
let rowKeySeq = 0;
const nextRowKey = () => `row-${Date.now()}-${++rowKeySeq}`;

const blankDeduction = () => ({
  label: 'Door deduction',
  nos: -1,
  width: '',
  height: '',
  depth: '',
  qty: 0,
});

const blankItem = (overrides = {}) => ({
  _key: nextRowKey(),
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

const makeHeader = (level = 'heading') => {
  const isSub = level === 'subheading';
  return blankItem({
    rowType: isSub ? 'subheading' : 'heading',
    isSectionHeader: true,
    specification: isSub ? 'Sub heading' : 'Heading',
    categoryLabel: isSub ? 'Sub heading' : 'Heading',
  });
};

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
  const [dragIndex, setDragIndex] = useState(null);
  const [dropIndex, setDropIndex] = useState(null);
  const [insertMenuIdx, setInsertMenuIdx] = useState(null);
  const dragIndexRef = useRef(null);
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
    if (insertMenuIdx == null) return undefined;
    const onDoc = (e) => {
      if (!e.target.closest?.('.boq-add-wrap')) setInsertMenuIdx(null);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [insertMenuIdx]);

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
                    _key: nextRowKey(),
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

  const productFields = (p) => {
    const cat =
      categories.find((c) => c._id === (p.category?._id || p.category)) || p.category || null;
    const label = catLabel(cat);
    const { unit, formulaType } = resolveProductBoqInfo(p, cat);
    return {
      product: p._id,
      categoryId: cat?._id || '',
      categoryLabel: label,
      specification: cleanSpecification(p.specification || p.name || ''),
      brand: p.brand || '',
      image: p.image || '',
      unit,
      formulaType,
      rate: p.rate || 0,
    };
  };

  const addProductLine = (p) => {
    if (!p?._id) return;
    const base = applyCalc({
      ...blankItem(),
      ...productFields(p),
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

  const fillItemWithProduct = (idx, p) => {
    if (!p?._id) return;
    setForm((prev) => {
      const items = [...prev.items];
      const current = items[idx];
      if (isHeaderItem(current)) return prev;
      items[idx] = applyCalc({
        ...current,
        ...productFields(p),
        quantity: current.quantity || 1,
        nos: 1,
        remarks: current.remarks || '',
        deductions: current.deductions || [],
        width: current.width || '',
        height: current.height || '',
        depth: current.depth || '',
      });
      return { ...prev, items };
    });
  };

  const insertAfter = (idx, kind) => {
    let row;
    if (kind === 'heading' || kind === 'subheading') row = makeHeader(kind);
    else row = blankItem();

    setForm((prev) => {
      const items = [...prev.items];
      const at = Math.max(-1, Math.min(idx, items.length - 1));
      items.splice(at + 1, 0, row);
      return { ...prev, items };
    });
  };

  const addHeading = (level = 'heading') => {
    setForm((prev) => ({
      ...prev,
      items: [...prev.items, makeHeader(level)],
    }));
  };

  const moveItem = (from, to) => {
    if (from === to || from < 0 || to < 0) return;
    setForm((prev) => {
      const items = [...prev.items];
      if (from >= items.length || to >= items.length) return prev;
      const [row] = items.splice(from, 1);
      items.splice(to, 0, row);
      return { ...prev, items };
    });
  };

  const onDragStart = (idx, e) => {
    dragIndexRef.current = idx;
    setDragIndex(idx);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', String(idx));
  };

  const onDragOver = (idx, e) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dropIndex !== idx) setDropIndex(idx);
  };

  const onDrop = (idx, e) => {
    e.preventDefault();
    const from = dragIndexRef.current ?? Number(e.dataTransfer.getData('text/plain'));
    if (Number.isFinite(from)) moveItem(from, idx);
    dragIndexRef.current = null;
    setDragIndex(null);
    setDropIndex(null);
  };

  const onDragEnd = () => {
    dragIndexRef.current = null;
    setDragIndex(null);
    setDropIndex(null);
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
        const { _key, ...rest } = i;
        const product = rest.product || null;
        const categoryId = rest.categoryId || null;
        if (isHeaderItem(rest)) {
          return {
            ...rest,
            rowType: rest.rowType === 'subheading' ? 'subheading' : 'heading',
            isSectionHeader: true,
            product: undefined,
            categoryId,
            rate: 0,
            amount: 0,
            qty: 0,
            quantity: 1,
            nos: 1,
            remarks: rest.remarks || '',
            specification: cleanSpecification(rest.specification || rest.categoryLabel || 'Heading'),
          };
        }
        const calc = calcLineItem(rest);
        return {
          ...rest,
          ...calc,
          rowType: 'item',
          isSectionHeader: false,
          product,
          categoryId,
          nos: 1,
          grossQty: calc.grossQty,
          deductions: calc.deductions || [],
          specification: cleanSpecification(rest.specification),
          remarks: rest.remarks || '',
          image: rest.image || '',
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
            Clear structure: Heading → Sub heading → Item. Add below any row, drag to reorder.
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
                <Plus size={14} /> Item
              </button>
            </div>
          </div>

          <div className="boq-item-legend">
            <span>1. <b>Heading</b></span>
            <span>2. <b>Sub heading</b> under it</span>
            <span>3. <b>Item</b> with product / rate</span>
            <span>Drag ≡ or use ↑↓ to move</span>
          </div>

          <div className="item-rows">
            {form.items.map((item, idx) => {
              const header = isHeaderItem(item);
              const needsDims = !header && formulaNeedsDims(item.formulaType);
              const hasDeductions = needsDims && (item.deductions || []).length > 0;
              const isSub = item.rowType === 'subheading';
              const kind = isSub ? 'subheading' : header ? 'heading' : 'item';
              const kindLabel = isSub ? 'Sub heading' : header ? 'Heading' : 'Item';
              const isDragging = dragIndex === idx;
              const isDropTarget = dropIndex === idx && dragIndex !== null && dragIndex !== idx;
              const menuOpen = insertMenuIdx === idx;

              return (
                <div
                  key={item._key || idx}
                  className={`boq-card boq-card-${kind} ${isDragging ? 'is-dragging' : ''} ${isDropTarget ? 'is-drop-target' : ''}`}
                  onDragOver={(e) => onDragOver(idx, e)}
                  onDrop={(e) => {
                    onDrop(idx, e);
                    setInsertMenuIdx(null);
                  }}
                >
                  <div className="boq-card-head">
                    <div className="boq-card-left">
                      <span
                        className="drag-handle"
                        title="Drag to move"
                        draggable
                        onDragStart={(e) => onDragStart(idx, e)}
                        onDragEnd={onDragEnd}
                      >
                        <GripVertical size={16} />
                      </span>
                      <span className="boq-card-num">{idx + 1}</span>
                      <span className={`boq-card-badge badge-${kind}`}>{kindLabel}</span>
                    </div>
                    <div className="boq-card-right">
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        title="Move up"
                        disabled={idx === 0}
                        onClick={() => moveItem(idx, idx - 1)}
                      >
                        <ChevronUp size={16} />
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        title="Move down"
                        disabled={idx >= form.items.length - 1}
                        onClick={() => moveItem(idx, idx + 1)}
                      >
                        <ChevronDown size={16} />
                      </button>
                      <div className="boq-add-wrap">
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => setInsertMenuIdx(menuOpen ? null : idx)}
                        >
                          <Plus size={14} /> Add below
                        </button>
                        {menuOpen && (
                          <div className="boq-add-menu">
                            <button
                              type="button"
                              onClick={() => {
                                insertAfter(idx, 'heading');
                                setInsertMenuIdx(null);
                              }}
                            >
                              Heading
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                insertAfter(idx, 'subheading');
                                setInsertMenuIdx(null);
                              }}
                            >
                              Sub heading
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                insertAfter(idx, 'item');
                                setInsertMenuIdx(null);
                              }}
                            >
                              Item / specification
                            </button>
                          </div>
                        )}
                      </div>
                      <button type="button" className="btn btn-danger btn-sm" onClick={() => removeItem(idx)}>
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>

                  <div className="boq-card-body">
                    {header ? (
                      <div className="boq-card-fields boq-card-fields-header">
                        <label className="field">
                          Type
                          <select
                            value={item.rowType === 'subheading' ? 'subheading' : 'heading'}
                            onChange={(e) =>
                              updateItem(idx, {
                                rowType: e.target.value,
                                isSectionHeader: true,
                              })
                            }
                          >
                            <option value="heading">Heading</option>
                            <option value="subheading">Sub heading</option>
                          </select>
                        </label>
                        <label className="field full">
                          Title
                          <input
                            value={item.specification}
                            onChange={(e) =>
                              updateItem(idx, {
                                specification: e.target.value,
                                categoryLabel: e.target.value,
                              })
                            }
                            placeholder={isSub ? 'e.g. Storage unit' : 'e.g. A. M.D Cabin 1 & 2'}
                          />
                        </label>
                      </div>
                    ) : (
                      <>
                        <div className="boq-card-fields boq-card-product">
                          <label className="field full">
                            Select product
                            <ProductPicker
                              placeholder={item.product ? 'Change product…' : 'Select product for this item…'}
                              onSelect={(p) => fillItemWithProduct(idx, p)}
                            />
                          </label>
                        </div>

                        <div className="boq-card-fields">
                          <div className="item-thumb">
                            {item.image ? (
                              <img src={assetUrl(item.image)} alt="" />
                            ) : (
                              <span>No img</span>
                            )}
                          </div>
                          <label className="field full">
                            Specification
                            <textarea
                              value={item.specification}
                              onChange={(e) => updateItem(idx, { specification: e.target.value })}
                              placeholder="Work description"
                              rows={2}
                            />
                          </label>
                        </div>

                        <div className="boq-card-fields boq-card-grid">
                          <label className="field">
                            Brand
                            <input
                              value={item.brand}
                              onChange={(e) => updateItem(idx, { brand: e.target.value })}
                              placeholder="Optional"
                            />
                          </label>
                          <label className="field">
                            Unit
                            <select value={item.unit} onChange={(e) => updateItem(idx, { unit: e.target.value })}>
                              <option>Nos</option>
                              <option>Sft</option>
                              <option>Rft</option>
                              <option>Sqm</option>
                              <option>Lumpsum</option>
                            </select>
                          </label>
                          <label className="field">
                            Formula
                            <select
                              value={item.formulaType || FORMULA_TYPES.NONE}
                              onChange={(e) => updateItem(idx, { formulaType: e.target.value })}
                            >
                              {FORMULA_OPTIONS.map((o) => (
                                <option key={o.value} value={o.value}>{o.label}</option>
                              ))}
                            </select>
                          </label>
                          <label className="field">
                            Qty
                            <input
                              type="number"
                              step="0.01"
                              value={item.quantity}
                              onChange={(e) => updateItem(idx, { quantity: e.target.value })}
                            />
                          </label>
                          {needsDims && (
                            <>
                              <label className="field">
                                Width (W)
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  value={item.width}
                                  onChange={(e) => updateItem(idx, { width: e.target.value })}
                                  placeholder="5.5 = 5'5&quot;"
                                />
                              </label>
                              <label className="field">
                                Height (H)
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  value={item.height}
                                  onChange={(e) => updateItem(idx, { height: e.target.value })}
                                  placeholder="5.5 = 5'5&quot;"
                                  disabled={item.formulaType === FORMULA_TYPES.W_D}
                                />
                              </label>
                              <label className="field">
                                Depth (D)
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  value={item.depth}
                                  onChange={(e) => updateItem(idx, { depth: e.target.value })}
                                  placeholder="2.1 = 2'1&quot;"
                                  disabled={item.formulaType === FORMULA_TYPES.W_H}
                                />
                              </label>
                              <label className="field">
                                Area
                                <input type="number" value={item.formulaArea ?? ''} readOnly />
                              </label>
                            </>
                          )}
                          <label className="field">
                            Rate
                            <input
                              type="number"
                              value={item.rate}
                              onChange={(e) => updateItem(idx, { rate: e.target.value })}
                            />
                          </label>
                          <label className="field">
                            Amount
                            <input
                              value={hasDeductions ? `${item.qty} → ₹${inr(item.amount)}` : `₹ ${inr(item.amount)}`}
                              readOnly
                            />
                          </label>
                          <label className="field full">
                            Remarks
                            <input
                              value={item.remarks || ''}
                              onChange={(e) => updateItem(idx, { remarks: e.target.value })}
                              placeholder="Shown on bill"
                            />
                          </label>
                        </div>
                      </>
                    )}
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
                              />
                              <input
                                type="text"
                                inputMode="decimal"
                                value={d.depth}
                                onChange={(e) => updateDeduction(idx, di, { depth: e.target.value })}
                                placeholder="D"
                                disabled={item.formulaType === FORMULA_TYPES.W_H}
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
