import { useState, useCallback, useRef } from "react";
import * as XLSX from "xlsx-js-style";
import { generateSalesPdf } from "./components/PdfGenerator";
import ImageUploadModal from "./components/ImageUploadModal";
import "./App.css";

// ─── Workbook parser ───────────────────────────────────────────────────────────
function parseWorkbook(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const wb = XLSX.read(e.target.result, { type: "array" });
        const sheets = {};
        wb.SheetNames.forEach((name) => {
          const ws = wb.Sheets[name];
          sheets[name] = XLSX.utils.sheet_to_json(ws, { header: 1, defval: "" });
        });
        resolve({ sheets, sheetNames: wb.SheetNames });
      } catch (err) { reject(err); }
    };
    reader.onerror = reject;
    reader.readAsArrayBuffer(file);
  });
}

// ─── View 1: Itemized report parser ───────────────────────────────────────────
function parseReportData(raw) {
  let companyName = "", address = "", reportTitle = "", dateRange = "";
  for (let i = 0; i < Math.min(8, raw.length); i++) {
    const c1 = String(raw[i][1] || "").trim();
    if (i === 1) companyName = c1;
    if (i === 2) address = c1;
    if (i === 3) reportTitle = c1;
    if (i === 4) dateRange = c1;
  }

  let headerIdx = raw.findIndex(r => String(r[1] || "").trim() === "SERIAL NUMBER");
  if (headerIdx < 0) headerIdx = 7;

  const groups = [];
  let current = null;

  for (const row of raw.slice(headerIdx + 2)) {
    const c1 = String(row[1] || "").trim();
    const c2 = String(row[2] || "").trim();
    const c3 = String(row[3] || "").trim();
    const c4 = String(row[4] || "").trim();
    const c5 = String(row[5] || "").trim();
    const c6 = String(row[6] || "").trim();

    if (c1 === "Description :") {
      if (current) groups.push(current);
      current = { description: c2, productCode: c5, lines: [], subtotalQty: "", subtotalAmt: "" };
      continue;
    }
    if (c4 === "Subtotal:") {
      if (current) { current.subtotalQty = c5; current.subtotalAmt = c6; }
      continue;
    }
    if (["Total:", "GC Excess:", "Grand Total:"].includes(c4)) {
      if (current) { groups.push(current); current = null; }
      groups.push({ isSummary: true, label: c4, qty: c5, amt: c6 });
      continue;
    }
    if (current && c2) {
      current.lines.push({ serial: c1, txn: c2, date: c3, uom: c4, qty: c5, amt: c6 });
    }
  }
  if (current) groups.push(current);
  return { companyName, address, reportTitle, dateRange, groups };
}

// ─── Date helper ──────────────────────────────────────────────────────────────
function toEndOfMonthDateString(input) {
  const raw = String(input || "").trim();
  if (!raw) return "";
  let d = null;
  const parts = raw.split(/[\/\-.]/);
  if (parts.length === 3) {
    const [a, b, c] = parts;
    let y, m, day;
    if (c.length === 4)      { m = Number(a); day = Number(b); y = Number(c); }
    else if (a.length === 4) { y = Number(a); m = Number(b);   day = Number(c); }
    if (y && m && day) d = new Date(y, m - 1, day);
  }
  if (!d) d = new Date(raw);
  if (isNaN(d.getTime())) return raw;
  const end = new Date(d.getFullYear(), d.getMonth() + 1, 0);
  const mm = String(end.getMonth() + 1).padStart(2, "0");
  const dd = String(end.getDate()).padStart(2, "0");
  return `${mm}/${dd}/${end.getFullYear()}`;
}

// ─── Date string for file naming (human-readable) ────────────────────────────
function getReadableDate(rawDate) {
  if (!rawDate) return "";
  const parts = rawDate.split(/[\/\-\.]/);
  let d;
  if (parts.length === 3) {
    if (parts[2].length === 4)      d = new Date(parts[2], parts[0] - 1, parts[1]);
    else if (parts[0].length === 4) d = new Date(parts[0], parts[1] - 1, parts[2]);
    else                            d = new Date(parts[2], parts[0] - 1, parts[1]);
  } else {
    d = new Date(rawDate);
  }
  if (isNaN(d.getTime())) return rawDate;
  return `${d.toLocaleString("en-US", { month: "long" })} ${d.getDate()} ${d.getFullYear()}`;
}

