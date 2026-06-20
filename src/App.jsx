import { useState, useMemo, useEffect } from "react";
import { ref, push, remove, onValue, set, get } from "firebase/database";
import { db } from "./firebase";

// ─── Constants ───────────────────────────────────────────────────────────────

const TARIFF_GROUPS = {
  R1_450:   { label: "R-1/450 VA",               price: 415 },
  R1_900:   { label: "R-1/900 VA (subsidi)",     price: 605 },
  R1_900NM: { label: "R-1/900 VA (non-subsidi)", price: 1352 },
  R1_1300:  { label: "R-1/1300 VA",              price: 1444.7 },
  R1_2200:  { label: "R-1/2200 VA",              price: 1444.7 },
  R1_3500:  { label: "R-1/3500–5500 VA",         price: 1699.53 },
  R1_6600:  { label: "R-1/6600 VA ke atas",      price: 1699.53 },
};

const ABODEMEN = {
  R1_450: 11000, R1_900: 20000, R1_900NM: 40000, R1_1300: 47000,
  R1_2200: 79000, R1_3500: 116000, R1_6600: 197000,
};

// ─── Helpers ─────────────────────────────────────────────────────────────────

function formatRp(num) {
  if (num >= 1_000_000) {
    return "Rp " + (num / 1_000_000).toFixed(2).replace(".", ",") + " jt";
  }
  return new Intl.NumberFormat("id-ID", {
    style: "currency", currency: "IDR",
    minimumFractionDigits: 0, maximumFractionDigits: 0,
  }).format(num);
}

function formatRpFull(num) {
  return new Intl.NumberFormat("id-ID", {
    style: "currency", currency: "IDR",
    minimumFractionDigits: 0, maximumFractionDigits: 0,
  }).format(num);
}

function formatDate(dateStr) {
  if (!dateStr) return "-";
  return new Date(dateStr).toLocaleDateString("id-ID", {
    day: "2-digit", month: "short", year: "numeric",
  });
}

function formatDateShort(dateStr) {
  if (!dateStr) return "-";
  return new Date(dateStr).toLocaleDateString("id-ID", {
    day: "2-digit", month: "short",
  });
}

// Estimasi angka meteran pada tanggal tertentu, berdasarkan dua pembacaan
// asli terdekat (interpolasi linear). Jika tanggal tepat sama dengan salah
// satu pembacaan, nilai aslinya dipakai langsung (bukan estimasi).
function estimateReadingAt(sortedReadings, dateStr) {
  if (!sortedReadings.length) return null;
  const t = new Date(dateStr).getTime();
  const first = sortedReadings[0];
  const last  = sortedReadings[sortedReadings.length - 1];
  const tFirst = new Date(first.date).getTime();
  const tLast  = new Date(last.date).getTime();

  if (t <= tFirst) {
    return { kwh: first.kwh, exact: t === tFirst, outOfRange: t < tFirst, anchor: first };
  }
  if (t >= tLast) {
    return { kwh: last.kwh, exact: t === tLast, outOfRange: t > tLast, anchor: last };
  }
  for (let i = 0; i < sortedReadings.length - 1; i++) {
    const a = sortedReadings[i], b = sortedReadings[i + 1];
    const ta = new Date(a.date).getTime(), tb = new Date(b.date).getTime();
    if (t === ta) return { kwh: a.kwh, exact: true, outOfRange: false, anchor: a };
    if (t === tb) return { kwh: b.kwh, exact: true, outOfRange: false, anchor: b };
    if (t > ta && t < tb) {
      const frac = (t - ta) / (tb - ta);
      return {
        kwh: a.kwh + frac * (b.kwh - a.kwh),
        exact: false, outOfRange: false,
        between: [a, b],
      };
    }
  }
  return null;
}

// ─── SparkBar ─────────────────────────────────────────────────────────────────

function SparkBar({ data, max }) {
  return (
    <div style={{ display: "flex", alignItems: "flex-end", gap: 3, height: 44 }}>
      {data.map((v, i) => {
        const pct = max > 0 ? v / max : 0;
        const hue = 180 - pct * 60;
        const light = 55 - pct * 15;
        return (
          <div key={i} title={`${v.toFixed(1)} kWh`} style={{
            flex: 1,
            height: `${Math.max(8, pct * 44)}px`,
            background: `hsl(${hue}, 70%, ${light}%)`,
            borderRadius: "3px 3px 0 0",
            transition: "height 0.4s cubic-bezier(.4,0,.2,1)",
            minWidth: 8,
            opacity: 0.85,
          }} />
        );
      })}
    </div>
  );
}

// ─── Icons ───────────────────────────────────────────────────────────────────

