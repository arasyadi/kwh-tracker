import { useState, useMemo, useEffect } from "react";
import {
  ref, push, remove, onValue, set, get
} from "firebase/database";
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

// ─── Sub-components ──────────────────────────────────────────────────────────

function SparkBar({ data, max }) {
  return (
    <div style={{ display: "flex", alignItems: "flex-end", gap: 2, height: 36 }}>
      {data.map((v, i) => (
        <div key={i} title={`${v.toFixed(1)} kWh`} style={{
          flex: 1,
          height: max > 0 ? `${Math.max(4, (v / max) * 36)}px` : "4px",
          background: `hsl(${180 - (v / max) * 60}, 70%, ${55 - (v / max) * 15}%)`,
          borderRadius: "2px 2px 0 0",
          transition: "height 0.4s cubic-bezier(.4,0,.2,1)",
        }} />
      ))}
    </div>
  );
}

function StatusBadge({ status }) {
  const map = {
    loading: { color: "#4a7a96", text: "● Memuat data..." },
    synced:  { color: "#00d4aa", text: "● Tersimpan di cloud" },
    saving:  { color: "#f59e0b", text: "● Menyimpan..." },
    error:   { color: "#ff8080", text: "● Gagal terhubung ke Firebase" },
  };
  const s = map[status] || map.synced;
  return <span style={{ fontSize: 10, color: s.color, letterSpacing: "0.05em" }}>{s.text}</span>;
}

// ─── Icons ───────────────────────────────────────────────────────────────────

const ICON = {
  bolt:     <svg width="16" height="16" fill="none" viewBox="0 0 24 24"><path fill="currentColor" d="M13 2L4.09 12.96A1 1 0 005 14.5h5.5v7.5l8.91-10.96A1 1 0 0019 9.5H13.5V2z"/></svg>,
  plus:     <svg width="16" height="16" fill="none" viewBox="0 0 24 24"><path stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" d="M12 5v14M5 12h14"/></svg>,
  trash:    <svg width="14" height="14" fill="none" viewBox="0 0 24 24"><path stroke="currentColor" strokeWidth="2" strokeLinecap="round" d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/></svg>,
  trend:    <svg width="16" height="16" fill="none" viewBox="0 0 24 24"><path stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" d="M3 17l5-5 4 4 9-10"/></svg>,
  wallet:   <svg width="16" height="16" fill="none" viewBox="0 0 24 24"><rect x="2" y="5" width="20" height="15" rx="2" stroke="currentColor" strokeWidth="2"/><path stroke="currentColor" strokeWidth="2" d="M2 10h20"/><circle cx="17" cy="15" r="1.5" fill="currentColor"/></svg>,
  calendar: <svg width="14" height="14" fill="none" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="18" rx="2" stroke="currentColor" strokeWidth="2"/><path stroke="currentColor" strokeWidth="2" strokeLinecap="round" d="M16 2v4M8 2v4M3 10h18"/></svg>,
  cloud:    <svg width="14" height="14" fill="none" viewBox="0 0 24 24"><path stroke="currentColor" strokeWidth="2" strokeLinecap="round" d="M3 15a4 4 0 004 4h10a4 4 0 001-7.9A6 6 0 106.4 9.4 4 4 0 003 15z"/></svg>,
};

// ─── Styles ──────────────────────────────────────────────────────────────────

const inputStyle = {
  width: "100%", boxSizing: "border-box",
  background: "#081525", border: "1px solid #1a3050",
  borderRadius: 8, color: "#c8dff0", padding: "9px 12px",
  fontFamily: "'Space Mono', monospace", fontSize: 13, outline: "none",
};

const miniBtn = {
  background: "rgba(255,255,255,0.05)", border: "1px solid #1a3050",
  borderRadius: 7, color: "#6b8fa8", padding: "5px 9px",
  cursor: "pointer", fontSize: 12, fontFamily: "'Space Mono', monospace",
  display: "flex", alignItems: "center", gap: 4, transition: "all 0.2s",
};

// ─── Main Component ───────────────────────────────────────────────────────────