// ─── Extract original date from parsed groups ────────────────────────────────
function getOriginalDate(parsed) {
  if (!parsed?.groups) return "";
  for (const grp of parsed.groups) {
    if (grp.isSummary) continue;
    for (const ln of grp.lines || []) {
      const d = String(ln.date || "").trim();
      if (d) return d;
    }
  }
  return "";
}

// ─── View 2: Flat editable table builder ──────────────────────────────────────
function buildFlatRows(groups) {
  const rows = [];

  for (const grp of groups) {
    if (grp.isSummary) continue;

    const priced = grp.lines.map(ln => {
      const qty = parseFloat(String(ln.qty).replace(/,/g, "")) || 0;
      const amt = parseFloat(String(ln.amt).replace(/,/g, "")) || 0;
      const absUp = qty !== 0 ? Math.abs(amt / qty) : 0;
      return { ...ln, _qty: qty, _amt: amt, _absUp: absUp };
    });

    const key = (up) => Math.round(up * 10000) / 10000;

    const priceMap = new Map();
    for (const ln of priced) {
      const sign = ln._qty < 0 ? "neg" : "pos";
      const k = `${key(ln._absUp)}_${sign}`;
      if (!priceMap.has(k)) priceMap.set(k, { lines: [], date: ln.date, absUp: ln._absUp, sign });
      priceMap.get(k).lines.push(ln);
    }

    for (const [, bucket] of priceMap) {
      const totalQty = bucket.lines.reduce((s, l) => s + l._qty, 0);
      const totalAmt = bucket.lines.reduce((s, l) => s + l._amt, 0);
      const unitPrice = bucket.absUp;

      rows.push({
        itemCode:    grp.productCode,
        sku:         "",
        description: grp.description,
        bpCode:      "I-SAFM001",
        date:        toEndOfMonthDateString(bucket.date || ""),
        qtySold:     totalQty,
        grossSales:  totalAmt,
        unitPrice:   unitPrice,
        branchName:  "SASSA FESTIVAL MALL",
      });
    }
  }

  return rows;
}