const IC = {
  bolt:    <svg width="16" height="16" fill="none" viewBox="0 0 24 24"><path fill="currentColor" d="M13 2L4.09 12.96A1 1 0 005 14.5h5.5v7.5l8.91-10.96A1 1 0 0019 9.5H13.5V2z"/></svg>,
  plus:    <svg width="18" height="18" fill="none" viewBox="0 0 24 24"><path stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" d="M12 5v14M5 12h14"/></svg>,
  trash:   <svg width="15" height="15" fill="none" viewBox="0 0 24 24"><path stroke="currentColor" strokeWidth="2" strokeLinecap="round" d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/></svg>,
  trend:   <svg width="16" height="16" fill="none" viewBox="0 0 24 24"><path stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" d="M3 17l5-5 4 4 9-10"/></svg>,
  wallet:  <svg width="16" height="16" fill="none" viewBox="0 0 24 24"><rect x="2" y="5" width="20" height="15" rx="2" stroke="currentColor" strokeWidth="2"/><path stroke="currentColor" strokeWidth="2" d="M2 10h20"/><circle cx="17" cy="15" r="1.5" fill="currentColor"/></svg>,
  cal:     <svg width="12" height="12" fill="none" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="18" rx="2" stroke="currentColor" strokeWidth="2"/><path stroke="currentColor" strokeWidth="2" strokeLinecap="round" d="M16 2v4M8 2v4M3 10h18"/></svg>,
  note:    <svg width="12" height="12" fill="none" viewBox="0 0 24 24"><path stroke="currentColor" strokeWidth="2" strokeLinecap="round" d="M9 12h6M9 16h4M5 4h14a2 2 0 012 2v14a2 2 0 01-2 2H5a2 2 0 01-2-2V6a2 2 0 012-2z"/></svg>,
  week:    <svg width="14" height="14" fill="none" viewBox="0 0 24 24"><path stroke="currentColor" strokeWidth="2" strokeLinecap="round" d="M3 9h18M3 15h18M9 3v18M15 3v18"/></svg>,
  month:   <svg width="14" height="14" fill="none" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="18" rx="2" stroke="currentColor" strokeWidth="2"/><path stroke="currentColor" strokeWidth="2" strokeLinecap="round" d="M16 2v4M8 2v4M3 10h18"/></svg>,
  gear:    <svg width="15" height="15" fill="none" viewBox="0 0 24 24"><path stroke="currentColor" strokeWidth="2" strokeLinecap="round" d="M12 15a3 3 0 100-6 3 3 0 000 6z"/><path stroke="currentColor" strokeWidth="2" strokeLinecap="round" d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 010 2.83 2 2 0 01-2.83 0l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-4 0v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83-2.83l.06-.06A1.65 1.65 0 004.68 15a1.65 1.65 0 00-1.51-1H3a2 2 0 010-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 012.83-2.83l.06.06A1.65 1.65 0 009 4.68a1.65 1.65 0 001-1.51V3a2 2 0 014 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 2.83l-.06.06A1.65 1.65 0 0019.4 9a1.65 1.65 0 001.51 1H21a2 2 0 010 4h-.09a1.65 1.65 0 00-1.51 1z"/></svg>,
};

// ─── CSS-in-JS base styles ────────────────────────────────────────────────────

const inputStyle = {
  width: "100%", boxSizing: "border-box",
  background: "#081525", border: "1.5px solid #1a3050",
  borderRadius: 10, color: "#c8dff0",
  padding: "13px 14px",
  fontFamily: "'Space Mono', monospace", fontSize: 14,
  outline: "none", WebkitAppearance: "none",
  transition: "border-color 0.2s",
};

const card = {
  background: "#0d1f35", borderRadius: 14,
  border: "1px solid #1a3050",
};

// ─── Main Component ───────────────────────────────────────────────────────────