export default function ElectricityTracker() {
  const today = new Date().toISOString().split("T")[0];

  // Firebase state
  const [readings, setReadings] = useState([]);
  const [fbStatus, setFbStatus] = useState("loading");

  // Tariff settings
  const [tariffMode, setTariffMode]           = useState("CUSTOM");
  const [plnTariff, setPlnTariff]             = useState("R1_1300");
  const [customPrice, setCustomPrice]         = useState(2500);
  const [customAbodemen, setCustomAbodemen]   = useState(0);
  const [customLabel, setCustomLabel]         = useState("Kontrakan");
  const [settingsLoaded, setSettingsLoaded]   = useState(false);

  // UI state
  const [form, setForm]                       = useState({ date: today, kwh: "", note: "" });
  const [error, setError]                     = useState("");
  const [activeTab, setActiveTab]             = useState("input");
  const [deleteConfirm, setDeleteConfirm]     = useState(null);

  // ── Derived ────────────────────────────────────────────────────────────────
  const effectivePrice    = tariffMode === "CUSTOM" ? (customPrice || 0)     : TARIFF_GROUPS[plnTariff].price;
  const effectiveAbodemen = tariffMode === "CUSTOM" ? (customAbodemen || 0)  : ABODEMEN[plnTariff];
  const effectiveLabel    = tariffMode === "CUSTOM" ? (customLabel || "Custom") : TARIFF_GROUPS[plnTariff].label;

  // ── Load settings from RTDB (once) ────────────────────────────────────────
  useEffect(() => {
    async function loadSettings() {
      try {
        const snap = await get(ref(db, "settings/tariff"));
        if (snap.exists()) {
          const d = snap.val();
          if (d.tariffMode)             setTariffMode(d.tariffMode);
          if (d.plnTariff)              setPlnTariff(d.plnTariff);
          if (d.customPrice    != null) setCustomPrice(d.customPrice);
          if (d.customAbodemen != null) setCustomAbodemen(d.customAbodemen);
          if (d.customLabel)            setCustomLabel(d.customLabel);
        }
      } catch (e) {
        console.warn("Gagal load settings:", e);
      } finally {
        setSettingsLoaded(true);
      }
    }
    loadSettings();
  }, []);

  // ── Save settings to RTDB (debounced) ─────────────────────────────────────
  useEffect(() => {
    if (!settingsLoaded) return;
    const timer = setTimeout(async () => {
      try {
        await set(ref(db, "settings/tariff"), {
          tariffMode, plnTariff, customPrice, customAbodemen, customLabel,
        });
      } catch (e) {
        console.warn("Gagal simpan settings:", e);
      }
    }, 800);
    return () => clearTimeout(timer);
  }, [tariffMode, plnTariff, customPrice, customAbodemen, customLabel, settingsLoaded]);

  // ── Real-time listener for readings ───────────────────────────────────────
  useEffect(() => {
    setFbStatus("loading");
    const readingsRef = ref(db, "readings");
    const unsub = onValue(
      readingsRef,
      (snapshot) => {
        const val = snapshot.val();
        if (val) {
          const data = Object.entries(val).map(([id, v]) => ({ id, ...v }));
          setReadings(data);
        } else {
          setReadings([]);
        }
        setFbStatus("synced");
      },
      (err) => {
        console.error("RTDB error:", err);
        setFbStatus("error");
      }
    );
    return () => unsub();
  }, []);

  // ── Computed ───────────────────────────────────────────────────────────────
  const sorted = useMemo(() =>
    [...readings].sort((a, b) => new Date(a.date) - new Date(b.date)),
    [readings]
  );

  const usages = useMemo(() =>
    sorted.slice(1).map((r, i) => {
      const prev = sorted[i];
      const days = Math.max(1, (new Date(r.date) - new Date(prev.date)) / 86400000);
      const kwh  = r.kwh - prev.kwh;
      const cost = kwh * effectivePrice + effectiveAbodemen;
      return { ...r, kwh_used: kwh, days, daily_avg: kwh / days, cost, from: prev.date };
    }),
    [sorted, effectivePrice, effectiveAbodemen]
  );

  const latest     = usages[usages.length - 1];
  const avgMonthly = usages.length ? usages.reduce((s, u) => s + u.kwh_used, 0) / usages.length : 0;
  const avgCost    = usages.length ? usages.reduce((s, u) => s + u.cost,    0) / usages.length : 0;
  const sparkData  = usages.map(u => u.kwh_used);
  const sparkMax   = Math.max(...sparkData, 1);

  // ── Handlers ───────────────────────────────────────────────────────────────
  async function handleAdd() {
    setError("");
    const kwhVal = parseFloat(form.kwh);
    if (!form.date)                   return setError("Tanggal harus diisi.");
    if (isNaN(kwhVal) || kwhVal < 0)  return setError("Angka kWh tidak valid.");
    if (readings.find(r => r.date === form.date))
      return setError("Sudah ada catatan untuk tanggal ini.");
    const last = sorted[sorted.length - 1];
    if (last && kwhVal < last.kwh)
      return setError(`Angka kWh tidak boleh lebih kecil dari pembacaan terakhir (${last.kwh} kWh).`);

    setFbStatus("saving");
    try {
      await push(ref(db, "readings"), {
        date: form.date,
        kwh: kwhVal,
        note: form.note,
        createdAt: new Date().toISOString(),
      });
      setForm({ date: today, kwh: "", note: "" });
      setActiveTab("history");
    } catch (e) {
      setError("Gagal menyimpan ke Firebase. Cek koneksi internet.");
      setFbStatus("error");
    }
  }

  async function handleDelete(id) {
    setFbStatus("saving");
    try {
      await remove(ref(db, `readings/${id}`));
      setDeleteConfirm(null);
    } catch (e) {
      setFbStatus("error");
    }
  }

  // ── Tab style ──────────────────────────────────────────────────────────────
  const tabStyle = (t) => ({
    padding: "8px 18px", borderRadius: 8, border: "none", cursor: "pointer",
    fontFamily: "'Space Mono', monospace", fontSize: 12, fontWeight: 600,
    letterSpacing: "0.05em",
    background: activeTab === t ? "#00d4aa" : "transparent",
    color:      activeTab === t ? "#0a1628" : "#6b8fa8",
    transition: "all 0.2s",
  });

  // ── Render ─────────────────────────────────────────────────────────────────
  return (
    <div style={{
      minHeight: "100vh",
      background: "#060f1e",
      backgroundImage: "radial-gradient(ellipse at 20% 0%, rgba(0,180,130,0.12) 0%, transparent 50%), radial-gradient(ellipse at 80% 100%, rgba(0,120,255,0.1) 0%, transparent 50%)",
      fontFamily: "'Space Mono', monospace",
      color: "#c8dff0",
      padding: "24px 16px 60px",
    }}>
      <link href="https://fonts.googleapis.com/css2?family=Space+Mono:wght@400;700&family=Syne:wght@400;700;800&display=swap" rel="stylesheet" />

      {/* ── Header ── */}
      <div style={{ maxWidth: 680, margin: "0 auto 28px" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <div style={{
              width: 36, height: 36, borderRadius: 10,
              background: "linear-gradient(135deg, #00d4aa, #0077ff)",
              display: "flex", alignItems: "center", justifyContent: "center",
              color: "#fff", flexShrink: 0,
            }}>{ICON.bolt}</div>
            <div>
              <h1 style={{ margin: 0, fontFamily: "'Syne', sans-serif", fontSize: 22, fontWeight: 800, color: "#e8f4ff", letterSpacing: "-0.02em" }}>
                KWH Tracker
              </h1>
              <p style={{ margin: 0, fontSize: 11, color: "#4a7a96", letterSpacing: "0.08em" }}>PENCATAT PENGGUNAAN LISTRIK PLN</p>
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 6, color: "#4a7a96" }}>
            {ICON.cloud}
            <StatusBadge status={fbStatus} />
          </div>
        </div>
      </div>

      <div style={{ maxWidth: 680, margin: "0 auto" }}>

        {/* ── Loading ── */}
        {fbStatus === "loading" && readings.length === 0 && (
          <div style={{ background: "#0d1f35", borderRadius: 12, padding: 24, textAlign: "center", marginBottom: 20, border: "1px solid #1a3050" }}>
            <div style={{ fontSize: 13, color: "#4a7a96" }}>⟳ Memuat data dari Firebase...</div>
          </div>
        )}

        {/* ── Tariff selector ── */}
        <div style={{ marginBottom: 20, background: "#0d1f35", borderRadius: 12, padding: "14px 16px", border: "1px solid #1a3050" }}>
          <label style={{ fontSize: 11, color: "#4a7a96", letterSpacing: "0.08em", display: "block", marginBottom: 10 }}>MODE TARIF</label>
          <div style={{ display: "flex", gap: 6, marginBottom: 14 }}>
            {[["CUSTOM", "⚡ Harga Custom"], ["PLN", "🏛 Tarif PLN"]].map(([m, l]) => {
              const active = m === "CUSTOM" ? tariffMode === "CUSTOM" : tariffMode !== "CUSTOM";
              return (
                <button key={m} onClick={() => setTariffMode(m === "PLN" ? "PLN" : "CUSTOM")}
                  style={{
                    flex: 1, padding: "8px 0", borderRadius: 8, cursor: "pointer",
                    fontFamily: "'Space Mono', monospace", fontSize: 11, fontWeight: 700,
                    letterSpacing: "0.04em",
                    background: active ? "linear-gradient(135deg, #00d4aa, #0099cc)" : "#081525",
                    color: active ? "#0a1628" : "#4a7a96",
                    border: active ? "none" : "1px solid #1a3050",
                    transition: "all 0.2s",
                  }}>{l}</button>
              );
            })}
          </div>

          {tariffMode === "CUSTOM" ? (
            <div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 10, marginBottom: 10 }}>
                <div>
                  <label style={{ fontSize: 10, color: "#4a7a96", letterSpacing: "0.06em", display: "block", marginBottom: 5 }}>LABEL</label>
                  <input type="text" value={customLabel} onChange={e => setCustomLabel(e.target.value)}
                    placeholder="cth. Kontrakan" style={{ ...inputStyle, fontSize: 12 }} />
                </div>
                <div>
                  <label style={{ fontSize: 10, color: "#4a7a96", letterSpacing: "0.06em", display: "block", marginBottom: 5 }}>HARGA/kWh (Rp)</label>
                  <input type="number" value={customPrice}
                    onChange={e => setCustomPrice(Math.max(0, parseFloat(e.target.value) || 0))}
                    min="0" style={{ ...inputStyle, fontSize: 12 }} />
                </div>
                <div>
                  <label style={{ fontSize: 10, color: "#4a7a96", letterSpacing: "0.06em", display: "block", marginBottom: 5 }}>BIAYA TETAP (Rp)</label>
                  <input type="number" value={customAbodemen}
                    onChange={e => setCustomAbodemen(Math.max(0, parseFloat(e.target.value) || 0))}
                    min="0" placeholder="0" style={{ ...inputStyle, fontSize: 12 }} />
                </div>
              </div>
              <div style={{ background: "#081525", borderRadius: 8, padding: "8px 12px", border: "1px solid #1a3050", fontSize: 11, color: "#4a7a96" }}>
                <span style={{ color: "#00d4aa" }}>●</span>{" "}
                <span style={{ color: "#e8f4ff" }}>{customLabel || "Custom"}</span>{" — "}
                <span style={{ color: "#00d4aa", fontWeight: 700 }}>{formatRp(customPrice)}/kWh</span>
                {customAbodemen > 0 && <span> + biaya tetap <span style={{ color: "#f59e0b" }}>{formatRp(customAbodemen)}</span></span>}
              </div>
            </div>
          ) : (
            <select value={plnTariff} onChange={e => setPlnTariff(e.target.value)}
              style={{ width: "100%", background: "#0a1628", border: "1px solid #1a3050", borderRadius: 8, color: "#c8dff0", padding: "9px 12px", fontFamily: "'Space Mono', monospace", fontSize: 13, outline: "none" }}>
              {Object.entries(TARIFF_GROUPS).map(([k, v]) => (
                <option key={k} value={k}>{v.label} — {formatRp(v.price)}/kWh</option>
              ))}
            </select>
          )}
        </div>

        {/* ── Stats ── */}
        {usages.length > 0 && (
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 10, marginBottom: 20 }}>
            {[
              { label: "Pemakaian Terakhir", value: `${latest?.kwh_used?.toFixed(1)} kWh`, sub: `${latest?.days} hari`,           icon: ICON.bolt,   color: "#00d4aa" },
              { label: "Rata-rata/Periode",  value: `${avgMonthly.toFixed(1)} kWh`,         sub: `${(avgMonthly/30).toFixed(2)} kWh/hari`, icon: ICON.trend,  color: "#0099ff" },
              { label: "Est. Tagihan",       value: formatRp(avgCost),                       sub: "rata-rata/periode",              icon: ICON.wallet, color: "#f59e0b" },
            ].map((s, i) => (
              <div key={i} style={{ background: "#0d1f35", borderRadius: 12, padding: "14px 12px", border: "1px solid #1a3050" }}>
                <div style={{ color: s.color, marginBottom: 6 }}>{s.icon}</div>
                <div style={{ fontSize: 11, color: "#4a7a96", letterSpacing: "0.06em", marginBottom: 4 }}>{s.label.toUpperCase()}</div>
                <div style={{ fontFamily: "'Syne', sans-serif", fontWeight: 700, fontSize: 15, color: "#e8f4ff", lineHeight: 1.2 }}>{s.value}</div>
                <div style={{ fontSize: 10, color: "#3a6070", marginTop: 2 }}>{s.sub}</div>
              </div>
            ))}
          </div>
        )}

        {/* ── Sparkline ── */}
        {sparkData.length > 1 && (
          <div style={{ background: "#0d1f35", borderRadius: 12, padding: "14px 16px", marginBottom: 20, border: "1px solid #1a3050" }}>
            <div style={{ fontSize: 11, color: "#4a7a96", letterSpacing: "0.08em", marginBottom: 10 }}>TREN PEMAKAIAN (kWh/periode)</div>
            <SparkBar data={sparkData} max={sparkMax} />
            <div style={{ display: "flex", justifyContent: "space-between", marginTop: 4, fontSize: 10, color: "#3a6070" }}>
              <span>{formatDate(usages[0]?.from)}</span>
              <span>{formatDate(usages[usages.length - 1]?.date)}</span>
            </div>
          </div>
        )}

        {/* ── Tabs ── */}
        <div style={{ display: "flex", gap: 4, marginBottom: 16, background: "#0d1f35", borderRadius: 10, padding: 4, border: "1px solid #1a3050" }}>
          {[["input", "＋ Input Meteran"], ["history", "Riwayat"], ["bill", "Estimasi Tagihan"]].map(([t, l]) => (
            <button key={t} style={tabStyle(t)} onClick={() => setActiveTab(t)}>{l}</button>
          ))}
        </div>

        {/* ── INPUT TAB ── */}
        {activeTab === "input" && (
          <div style={{ background: "#0d1f35", borderRadius: 14, padding: "20px 18px", border: "1px solid #1a3050" }}>
            <div style={{ fontSize: 11, color: "#4a7a96", letterSpacing: "0.08em", marginBottom: 16 }}>CATAT PEMBACAAN METERAN BARU</div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginBottom: 12 }}>
              <div>
                <label style={{ fontSize: 11, color: "#4a7a96", letterSpacing: "0.06em", display: "block", marginBottom: 6 }}>TANGGAL BACA</label>
                <input type="date" value={form.date} max={today}
                  onChange={e => setForm(f => ({ ...f, date: e.target.value }))}
                  style={inputStyle} />
              </div>
              <div>
                <label style={{ fontSize: 11, color: "#4a7a96", letterSpacing: "0.06em", display: "block", marginBottom: 6 }}>ANGKA kWh METERAN</label>
                <input type="number" placeholder="cth. 5124" value={form.kwh}
                  onChange={e => setForm(f => ({ ...f, kwh: e.target.value }))}
                  style={inputStyle} min="0" />
              </div>
            </div>
            <div style={{ marginBottom: 16 }}>
              <label style={{ fontSize: 11, color: "#4a7a96", letterSpacing: "0.06em", display: "block", marginBottom: 6 }}>CATATAN (opsional)</label>
              <input type="text" placeholder="cth. setelah lebaran, AC baru, dll."
                value={form.note} onChange={e => setForm(f => ({ ...f, note: e.target.value }))}
                style={inputStyle} />
            </div>
            {error && (
              <div style={{ background: "rgba(255,80,80,0.1)", border: "1px solid rgba(255,80,80,0.3)", borderRadius: 8, padding: "8px 12px", marginBottom: 12, fontSize: 12, color: "#ff8080" }}>
                ⚠ {error}
              </div>
            )}
            <button onClick={handleAdd} disabled={fbStatus === "saving"}
              style={{
                width: "100%", padding: "11px", borderRadius: 10, border: "none",
                cursor: fbStatus === "saving" ? "not-allowed" : "pointer",
                background: fbStatus === "saving" ? "#1a3050" : "linear-gradient(135deg, #00d4aa, #0099cc)",
                color: fbStatus === "saving" ? "#4a7a96" : "#060f1e",
                fontFamily: "'Syne', sans-serif", fontWeight: 800, fontSize: 14, letterSpacing: "0.04em",
                display: "flex", alignItems: "center", justifyContent: "center", gap: 8, transition: "all 0.2s",
              }}>
              {fbStatus === "saving" ? "⟳ Menyimpan..." : <>{ICON.plus} SIMPAN PEMBACAAN</>}
            </button>
            {sorted.length > 0 && (
              <div style={{ marginTop: 14, padding: "10px 12px", background: "#081525", borderRadius: 8, border: "1px solid #1a3050", fontSize: 12, color: "#4a7a96" }}>
                <span style={{ color: "#00d4aa" }}>●</span> Pembacaan terakhir:{" "}
                <span style={{ color: "#c8dff0" }}>{sorted[sorted.length - 1].kwh} kWh</span> pada {formatDate(sorted[sorted.length - 1].date)}
              </div>
            )}
          </div>
        )}

        {/* ── HISTORY TAB ── */}
        {activeTab === "history" && (
          <div style={{ background: "#0d1f35", borderRadius: 14, border: "1px solid #1a3050", overflow: "hidden" }}>
            <div style={{ padding: "14px 18px 10px", fontSize: 11, color: "#4a7a96", letterSpacing: "0.08em", borderBottom: "1px solid #1a3050" }}>
              RIWAYAT PEMBACAAN METERAN — {sorted.length} DATA
            </div>
            {sorted.length === 0 ? (
              <div style={{ padding: 32, textAlign: "center", color: "#3a6070", fontSize: 13 }}>
                {fbStatus === "loading" ? "Memuat..." : "Belum ada data. Tambahkan pembacaan pertama."}
              </div>
            ) : (
              [...sorted].reverse().map((r, idx) => {
                const usage   = usages.find(u => u.id === r.id);
                const isFirst = sorted[0].id === r.id;
                return (
                  <div key={r.id} style={{
                    display: "flex", alignItems: "center", padding: "12px 18px",
                    borderBottom: "1px solid #0d1f35",
                    background: idx % 2 === 0 ? "transparent" : "rgba(255,255,255,0.01)",
                  }}>
                    <div style={{ flex: 1 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <span style={{ fontFamily: "'Syne', sans-serif", fontWeight: 700, fontSize: 15, color: "#e8f4ff" }}>
                          {r.kwh.toLocaleString("id-ID")} kWh
                        </span>
                        {isFirst && <span style={{ fontSize: 9, background: "rgba(0,212,170,0.15)", color: "#00d4aa", borderRadius: 4, padding: "2px 6px", letterSpacing: "0.06em" }}>AWAL</span>}
                      </div>
                      <div style={{ fontSize: 11, color: "#4a7a96", marginTop: 2, display: "flex", alignItems: "center", gap: 4 }}>
                        {ICON.calendar} {formatDate(r.date)}
                        {r.note && <span style={{ color: "#3a6070" }}>· {r.note}</span>}
                      </div>
                      {usage && (
                        <div style={{ fontSize: 11, color: "#00aa88", marginTop: 3 }}>
                          ↑ {usage.kwh_used.toFixed(1)} kWh dalam {usage.days} hari · {formatRp(usage.cost)}
                        </div>
                      )}
                    </div>
                    {deleteConfirm === r.id ? (
                      <div style={{ display: "flex", gap: 6 }}>
                        <button onClick={() => handleDelete(r.id)} style={{ ...miniBtn, background: "rgba(255,80,80,0.2)", color: "#ff8080" }}>Hapus</button>
                        <button onClick={() => setDeleteConfirm(null)} style={miniBtn}>Batal</button>
                      </div>
                    ) : (
                      <button onClick={() => setDeleteConfirm(r.id)}
                        style={{ ...miniBtn, opacity: 0.4 }}
                        onMouseOver={e => e.currentTarget.style.opacity = "1"}
                        onMouseOut={e => e.currentTarget.style.opacity = "0.4"}>
                        {ICON.trash}
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* ── BILL TAB ── */}
        {activeTab === "bill" && (
          <div style={{ background: "#0d1f35", borderRadius: 14, border: "1px solid #1a3050", overflow: "hidden" }}>
            <div style={{ padding: "14px 18px 10px", fontSize: 11, color: "#4a7a96", letterSpacing: "0.08em", borderBottom: "1px solid #1a3050" }}>
              ESTIMASI TAGIHAN — {effectiveLabel} · {formatRp(effectivePrice)}/kWh
            </div>
            {usages.length === 0 ? (
              <div style={{ padding: 32, textAlign: "center", color: "#3a6070", fontSize: 13 }}>Perlu minimal 2 data untuk menghitung tagihan.</div>
            ) : (
              <div>
                {[...usages].reverse().map((u) => (
                  <div key={u.id} style={{ padding: "14px 18px", borderBottom: "1px solid #0d1f35" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
                      <div>
                        <div style={{ fontSize: 11, color: "#4a7a96", marginBottom: 4 }}>
                          {formatDate(u.from)} → {formatDate(u.date)} <span style={{ color: "#3a6070" }}>({u.days} hari)</span>
                        </div>
                        <div style={{ display: "flex", gap: 16 }}>
                          <div>
                            <div style={{ fontSize: 10, color: "#3a6070", letterSpacing: "0.06em" }}>PEMAKAIAN</div>
                            <div style={{ fontFamily: "'Syne', sans-serif", fontWeight: 700, fontSize: 16, color: "#00d4aa" }}>{u.kwh_used.toFixed(1)} kWh</div>
                          </div>
                          <div>
                            <div style={{ fontSize: 10, color: "#3a6070", letterSpacing: "0.06em" }}>RATA-RATA/HARI</div>
                            <div style={{ fontFamily: "'Syne', sans-serif", fontWeight: 700, fontSize: 16, color: "#c8dff0" }}>{u.daily_avg.toFixed(2)} kWh</div>
                          </div>
                        </div>
                      </div>
                      <div style={{ textAlign: "right" }}>
                        <div style={{ fontSize: 10, color: "#3a6070", letterSpacing: "0.06em", marginBottom: 2 }}>ESTIMASI TAGIHAN</div>
                        <div style={{ fontFamily: "'Syne', sans-serif", fontWeight: 800, fontSize: 18, color: "#f59e0b" }}>{formatRp(u.cost)}</div>
                        <div style={{ fontSize: 10, color: "#3a6070", marginTop: 2 }}>
                          {effectiveAbodemen > 0
                            ? `termasuk biaya tetap ${formatRp(effectiveAbodemen)}`
                            : `${formatRp(effectivePrice)}/kWh × ${u.kwh_used.toFixed(1)} kWh`}
                        </div>
                      </div>
                    </div>
                    <div style={{ marginTop: 10, height: 4, background: "#0a1628", borderRadius: 2, overflow: "hidden" }}>
                      <div style={{
                        height: "100%", borderRadius: 2,
                        background: "linear-gradient(90deg, #00d4aa, #f59e0b)",
                        width: `${Math.min(100, (u.kwh_used / (avgMonthly * 2 || 1)) * 100)}%`,
                        transition: "width 0.5s cubic-bezier(.4,0,.2,1)",
                      }} />
                    </div>
                    {u.note && <div style={{ marginTop: 6, fontSize: 11, color: "#3a6070" }}>📝 {u.note}</div>}
                  </div>
                ))}
                <div style={{ padding: "14px 18px", background: "#081525", borderTop: "1px solid #1a3050" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <div>
                      <div style={{ fontSize: 11, color: "#4a7a96", letterSpacing: "0.06em" }}>RATA-RATA TAGIHAN</div>
                      <div style={{ fontFamily: "'Syne', sans-serif", fontWeight: 800, fontSize: 20, color: "#e8f4ff", marginTop: 2 }}>{formatRp(avgCost)}</div>
                    </div>
                    <div style={{ textAlign: "right" }}>
                      <div style={{ fontSize: 11, color: "#4a7a96", letterSpacing: "0.06em" }}>PROYEKSI TAHUNAN</div>
                      <div style={{ fontFamily: "'Syne', sans-serif", fontWeight: 800, fontSize: 20, color: "#f59e0b", marginTop: 2 }}>{formatRp(avgCost * 12)}</div>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        <div style={{ marginTop: 20, textAlign: "center", fontSize: 10, color: "#1e3550", letterSpacing: "0.06em" }}>
          {tariffMode === "CUSTOM"
            ? `Mode custom · ${formatRp(effectivePrice)}/kWh · Estimasi tidak mengikat`
            : "Tarif berdasarkan PERPRES & Keputusan Direksi PLN · Estimasi tidak mengikat"}
        </div>
      </div>
    </div>
  );
}