function fmtNum(str, decimals = 2) {
  const n = parseFloat(String(str).replace(/,/g, ""));
  if (isNaN(n)) return str || "";
  return n.toLocaleString("en", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

const FLAT_COLS = [
  { key: "itemCode",    label: "Item Code",       type: "text",   w: 140 },
  { key: "sku",         label: "SKU",              type: "text",   w: 80  },
  { key: "description", label: "Item Description", type: "text",   w: 180 },
  { key: "bpCode",      label: "BP CODE",          type: "text",   w: 90  },
  { key: "date",        label: "Date",             type: "text",   w: 90  },
  { key: "qtySold",     label: "Quantity Sold",    type: "number", w: 90  },
  { key: "grossSales",  label: "Gross Sales",      type: "number", w: 100 },
  { key: "unitPrice",   label: "Unit Price",       type: "number", w: 90  },
  { key: "branchName",  label: "BRANCH NAME",      type: "text",   w: 150 },
];

// ─── Resizable divider ─────────────────────────────────────────────────────────
function Divider({ onDrag }) {
  const dragging = useRef(false);
  const onMouseDown = (e) => {
    dragging.current = true;
    const onMove = (ev) => { if (dragging.current) onDrag(ev.clientX); };
    const onUp = () => {
      dragging.current = false;
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };
  return <div className="divider" onMouseDown={onMouseDown}><div className="divider-handle" /></div>;
}

// ─── Main component ────────────────────────────────────────────────────────────
export default function App() {
  const [fileInfo, setFileInfo]       = useState(null);
  const [sheets, setSheets]           = useState({});
  const [sheetNames, setSheetNames]   = useState([]);
  const [activeSheet, setActiveSheet] = useState("");
  const [parsed, setParsed]           = useState(null);
  const [flatRows, setFlatRows]       = useState([]);
  const [dragging, setDragging]       = useState(false);
  const [loading, setLoading]         = useState(false);
  const [error, setError]             = useState("");
  const [editCell, setEditCell]       = useState(null);
  const [changed, setChanged]         = useState(false);
  const [splitRatio, setSplitRatio]   = useState(0.5);
  const [pdfLoading, setPdfLoading]   = useState(false);
  const [showImageModal, setShowImageModal] = useState(false);
  const [copiedPath, setCopiedPath]   = useState(false);
  const containerRef = useRef(null);
  const reportViewRef = useRef(null);

  const loadSheet = useCallback((name, allSheets) => {
    const src = (allSheets || sheets)[name] || [];
    setActiveSheet(name);
    const p = parseReportData(src);
    setParsed(p);
    setFlatRows(buildFlatRows(p.groups));
    setChanged(false);
  }, [sheets]);

  const handleFile = useCallback(async (file) => {
    if (!file) return;
    const ext = file.name.split(".").pop().toLowerCase();
    if (!["xlsx", "xls", "csv"].includes(ext)) { setError("Unsupported file type."); return; }
    setLoading(true); setError("");
    try {
      const { sheets: s, sheetNames: sn } = await parseWorkbook(file);
      setSheets(s); setSheetNames(sn);
      setFileInfo({ name: file.name, size: (file.size / 1024).toFixed(1) });
      setActiveSheet(sn[0]);
      const p = parseReportData(s[sn[0]] || []);
      setParsed(p);
      setFlatRows(buildFlatRows(p.groups));
      setChanged(false);
    } catch (err) { setError("Failed to parse: " + err.message); }
    finally { setLoading(false); }
  }, []);

  const handleDrop = useCallback((e) => {
    e.preventDefault(); setDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) handleFile(file);
  }, [handleFile]);

  const handleDividerDrag = useCallback((clientX) => {
    if (!containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const ratio = Math.min(0.8, Math.max(0.2, (clientX - rect.left) / rect.width));
    setSplitRatio(ratio);
  }, []);

  const updateCell = (ri, key, val) => {
    const normalizedVal = key === "date" ? toEndOfMonthDateString(val) : val;
    setFlatRows(prev => prev.map((r, i) => i === ri ? { ...r, [key]: normalizedVal } : r));
    setChanged(true);
  };

  const addRow = () => {
    setFlatRows(prev => [...prev, {
      itemCode: "", sku: "", description: "", bpCode: "I-SAFM001",
      date: "", qtySold: 0, grossSales: 0, unitPrice: 0, branchName: "SASSA FESTIVAL MALL",
    }]);
    setChanged(true);
  };

  const deleteRow = (ri) => {
    setFlatRows(prev => prev.filter((_, i) => i !== ri));
    setChanged(true);
  };

  // ─── PDF Generation ──────────────────────────────────────────────────────
  const openPdfModal = useCallback(() => {
    setShowImageModal(true);
  }, []);

  const handlePdfConfirm = useCallback(async (imageDataUrl, zReadingPdfFile) => {
    setShowImageModal(false);
    setPdfLoading(true);
    try {
      await generateSalesPdf({
        flatRows,
        parsed,
        columns: FLAT_COLS,
        attachmentImage: imageDataUrl,
        reportViewEl: reportViewRef.current,
        zReadingPdfFile,
      });
    } catch (err) {
      console.error("PDF generation failed:", err);
      setError("PDF generation failed: " + err.message);
    } finally {
      setPdfLoading(false);
    }
  }, [flatRows, parsed]);

  const exportFlat = () => {
    const header = FLAT_COLS.map(c => c.label);
    const data = flatRows.map(r => FLAT_COLS.map(c => r[c.key]));

    const rawDate = getOriginalDate(parsed) || parsed?.dateRange || "";
    const readableDate = getReadableDate(rawDate);

    const fileName = readableDate
      ? `Sassa Itemized ${readableDate} Generate.xlsx`
      : "Sassa Itemized Generate.xlsx";

    const ws = XLSX.utils.aoa_to_sheet([]);
    XLSX.utils.sheet_add_aoa(ws, [header], { origin: "A4" });
    XLSX.utils.sheet_add_aoa(ws, data,     { origin: "A5" });

    ws["!cols"] = FLAT_COLS.map(c => ({ wch: Math.ceil(c.w / 7) }));

    const HEADER_ROW = 3;
    for (let C = 0; C < FLAT_COLS.length; C++) {
      const addr = XLSX.utils.encode_cell({ r: HEADER_ROW, c: C });
      if (!ws[addr]) ws[addr] = { v: "" };
      ws[addr].s = {
        border: {
          top:    { style: "medium", color: { rgb: "000000" } },
          bottom: { style: "medium", color: { rgb: "000000" } },
          left:   { style: "medium", color: { rgb: "000000" } },
          right:  { style: "medium", color: { rgb: "000000" } },
        },
        font:      { bold: true, sz: 11, name: "Calibri" },
        fill:      { fgColor: { rgb: "D9E1F2" } },
        alignment: { horizontal: "center", vertical: "center", wrapText: true },
      };
    }

    const thinBorder = {
      top:    { style: "thin", color: { rgb: "AAAAAA" } },
      bottom: { style: "thin", color: { rgb: "AAAAAA" } },
      left:   { style: "thin", color: { rgb: "AAAAAA" } },
      right:  { style: "thin", color: { rgb: "AAAAAA" } },
    };
    for (let R = 0; R < data.length; R++) {
      for (let C = 0; C < FLAT_COLS.length; C++) {
        const addr = XLSX.utils.encode_cell({ r: HEADER_ROW + 1 + R, c: C });
        if (!ws[addr]) ws[addr] = { v: "" };
        if (!ws[addr].s) ws[addr].s = {};
        ws[addr].s.border = thinBorder;
      }
    }

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Sheet1");
    XLSX.writeFile(wb, fileName);
  };

  // ─── Copy Path Helper ────────────────────────────────────────────────────
  const copyFilePath = () => {
    navigator.clipboard.writeText("H:\\Sassa Festival Mall\\SAFM Sales Report (Itemized)\\Daily");
    setCopiedPath(true);
    setTimeout(() => setCopiedPath(false), 2000);
  };

  // ── Upload screen ──────────────────────────────────────────────────────────
  if (!fileInfo) {
    return (
      <div className="upload-screen">
        <div className="brand">⊞ <span>SheetView</span></div>
        <div
          className={`drop-zone ${dragging ? "drag" : ""}`}
          onClick={() => document.getElementById("fi").click()}
          onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
        >
          {loading
            ? <><div className="spinner" /><p>Parsing…</p></>
            : <>
                <div className="upload-icon">📊</div>
                <h2>Drop your Excel file here</h2>
                <p className="hint">Supports .xlsx · .xls · .csv</p>
                {/* ─── REMINDER: Default file location ────────────────────────── */}
                <div className="hint file-path-reminder">
                  <span className="path-text">📁 H:\Sassa Festival Mall\SAFM Sales Report (Itemized)\Daily</span>
                  <button className="copy-path-btn" onClick={(e) => { e.stopPropagation(); copyFilePath(); }}>
                    {copiedPath ? "✓ Copied!" : "📋 Copy"}
                  </button>
                </div>
                {/* ────────────────────────────────────────────────────────────── */}
                <button className="browse-btn">Browse files</button>
              </>
          }
        </div>
        {error && <p className="err">{error}</p>}
        {/* ─── REMINDER: Browse Excel files from ───────────────────────────────
              H:\Sassa Festival Mall\SAFM Sales Report (Itemized)\Daily
           ──────────────────────────────────────────────────────────────────── */}
        <input id="fi" type="file" accept=".xlsx,.xls,.csv" style={{ display: "none" }}
          onChange={e => handleFile(e.target.files[0])} />
      </div>
    );
  }

  const { companyName, address, reportTitle, dateRange, groups } = parsed || {};
  const dataGroups  = (groups || []).filter(g => !g.isSummary);
  const summaryRows = (groups || []).filter(g =>  g.isSummary);
  const leftPct  = `${(splitRatio * 100).toFixed(1)}%`;
  const rightPct = `${((1 - splitRatio) * 100).toFixed(1)}%`;

  // ── App shell ──────────────────────────────────────────────────────────────
  return (
    <div className="app">
      <header className="app-header">
        <div className="brand-sm">⊞ SheetView</div>
        <div className="file-tag">📄 {fileInfo.name} <span className="fsize">{fileInfo.size} KB</span></div>
        <div className="panel-labels">
          <span className="panel-badge report-badge">📋 Report View</span>
          <span className="panel-divider-label">⟷ drag to resize</span>
          <span className="panel-badge edit-badge">✏️ Edit View</span>
        </div>
        <div className="header-actions">
          <button className="action-btn add-btn" onClick={addRow}>+ Add Row</button>
          <button
            className={`action-btn pdf-btn ${pdfLoading ? "loading" : ""}`}
            onClick={openPdfModal}
            disabled={pdfLoading}
          >
            {pdfLoading ? "⏳ Generating…" : "📑 Generate PDF"}
          </button>
          <button className={`action-btn export-btn ${changed ? "pulse" : ""}`} onClick={exportFlat}>⬇ Export XLSX</button>
          <button className="import-btn" onClick={() => setFileInfo(null)}>Import new</button>
        </div>
      </header>

      {sheetNames.length > 1 && (
        <div className="sheet-tabs">
          {sheetNames.map(n => (
            <button key={n} className={`stab ${n === activeSheet ? "active" : ""}`}
              onClick={() => loadSheet(n)}>{n}</button>
          ))}
        </div>
      )}

      {changed && (
        <div className="changed-banner">
          ✏️ You have unsaved edits — click <strong>Export XLSX</strong> to save your changes.
        </div>
      )}

      <div className="split-container" ref={containerRef}>

        {/* LEFT: Report View */}
        <div className="split-panel panel-left" style={{ width: leftPct }}>
          <div className="panel-header report-panel-header">
            <span className="panel-title">📋 Report View</span>
            <span className="panel-subtitle">Original itemized data</span>
          </div>
          <div className="panel-scroll">
            <div className="report-wrap" ref={reportViewRef}>
              <div className="report-header">
                <div className="co-name">{companyName}</div>
                <div className="co-addr">{address}</div>
                <div className="rpt-title">{reportTitle}</div>
                <div className="rpt-date">{dateRange}</div>
              </div>
              <div className="tbl-wrap">
                <table className="rpt-table">
                  <thead>
                    <tr className="col-header">
                      <th className="w-serial">SERIAL NUMBER</th>
                      <th className="w-txn">TRANSACTION NUMBER</th>
                      <th className="w-date">DATE SOLD</th>
                      <th className="w-uom">UOM</th>
                      <th className="w-qty">QUANTITY</th>
                      <th className="w-amt">AMOUNT</th>
                    </tr>
                  </thead>
                  <tbody>
                    {dataGroups.flatMap((grp, gi) => {
                      const detailRows = grp.lines.map((ln, li) => {
                        const n = parseFloat(String(ln.amt).replace(/,/g, ""));
                        const neg = !isNaN(n) && n < 0;
                        return (
                          <tr key={`l${gi}-${li}`} className="data-row">
                            <td className="tc">{ln.serial}</td>
                            <td className="tc">{ln.txn}</td>
                            <td className="tc">{ln.date}</td>
                            <td className="tc">{ln.uom}</td>
                            <td className="tr">{ln.qty}</td>
                            <td className={`tr${neg ? " neg" : ""}`}>{ln.amt ? fmtNum(ln.amt) : ""}</td>
                          </tr>
                        );
                      });
                      return [
                        <tr key={`d${gi}`} className="desc-row">
                          <td colSpan={2}>
                            <span className="lbl">Description :</span>
                            <span className="desc-val">{grp.description}</span>
                          </td>
                          <td></td>
                          <td colSpan={2}>
                            <span className="lbl">Product Code :</span>
                            <span className="code-val">{grp.productCode}</span>
                          </td>
                          <td></td>
                        </tr>,
                        ...detailRows,
                        <tr key={`s${gi}`} className="subtotal-row">
                          <td colSpan={3}></td>
                          <td className="sub-label tr">Subtotal:</td>
                          <td className="tr sub-num">{grp.subtotalQty}</td>
                          <td className="tr sub-num">{grp.subtotalAmt ? fmtNum(grp.subtotalAmt) : ""}</td>
                        </tr>,
                      ];
                    })}
                    {summaryRows.map((sr, si) => (
                      <tr key={`sum${si}`} className={`summary-row${sr.label === "Grand Total:" ? " grand" : ""}`}>
                        <td colSpan={3}></td>
                        <td className="sum-label tr">{sr.label}</td>
                        <td className="tr sum-num">{sr.label === "Total:" ? sr.qty : ""}</td>
                        <td className="tr sum-num">{sr.amt ? fmtNum(sr.amt) : "0.00"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>

        <Divider onDrag={handleDividerDrag} />

        {/* RIGHT: Edit View */}
        <div className="split-panel panel-right" style={{ width: rightPct }}>
          <div className="panel-header edit-panel-header">
            <span className="panel-title">✏️ Edit View</span>
            <span className="panel-subtitle">Aggregated · editable · exportable</span>
          </div>
          <div className="panel-scroll">
            <div className="flat-wrap">
              <div className="flat-tbl-wrap">
                <table className="flat-table">
                  <thead>
                    <tr>
                      {FLAT_COLS.map(c => (
                        <th key={c.key} style={{ minWidth: c.w }}>{c.label}</th>
                      ))}
                      <th className="del-col">Del</th>
                    </tr>
                  </thead>
                  <tbody>
                    {flatRows.map((row, ri) => (
                      <tr key={ri} className={ri % 2 === 0 ? "even" : "odd"}>
                        {FLAT_COLS.map(col => {
                          const isEdit = editCell && editCell.row === ri && editCell.col === col.key;
                          const val = row[col.key];
                          const isNum = col.type === "number";
                          return (
                            <td
                              key={col.key}
                              className={`fcell${isNum ? " fnum" : ""}${isEdit ? " editing" : ""}`}
                              onClick={() => setEditCell({ row: ri, col: col.key })}
                            >
                              {isEdit ? (
                                <input
                                  className="cell-input"
                                  type={isNum ? "number" : "text"}
                                  defaultValue={val}
                                  autoFocus
                                  onBlur={e => {
                                    updateCell(ri, col.key, isNum ? parseFloat(e.target.value) || 0 : e.target.value);
                                    setEditCell(null);
                                  }}
                                  onKeyDown={e => {
                                    if (e.key === "Enter" || e.key === "Tab") e.target.blur();
                                    if (e.key === "Escape") setEditCell(null);
                                  }}
                                />
                              ) : (
                                <span className="cell-display">
                                  {isNum
                                    ? fmtNum(val, val % 1 === 0 ? 0 : 2)
                                    : val || <span className="empty-cell">—</span>}
                                </span>
                              )}
                            </td>
                          );
                        })}
                        <td className="del-col">
                          <button className="del-btn" onClick={() => deleteRow(ri)} title="Delete row">✕</button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="totals-row">
                      <td colSpan={5} className="totals-label">TOTALS</td>
                      <td className="fnum totals-val">
                        {flatRows.reduce((s, r) => s + (parseFloat(r.qtySold) || 0), 0).toLocaleString()}
                      </td>
                      <td className="fnum totals-val">
                        {fmtNum(flatRows.reduce((s, r) => s + (parseFloat(r.grossSales) || 0), 0))}
                      </td>
                      <td className="fnum totals-val">
                        {fmtNum(flatRows.reduce((s, r) => s + (parseFloat(r.unitPrice) || 0), 0))}
                      </td>
                      <td></td>
                      <td></td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          </div>
        </div>
      </div>

      {showImageModal && (
        <ImageUploadModal
          onConfirm={handlePdfConfirm}
          onClose={() => setShowImageModal(false)}
        />
      )}
    </div>
  );
}