export default function App() {
  const today = new Date().toISOString().split("T")[0];

  const [readings, setReadings]             = useState([]);
  const [fbStatus, setFbStatus]             = useState("loading");
  const [tariffMode, setTariffMode]         = useState("CUSTOM");
  const [plnTariff, setPlnTariff]           = useState("R1_1300");
  const [customPrice, setCustomPrice]       = useState(2500);
  const [customAbodemen, setCustomAbodemen] = useState(0);
  const [customLabel, setCustomLabel]       = useState("Kontrakan");
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [form, setForm]                     = useState({ date: today, kwh: "", note: "" });
  const [error, setError]                   = useState("");
  const [activeTab, setActiveTab]           = useState("input");
  const [deleteConfirm, setDeleteConfirm]   = useState(null);
  const [showSettings, setShowSettings]     = useState(false);
  const [rangeFrom, setRangeFrom]           = useState("");
  const [rangeTo, setRangeTo]               = useState("");

  const price    = tariffMode === "CUSTOM" ? (customPrice || 0)    : TARIFF_GROUPS[plnTariff].price;
  const abodemen = tariffMode === "CUSTOM" ? (customAbodemen || 0) : ABODEMEN[plnTariff];
  const label    = tariffMode === "CUSTOM" ? (customLabel || "Custom") : TARIFF_GROUPS[plnTariff].label;

  // ── Firebase load/save settings ──────────────────────────────────────────
  useEffect(() => {
    get(ref(db, "settings/tariff")).then(snap => {
      if (snap.exists()) {
        const d = snap.val();
        if (d.tariffMode)             setTariffMode(d.tariffMode);
        if (d.plnTariff)              setPlnTariff(d.plnTariff);
        if (d.customPrice    != null) setCustomPrice(d.customPrice);
        if (d.customAbodemen != null) setCustomAbodemen(d.customAbodemen);
        if (d.customLabel)            setCustomLabel(d.customLabel);
      }
    }).catch(console.warn).finally(() => setSettingsLoaded(true));
  }, []);

  useEffect(() => {
    if (!settingsLoaded) return;
    const t = setTimeout(() => {
      set(ref(db, "settings/tariff"), { tariffMode, plnTariff, customPrice, customAbodemen, customLabel })
        .catch(console.warn);
    }, 800);
    return () => clearTimeout(t);
  }, [tariffMode, plnTariff, customPrice, customAbodemen, customLabel, settingsLoaded]);

  useEffect(() => {
    setFbStatus("loading");
    const unsub = onValue(
      ref(db, "readings"),
      snap => {
        const val = snap.val();
        setReadings(val ? Object.entries(val).map(([id, v]) => ({ id, ...v })) : []);
        setFbStatus("synced");
      },
      err => { console.error(err); setFbStatus("error"); }
    );
    return () => unsub();
  }, []);

  // ── Computed ──────────────────────────────────────────────────────────────
  const sorted = useMemo(() =>
    [...readings].sort((a, b) => new Date(a.date) - new Date(b.date)), [readings]);

  const usages = useMemo(() =>
    sorted.slice(1).map((r, i) => {
      const prev = sorted[i];
      const days = Math.max(1, (new Date(r.date) - new Date(prev.date)) / 86400000);
      const kwh  = r.kwh - prev.kwh;
      const cost = kwh * price + abodemen;
      return { ...r, kwh_used: kwh, days, daily_avg: kwh / days, cost, from: prev.date };
    }),
    [sorted, price, abodemen]
  );

  const avgDailyKwh = usages.length
    ? usages.reduce((s, u) => s + u.daily_avg, 0) / usages.length : 0;
  const avgDailyCost = avgDailyKwh * price;

  const estWeeklyKwh  = avgDailyKwh * 7;
  const estMonthlyKwh = avgDailyKwh * 30;
  const estWeeklyCost  = estWeeklyKwh  * price + (abodemen * 7  / 30);
  const estMonthlyCost = estMonthlyKwh * price + abodemen;
  const estYearlyCost  = estMonthlyCost * 12;

  const latest   = usages[usages.length - 1];
  const avgCost  = usages.length ? usages.reduce((s, u) => s + u.cost, 0) / usages.length : 0;
  const sparkData = usages.map(u => u.kwh_used);
  const sparkMax  = sparkData.length ? Math.max(...sparkData) : 1;

  // Tagihan riil antara dua tanggal pilihan, berbasis data pencatatan asli
  // (bukan rata-rata). Jika tanggal yang dipilih tidak persis cocok dengan
  // tanggal pencatatan, nilainya diinterpolasi dari dua pembacaan terdekat.
  const rangeResult = useMemo(() => {
    if (!rangeFrom || !rangeTo || sorted.length < 2) return null;
    const tFrom = new Date(rangeFrom).getTime();
    const tTo   = new Date(rangeTo).getTime();
    if (isNaN(tFrom) || isNaN(tTo)) return null;
    if (tTo <= tFrom) return { error: "Tanggal akhir harus setelah tanggal awal." };

    const start = estimateReadingAt(sorted, rangeFrom);
    const end   = estimateReadingAt(sorted, rangeTo);
    if (!start || !end) return null;

    const kwhUsed = end.kwh - start.kwh;
    const days    = (tTo - tFrom) / 86400000;
    const cost    = kwhUsed * price + abodemen * (days / 30);

    return { start, end, kwhUsed, days, cost };
  }, [rangeFrom, rangeTo, sorted, price, abodemen]);


  // ── Handlers ──────────────────────────────────────────────────────────────
  async function handleAdd() {
    setError("");
    const kwhVal = parseFloat(form.kwh);
    if (!form.date)                  return setError("Tanggal harus diisi.");
    if (isNaN(kwhVal) || kwhVal < 0) return setError("Angka kWh tidak valid.");
    if (readings.find(r => r.date === form.date))
      return setError("Sudah ada catatan untuk tanggal ini.");
    const last = sorted[sorted.length - 1];
    if (last && kwhVal < last.kwh)
      return setError(`kWh tidak boleh lebih kecil dari ${last.kwh} kWh.`);
    setFbStatus("saving");
    try {
      await push(ref(db, "readings"), { date: form.date, kwh: kwhVal, note: form.note, createdAt: new Date().toISOString() });
      setForm({ date: today, kwh: "", note: "" });
      setActiveTab("history");
    } catch {
      setError("Gagal menyimpan. Cek koneksi.");
      setFbStatus("error");
    }
  }

  async function handleDelete(id) {
    setFbStatus("saving");
    try { await remove(ref(db, `readings/${id}`)); setDeleteConfirm(null); }
    catch { setFbStatus("error"); }
  }

  // ─────────────────────────────────────────────────────────────────────────
  return (
    <div style={{
      minHeight: "100dvh",
      background: "#060f1e",
      backgroundImage: "radial-gradient(ellipse at 20% 0%,rgba(0,180,130,.1) 0%,transparent 50%),radial-gradient(ellipse at 80% 100%,rgba(0,120,255,.08) 0%,transparent 50%)",
      fontFamily: "'Space Mono',monospace",
      color: "#c8dff0",
      paddingBottom: 40,
    }}>
      <link href="https://fonts.googleapis.com/css2?family=Space+Mono:wght@400;700&family=Syne:wght@400;700;800&display=swap" rel="stylesheet"/>

      {/* ── HEADER ─────────────────────────────────────────────────────── */}
      <div style={{
        position: "sticky", top: 0, zIndex: 100,
        background: "rgba(6,15,30,.94)",
        backdropFilter: "blur(16px)", WebkitBackdropFilter: "blur(16px)",
        borderBottom: "1px solid rgba(26,48,80,.8)",
        padding: "10px 16px",
      }}>
        <div style={{ maxWidth: 480, margin: "0 auto", display: "flex", alignItems: "center", gap: 10 }}>
          {/* Logo */}
          <div style={{
            width: 36, height: 36, borderRadius: 10, flexShrink: 0,
            background: "linear-gradient(135deg,#00d4aa,#0077ff)",
            display: "flex", alignItems: "center", justifyContent: "center", color: "#fff",
          }}>{IC.bolt}</div>

          {/* Title */}
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontFamily: "'Syne',sans-serif", fontSize: 16, fontWeight: 800, color: "#e8f4ff", letterSpacing: "-0.02em", whiteSpace: "nowrap" }}>
              KWH Tracker
            </div>
            <div style={{ fontSize: 9, color: "#4a7a96", letterSpacing: "0.07em" }}>PENCATAT LISTRIK PLN</div>
          </div>

          {/* Status dot */}
          <div style={{ display: "flex", alignItems: "center", gap: 5, flexShrink: 0 }}>
            <span style={{
              width: 6, height: 6, borderRadius: "50%", display: "inline-block",
              background: fbStatus === "synced" ? "#00d4aa" : fbStatus === "saving" ? "#f59e0b" : fbStatus === "error" ? "#ff8080" : "#4a7a96",
              boxShadow: fbStatus === "synced" ? "0 0 6px #00d4aa" : "none",
            }}/>
            <span style={{ fontSize: 10, color: "#4a7a96", whiteSpace: "nowrap" }}>
              {fbStatus === "synced" ? "Tersimpan" : fbStatus === "saving" ? "Menyimpan" : fbStatus === "error" ? "Error" : "Memuat"}
            </span>
          </div>

          {/* Settings button */}
          <button onClick={() => setShowSettings(s => !s)} style={{
            background: showSettings ? "rgba(0,212,170,.15)" : "rgba(255,255,255,.05)",
            border: `1px solid ${showSettings ? "#00d4aa" : "#1a3050"}`,
            borderRadius: 8, color: showSettings ? "#00d4aa" : "#6b8fa8",
            padding: "7px 10px", cursor: "pointer",
            fontFamily: "'Space Mono',monospace", fontSize: 11,
            display: "flex", alignItems: "center", gap: 5, flexShrink: 0,
            transition: "all 0.2s",
          }}>
            {IC.gear}
            <span style={{ display: "none" }}>Tarif</span>
            {showSettings ? "✕" : "Tarif"}
          </button>
        </div>
      </div>

      <div style={{ maxWidth: 480, margin: "0 auto", padding: "0 14px" }}>

        {/* ── SETTINGS PANEL ───────────────────────────────────────────── */}
        {showSettings && (
          <div style={{ ...card, marginTop: 14, padding: 16 }}>
            <div style={{ fontSize: 11, color: "#4a7a96", letterSpacing: "0.08em", marginBottom: 12 }}>⚙ PENGATURAN TARIF</div>
            <div style={{ display: "flex", gap: 6, marginBottom: 14 }}>
              {[["CUSTOM","⚡ Custom"],["PLN","🏛 PLN"]].map(([m, l]) => (
                <button key={m} onClick={() => setTariffMode(m)} style={{
                  flex: 1, padding: "10px 0", borderRadius: 10, cursor: "pointer",
                  fontFamily: "'Space Mono',monospace", fontSize: 12, fontWeight: 700,
                  background: tariffMode === m ? "linear-gradient(135deg,#00d4aa,#0099cc)" : "#081525",
                  color: tariffMode === m ? "#0a1628" : "#4a7a96",
                  border: tariffMode === m ? "none" : "1px solid #1a3050",
                  transition: "all 0.2s",
                }}>{l}</button>
              ))}
            </div>

            {tariffMode === "CUSTOM" ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <div>
                  <label style={{ fontSize: 10, color: "#4a7a96", display: "block", marginBottom: 5 }}>LABEL LOKASI</label>
                  <input type="text" value={customLabel} onChange={e => setCustomLabel(e.target.value)} placeholder="cth. Kontrakan" style={inputStyle}/>
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                  <div>
                    <label style={{ fontSize: 10, color: "#4a7a96", display: "block", marginBottom: 5 }}>HARGA/kWh (Rp)</label>
                    <input type="number" inputMode="numeric" value={customPrice} min="0"
                      onChange={e => setCustomPrice(Math.max(0, parseFloat(e.target.value)||0))} style={inputStyle}/>
                  </div>
                  <div>
                    <label style={{ fontSize: 10, color: "#4a7a96", display: "block", marginBottom: 5 }}>BIAYA TETAP (Rp)</label>
                    <input type="number" inputMode="numeric" value={customAbodemen} min="0" placeholder="0"
                      onChange={e => setCustomAbodemen(Math.max(0, parseFloat(e.target.value)||0))} style={inputStyle}/>
                  </div>
                </div>
                <div style={{ background: "#081525", borderRadius: 8, padding: "9px 12px", border: "1px solid #1a3050", fontSize: 12 }}>
                  <span style={{ color: "#e8f4ff" }}>{customLabel||"Custom"}</span>
                  <span style={{ color: "#4a7a96" }}> · </span>
                  <span style={{ color: "#00d4aa", fontWeight: 700 }}>{formatRpFull(price)}/kWh</span>
                  {abodemen > 0 && <span style={{ color: "#4a7a96" }}> + <span style={{ color: "#f59e0b" }}>{formatRpFull(abodemen)}</span> tetap</span>}
                </div>
              </div>
            ) : (
              <select value={plnTariff} onChange={e => setPlnTariff(e.target.value)} style={{ ...inputStyle, fontSize: 12 }}>
                {Object.entries(TARIFF_GROUPS).map(([k, v]) => (
                  <option key={k} value={k}>{v.label} — {formatRpFull(v.price)}/kWh</option>
                ))}
              </select>
            )}
          </div>
        )}

        {/* ── LOADING ─────────────────────────────────────────────────── */}
        {fbStatus === "loading" && readings.length === 0 && (
          <div style={{ ...card, marginTop: 14, padding: 24, textAlign: "center" }}>
            <div style={{ fontSize: 13, color: "#4a7a96" }}>⟳ Memuat data Firebase...</div>
          </div>
        )}

        {/* ── STAT CARDS ──────────────────────────────────────────────── */}
        {usages.length > 0 && (
          <div style={{ marginTop: 14, display: "flex", flexDirection: "column", gap: 10 }}>

            {/* Row 1: 2 kolom */}
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              {/* Pemakaian terakhir */}
              <div style={{ ...card, padding: 14 }}>
                <div style={{ color: "#00d4aa", marginBottom: 6 }}>{IC.bolt}</div>
                <div style={{ fontSize: 10, color: "#4a7a96", letterSpacing: "0.06em", marginBottom: 4 }}>PEMAKAIAN TERAKHIR</div>
                <div style={{ fontFamily: "'Syne',sans-serif", fontWeight: 800, fontSize: 20, color: "#e8f4ff", lineHeight: 1 }}>
                  {latest?.kwh_used?.toFixed(1)}
                  <span style={{ fontSize: 12, fontWeight: 400, color: "#4a7a96", marginLeft: 3 }}>kWh</span>
                </div>
                <div style={{ fontSize: 10, color: "#3a6070", marginTop: 5, lineHeight: 1.5 }}>
                  {latest?.days} hari<br/>
                  {formatDateShort(latest?.from)} – {formatDateShort(latest?.date)}
                </div>
              </div>

              {/* Rata-rata harian */}
              <div style={{ ...card, padding: 14 }}>
                <div style={{ color: "#0099ff", marginBottom: 6 }}>{IC.trend}</div>
                <div style={{ fontSize: 10, color: "#4a7a96", letterSpacing: "0.06em", marginBottom: 4 }}>RATA-RATA HARIAN</div>
                <div style={{ fontFamily: "'Syne',sans-serif", fontWeight: 800, fontSize: 20, color: "#e8f4ff", lineHeight: 1 }}>
                  {avgDailyKwh.toFixed(2)}
                  <span style={{ fontSize: 12, fontWeight: 400, color: "#4a7a96", marginLeft: 3 }}>kWh</span>
                </div>
                <div style={{ fontSize: 10, color: "#3a6070", marginTop: 5, lineHeight: 1.5 }}>
                  per hari<br/>
                  {formatRp(avgDailyCost)}/hari
                </div>
              </div>
            </div>

            {/* Row 2: estimasi mingguan & bulanan */}
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              <EstCard
                icon={IC.week} color="#a78bfa"
                label="EST. MINGGUAN"
                kwh={estWeeklyKwh.toFixed(1)}
                cost={estWeeklyCost}
                sub="7 hari"
              />
              <EstCard
                icon={IC.month} color="#34d399"
                label="EST. BULANAN"
                kwh={estMonthlyKwh.toFixed(1)}
                cost={estMonthlyCost}
                sub="30 hari"
              />
            </div>

            {/* Row 3: tagihan full-width */}
            <div style={{ ...card, padding: 16 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
                <div>
                  <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 4 }}>
                    <span style={{ color: "#f59e0b" }}>{IC.wallet}</span>
                    <span style={{ fontSize: 10, color: "#4a7a96", letterSpacing: "0.06em" }}>ESTIMASI TAGIHAN</span>
                  </div>
                  <div style={{ fontSize: 10, color: "#3a6070", marginBottom: 4 }}>Rata-rata per periode</div>
                  <div style={{ fontFamily: "'Syne',sans-serif", fontWeight: 800, fontSize: 24, color: "#f59e0b" }}>
                    {formatRpFull(avgCost)}
                  </div>
                </div>
                <div style={{ textAlign: "right" }}>
                  <div style={{ fontSize: 10, color: "#3a6070", marginBottom: 4 }}>Proyeksi Tahunan</div>
                  <div style={{ fontFamily: "'Syne',sans-serif", fontWeight: 700, fontSize: 18, color: "#e8f4ff" }}>
                    {formatRp(estYearlyCost)}
                  </div>
                  <div style={{ fontSize: 10, color: "#3a6070", marginTop: 4 }}>{label}</div>
                  <div style={{ fontSize: 10, color: "#3a6070" }}>{formatRpFull(price)}/kWh</div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ── SPARKBAR ────────────────────────────────────────────────── */}
        {sparkData.length > 1 && (
          <div style={{ ...card, padding: 14, marginTop: 10 }}>
            <div style={{ fontSize: 10, color: "#4a7a96", letterSpacing: "0.08em", marginBottom: 10 }}>TREN PEMAKAIAN (kWh/periode)</div>
            <SparkBar data={sparkData} max={sparkMax}/>
            <div style={{ display: "flex", justifyContent: "space-between", marginTop: 6, fontSize: 10, color: "#3a6070" }}>
              <span>{formatDateShort(usages[0]?.from)}</span>
              <span>{formatDateShort(usages[usages.length-1]?.date)}</span>
            </div>
          </div>
        )}

        {/* ── TABS ────────────────────────────────────────────────────── */}
        <div style={{
          display: "flex", gap: 0, marginTop: 14, marginBottom: 12,
          background: "#0d1f35", borderRadius: 12, padding: 4,
          border: "1px solid #1a3050",
        }}>
          {[["input","＋ Input"],["history","Riwayat"],["bill","Tagihan"]].map(([t, l]) => (
            <button key={t} onClick={() => setActiveTab(t)} style={{
              flex: 1, padding: "11px 4px", borderRadius: 9, border: "none",
              cursor: "pointer",
              fontFamily: "'Space Mono',monospace", fontSize: 12, fontWeight: 600,
              background: activeTab === t ? "#00d4aa" : "transparent",
              color:      activeTab === t ? "#0a1628" : "#6b8fa8",
              transition: "all 0.2s", whiteSpace: "nowrap",
            }}>{l}</button>
          ))}
        </div>

        {/* ── TAB: INPUT ──────────────────────────────────────────────── */}
        {activeTab === "input" && (
          <div style={{ ...card, padding: 16 }}>
            <div style={{ fontSize: 11, color: "#4a7a96", letterSpacing: "0.08em", marginBottom: 14 }}>CATAT PEMBACAAN METERAN</div>

            <div style={{ marginBottom: 12 }}>
              <label style={{ fontSize: 11, color: "#4a7a96", display: "block", marginBottom: 6 }}>TANGGAL BACA</label>
              <input type="date" value={form.date} max={today}
                onChange={e => setForm(f => ({...f, date: e.target.value}))} style={inputStyle}/>
            </div>

            <div style={{ marginBottom: 12 }}>
              <label style={{ fontSize: 11, color: "#4a7a96", display: "block", marginBottom: 6 }}>ANGKA kWh METERAN</label>
              <input type="number" inputMode="decimal" placeholder="cth. 5124"
                value={form.kwh} min="0"
                onChange={e => setForm(f => ({...f, kwh: e.target.value}))}
                style={{ ...inputStyle, fontSize: 24, fontWeight: 700, color: "#00d4aa", padding: "14px" }}/>
            </div>

            <div style={{ marginBottom: 14 }}>
              <label style={{ fontSize: 11, color: "#4a7a96", display: "block", marginBottom: 6 }}>CATATAN (opsional)</label>
              <input type="text" placeholder="cth. setelah lebaran, AC baru..."
                value={form.note}
                onChange={e => setForm(f => ({...f, note: e.target.value}))} style={inputStyle}/>
            </div>

            {sorted.length > 0 && (
              <div style={{ background: "#081525", borderRadius: 10, padding: "10px 14px", marginBottom: 12, border: "1px solid #1a3050", fontSize: 12, lineHeight: 1.6 }}>
                <span style={{ color: "#4a7a96" }}>Pembacaan terakhir: </span>
                <span style={{ color: "#00d4aa", fontWeight: 700 }}>{sorted[sorted.length-1].kwh} kWh</span>
                <span style={{ color: "#3a6070" }}> · {formatDate(sorted[sorted.length-1].date)}</span>
              </div>
            )}

            {error && (
              <div style={{ background: "rgba(255,80,80,.1)", border: "1px solid rgba(255,80,80,.3)", borderRadius: 10, padding: "10px 14px", marginBottom: 12, fontSize: 12, color: "#ff8080", lineHeight: 1.5 }}>
                ⚠ {error}
              </div>
            )}

            <button onClick={handleAdd} disabled={fbStatus === "saving"} style={{
              width: "100%", padding: "14px", borderRadius: 12, border: "none",
              cursor: fbStatus === "saving" ? "not-allowed" : "pointer",
              background: fbStatus === "saving" ? "#1a3050" : "linear-gradient(135deg,#00d4aa,#0099cc)",
              color: fbStatus === "saving" ? "#4a7a96" : "#060f1e",
              fontFamily: "'Syne',sans-serif", fontWeight: 800, fontSize: 15,
              display: "flex", alignItems: "center", justifyContent: "center", gap: 8,
              transition: "all 0.2s", WebkitTapHighlightColor: "transparent",
            }}>
              {fbStatus === "saving" ? "⟳ Menyimpan..." : <>{IC.plus} SIMPAN PEMBACAAN</>}
            </button>
          </div>
        )}

        {/* ── TAB: HISTORY ────────────────────────────────────────────── */}
        {activeTab === "history" && (
          <div style={{ ...card, overflow: "hidden" }}>
            <div style={{ padding: "12px 16px", fontSize: 11, color: "#4a7a96", letterSpacing: "0.08em", borderBottom: "1px solid #1a3050" }}>
              RIWAYAT — {sorted.length} DATA TERSIMPAN
            </div>
            {sorted.length === 0 ? (
              <div style={{ padding: 40, textAlign: "center", color: "#3a6070", fontSize: 13 }}>
                {fbStatus === "loading" ? "Memuat..." : "Belum ada data. Tambahkan pembacaan pertama."}
              </div>
            ) : (
              [...sorted].reverse().map((r, idx) => {
                const usage   = usages.find(u => u.id === r.id);
                const isFirst = sorted[0].id === r.id;
                const isDel   = deleteConfirm === r.id;
                return (
                  <div key={r.id} style={{
                    padding: "14px 16px",
                    borderBottom: "1px solid rgba(26,48,80,.5)",
                    background: isDel ? "rgba(255,80,80,.05)" : idx%2===0 ? "transparent" : "rgba(255,255,255,.01)",
                  }}>
                    <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                          <span style={{ fontFamily: "'Syne',sans-serif", fontWeight: 700, fontSize: 18, color: "#e8f4ff" }}>
                            {r.kwh.toLocaleString("id-ID")} kWh
                          </span>
                          {isFirst && (
                            <span style={{ fontSize: 9, background: "rgba(0,212,170,.15)", color: "#00d4aa", borderRadius: 4, padding: "2px 7px" }}>AWAL</span>
                          )}
                        </div>
                        <div style={{ fontSize: 11, color: "#4a7a96", marginTop: 3, display: "flex", alignItems: "center", gap: 5 }}>
                          {IC.cal} {formatDate(r.date)}
                        </div>
                        {r.note && (
                          <div style={{ fontSize: 11, color: "#3a6070", marginTop: 2, display: "flex", alignItems: "center", gap: 4 }}>
                            {IC.note} {r.note}
                          </div>
                        )}
                        {usage && (
                          <div style={{ marginTop: 7, padding: "7px 10px", background: "rgba(0,170,136,.08)", borderRadius: 8, display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                            <span style={{ fontSize: 12, color: "#00aa88" }}>↑ {usage.kwh_used.toFixed(1)} kWh</span>
                            <span style={{ fontSize: 11, color: "#3a6070" }}>{usage.days} hari</span>
                            <span style={{ fontSize: 13, color: "#f59e0b", fontWeight: 700 }}>{formatRpFull(usage.cost)}</span>
                          </div>
                        )}
                      </div>
                      <div style={{ flexShrink: 0 }}>
                        {isDel ? (
                          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                            <button onClick={() => handleDelete(r.id)} style={{ background: "rgba(255,80,80,.2)", border: "1px solid rgba(255,80,80,.4)", borderRadius: 8, color: "#ff8080", padding: "8px 12px", cursor: "pointer", fontSize: 11, fontFamily: "'Space Mono',monospace" }}>Hapus</button>
                            <button onClick={() => setDeleteConfirm(null)} style={{ background: "rgba(255,255,255,.05)", border: "1px solid #1a3050", borderRadius: 8, color: "#6b8fa8", padding: "8px 12px", cursor: "pointer", fontSize: 11, fontFamily: "'Space Mono',monospace" }}>Batal</button>
                          </div>
                        ) : (
                          <button onClick={() => setDeleteConfirm(r.id)} style={{ background: "transparent", border: "1px solid #1a3050", borderRadius: 8, color: "#3a6070", padding: "9px 10px", cursor: "pointer" }}>
                            {IC.trash}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* ── TAB: BILL ───────────────────────────────────────────────── */}
        {activeTab === "bill" && (
          <div>
            {/* Cek tagihan riil antar dua tanggal */}
            <div style={{ ...card, padding: 16, marginBottom: 12 }}>
              <div style={{ fontSize: 11, color: "#4a7a96", letterSpacing: "0.08em", marginBottom: 4 }}>
                CEK TAGIHAN RIIL ANTAR TANGGAL
              </div>
              <div style={{ fontSize: 11, color: "#3a6070", marginBottom: 14, lineHeight: 1.5 }}>
                Pilih dua tanggal bebas — dihitung dari pencatatan kWh asli, bukan rata-rata.
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 12 }}>
                <div>
                  <label style={{ fontSize: 10, color: "#4a7a96", display: "block", marginBottom: 5 }}>DARI TANGGAL</label>
                  <input type="date" value={rangeFrom} max={today}
                    onChange={e => setRangeFrom(e.target.value)} style={inputStyle}/>
                </div>
                <div>
                  <label style={{ fontSize: 10, color: "#4a7a96", display: "block", marginBottom: 5 }}>SAMPAI TANGGAL</label>
                  <input type="date" value={rangeTo} max={today}
                    onChange={e => setRangeTo(e.target.value)} style={inputStyle}/>
                </div>
              </div>

              {sorted.length < 2 && (
                <div style={{ fontSize: 12, color: "#3a6070" }}>Perlu minimal 2 data pencatatan untuk menghitung tagihan riil.</div>
              )}

              {rangeResult?.error && (
                <div style={{ background: "rgba(255,80,80,.1)", border: "1px solid rgba(255,80,80,.3)", borderRadius: 10, padding: "10px 14px", fontSize: 12, color: "#ff8080" }}>
                  ⚠ {rangeResult.error}
                </div>
              )}

              {rangeResult && !rangeResult.error && (
                <div>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", marginBottom: 12 }}>
                    <div>
                      <div style={{ fontSize: 10, color: "#3a6070", marginBottom: 2 }}>PEMAKAIAN RIIL</div>
                      <div style={{ fontFamily: "'Syne',sans-serif", fontWeight: 800, fontSize: 26, color: "#00d4aa", lineHeight: 1 }}>
                        {rangeResult.kwhUsed.toFixed(1)}
                        <span style={{ fontSize: 13, fontWeight: 400, color: "#4a7a96", marginLeft: 3 }}>kWh</span>
                      </div>
                      <div style={{ fontSize: 11, color: "#3a6070", marginTop: 3 }}>{rangeResult.days.toFixed(0)} hari</div>
                    </div>
                    <div style={{ textAlign: "right" }}>
                      <div style={{ fontSize: 10, color: "#3a6070", marginBottom: 2 }}>ESTIMASI TAGIHAN</div>
                      <div style={{ fontFamily: "'Syne',sans-serif", fontWeight: 800, fontSize: 22, color: "#f59e0b", lineHeight: 1 }}>
                        {formatRpFull(rangeResult.cost)}
                      </div>
                      {abodemen > 0 && (
                        <div style={{ fontSize: 10, color: "#3a6070", marginTop: 2 }}>
                          termasuk {formatRp(abodemen * (rangeResult.days / 30))} biaya tetap (prorata)
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Detail angka meteran awal & akhir */}
                  <div style={{ background: "#081525", borderRadius: 10, padding: "10px 14px", border: "1px solid #1a3050", fontSize: 12, lineHeight: 1.7 }}>
                    <div>
                      <span style={{ color: "#4a7a96" }}>Meteran {formatDate(rangeFrom)}: </span>
                      <span style={{ color: "#e8f4ff", fontWeight: 700 }}>{rangeResult.start.kwh.toFixed(rangeResult.start.exact ? 0 : 1)} kWh</span>
                      {!rangeResult.start.exact && !rangeResult.start.outOfRange && (
                        <span style={{ color: "#3a6070" }}> (interpolasi)</span>
                      )}
                      {rangeResult.start.outOfRange && (
                        <span style={{ color: "#f59e0b" }}> (di luar data, pakai pembacaan terdekat)</span>
                      )}
                    </div>
                    <div>
                      <span style={{ color: "#4a7a96" }}>Meteran {formatDate(rangeTo)}: </span>
                      <span style={{ color: "#e8f4ff", fontWeight: 700 }}>{rangeResult.end.kwh.toFixed(rangeResult.end.exact ? 0 : 1)} kWh</span>
                      {!rangeResult.end.exact && !rangeResult.end.outOfRange && (
                        <span style={{ color: "#3a6070" }}> (interpolasi)</span>
                      )}
                      {rangeResult.end.outOfRange && (
                        <span style={{ color: "#f59e0b" }}> (di luar data, pakai pembacaan terdekat)</span>
                      )}
                    </div>
                  </div>

                  {(rangeResult.start.outOfRange || rangeResult.end.outOfRange) && (
                    <div style={{ fontSize: 11, color: "#3a6070", marginTop: 8, lineHeight: 1.5 }}>
                      ⓘ Tanggal yang dipilih ada di luar rentang data tersimpan ({formatDate(sorted[0].date)} – {formatDate(sorted[sorted.length-1].date)}), jadi nilainya disamakan dengan pembacaan terdekat — bukan estimasi pemakaian sesungguhnya.
                    </div>
                  )}
                  {!rangeResult.start.exact && !rangeResult.start.outOfRange && (
                    <div style={{ fontSize: 11, color: "#3a6070", marginTop: 8, lineHeight: 1.5 }}>
                      ⓘ Angka meteran diinterpolasi secara linear dari dua pembacaan asli terdekat (asumsi pemakaian rata di antaranya), karena tidak ada pencatatan tepat pada tanggal tersebut.
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Estimasi ringkas */}
            {usages.length > 0 && (
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8, marginBottom: 12 }}>
                {[
                  { label: "Harian",   kwh: avgDailyKwh.toFixed(2),   cost: avgDailyCost,   color: "#6ee7b7" },
                  { label: "Mingguan", kwh: estWeeklyKwh.toFixed(1),  cost: estWeeklyCost,  color: "#a78bfa" },
                  { label: "Bulanan",  kwh: estMonthlyKwh.toFixed(1), cost: estMonthlyCost, color: "#34d399" },
                ].map(s => (
                  <div key={s.label} style={{ ...card, padding: "12px 10px", textAlign: "center" }}>
                    <div style={{ fontSize: 10, color: "#4a7a96", marginBottom: 6 }}>{s.label.toUpperCase()}</div>
                    <div style={{ fontFamily: "'Syne',sans-serif", fontWeight: 800, fontSize: 14, color: s.color, lineHeight: 1.1 }}>{s.kwh} kWh</div>
                    <div style={{ fontSize: 11, color: "#f59e0b", fontWeight: 700, marginTop: 4 }}>{formatRp(s.cost)}</div>
                  </div>
                ))}
              </div>
            )}


            <div style={{ ...card, overflow: "hidden" }}>
              <div style={{ padding: "12px 16px", fontSize: 11, color: "#4a7a96", letterSpacing: "0.08em", borderBottom: "1px solid #1a3050" }}>
                RIWAYAT TAGIHAN · {formatRpFull(price)}/kWh
              </div>

              {usages.length === 0 ? (
                <div style={{ padding: 40, textAlign: "center", color: "#3a6070", fontSize: 13 }}>
                  Perlu minimal 2 data untuk menghitung tagihan.
                </div>
              ) : (
                <div>
                  {[...usages].reverse().map(u => (
                    <div key={u.id} style={{ padding: "14px 16px", borderBottom: "1px solid rgba(26,48,80,.5)" }}>
                      {/* Tanggal */}
                      <div style={{ fontSize: 11, color: "#4a7a96", marginBottom: 8, display: "flex", alignItems: "center", gap: 5 }}>
                        {IC.cal}
                        <span>{formatDateShort(u.from)} → {formatDateShort(u.date)}</span>
                        <span style={{ color: "#3a6070" }}>({u.days} hr)</span>
                      </div>
                      {/* pemakaian + estimasi */}
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end" }}>
                        <div>
                          <div style={{ fontSize: 10, color: "#3a6070", marginBottom: 2 }}>PEMAKAIAN</div>
                          <div style={{ fontFamily: "'Syne',sans-serif", fontWeight: 800, fontSize: 22, color: "#00d4aa", lineHeight: 1 }}>
                            {u.kwh_used.toFixed(1)}
                            <span style={{ fontSize: 13, fontWeight: 400, color: "#4a7a96", marginLeft: 3 }}>kWh</span>
                          </div>
                          <div style={{ fontSize: 11, color: "#3a6070", marginTop: 3 }}>{u.daily_avg.toFixed(2)} kWh/hari</div>
                        </div>
                        <div style={{ textAlign: "right" }}>
                          <div style={{ fontSize: 10, color: "#3a6070", marginBottom: 2 }}>ESTIMASI</div>
                          <div style={{ fontFamily: "'Syne',sans-serif", fontWeight: 800, fontSize: 20, color: "#f59e0b", lineHeight: 1 }}>
                            {formatRpFull(u.cost)}
                          </div>
                          {abodemen > 0 && (
                            <div style={{ fontSize: 10, color: "#3a6070", marginTop: 2 }}>termasuk {formatRp(abodemen)} tetap</div>
                          )}
                        </div>
                      </div>
                      {/* Progress bar */}
                      <div style={{ height: 3, background: "#0a1628", borderRadius: 2, overflow: "hidden", marginTop: 10 }}>
                        <div style={{
                          height: "100%", borderRadius: 2,
                          background: "linear-gradient(90deg,#00d4aa,#f59e0b)",
                          width: `${Math.min(100, (u.kwh_used/(sparkMax||1))*100)}%`,
                          transition: "width .5s",
                        }}/>
                      </div>
                      {u.note && <div style={{ marginTop: 6, fontSize: 11, color: "#3a6070", display: "flex", alignItems: "center", gap: 4 }}>{IC.note} {u.note}</div>}
                    </div>
                  ))}

                  {/* Summary */}
                  <div style={{ padding: 16, background: "#081525", borderTop: "1px solid #1a3050" }}>
                    <div style={{ fontSize: 11, color: "#4a7a96", letterSpacing: "0.06em", marginBottom: 10 }}>RINGKASAN ESTIMASI</div>
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                      {[
                        { label: "Rata-rata/Periode", val: formatRpFull(avgCost), color: "#e8f4ff" },
                        { label: "Proyeksi Tahunan",  val: formatRp(estYearlyCost), color: "#f59e0b" },
                      ].map(s => (
                        <div key={s.label} style={{ ...card, padding: 12 }}>
                          <div style={{ fontSize: 10, color: "#3a6070", marginBottom: 4 }}>{s.label}</div>
                          <div style={{ fontFamily: "'Syne',sans-serif", fontWeight: 800, fontSize: 15, color: s.color }}>{s.val}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ── FOOTER ──────────────────────────────────────────────────── */}
        <div style={{ marginTop: 20, textAlign: "center", fontSize: 10, color: "#1e3550", lineHeight: 1.7 }}>
          {tariffMode === "CUSTOM" ? `Mode custom · ${formatRpFull(price)}/kWh` : "Tarif berdasarkan PERPRES & Keputusan Direksi PLN"}<br/>
          Estimasi tidak mengikat
        </div>
      </div>
    </div>
  );
}

// ─── EstCard ─────────────────────────────────────────────────────────────────
function EstCard({ icon, color, label, kwh, cost, sub }) {
  return (
    <div style={{ background: "#0d1f35", borderRadius: 14, padding: 14, border: "1px solid #1a3050" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 6 }}>
        <span style={{ color }}>{icon}</span>
        <span style={{ fontSize: 10, color: "#4a7a96", letterSpacing: "0.06em" }}>{label}</span>
      </div>
      <div style={{ fontFamily: "'Syne',sans-serif", fontWeight: 800, fontSize: 18, color: "#e8f4ff", lineHeight: 1 }}>
        {kwh}
        <span style={{ fontSize: 12, fontWeight: 400, color: "#4a7a96", marginLeft: 3 }}>kWh</span>
      </div>
      <div style={{ fontFamily: "'Syne',sans-serif", fontWeight: 700, fontSize: 15, color: color, marginTop: 4 }}>
        {formatRpFull(cost)}
      </div>
      <div style={{ fontSize: 10, color: "#3a6070", marginTop: 2 }}>{sub}</div>
    </div>
  );
}
