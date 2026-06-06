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

// ─── SparkBar ─────────────────────────────────────────────────────────────────

function SparkBar({ data, max }) {
  return (
    <div style={{ display: "flex", alignItems: "flex-end", gap: 3, height: 40 }}>
      {data.map((v, i) => (
        <div key={i} title={`${v.toFixed(1)} kWh`} style={{
          flex: 1,
          height: max > 0 ? `${Math.max(4, (v / max) * 40)}px` : "4px",
          background: `hsl(${180 - (v / max) * 60}, 70%, ${55 - (v / max) * 15}%)`,
          borderRadius: "3px 3px 0 0",
          transition: "height 0.4s cubic-bezier(.4,0,.2,1)",
          minWidth: 6,
        }} />
      ))}
    </div>
  );
}

// ─── StatusBadge ─────────────────────────────────────────────────────────────

function StatusBadge({ status }) {
  const map = {
    loading: { color: "#4a7a96", text: "Memuat..." },
    synced:  { color: "#00d4aa", text: "Tersimpan" },
    saving:  { color: "#f59e0b", text: "Menyimpan..." },
    error:   { color: "#ff8080", text: "Gagal konek" },
  };
  const s = map[status] || map.synced;
  return (
    <span style={{
      fontSize: 11, color: s.color,
      display: "flex", alignItems: "center", gap: 4,
    }}>
      <span style={{
        width: 6, height: 6, borderRadius: "50%",
        background: s.color, display: "inline-block",
        boxShadow: `0 0 6px ${s.color}`,
      }} />
      {s.text}
    </span>
  );
}

// ─── Icons ───────────────────────────────────────────────────────────────────

const ICON = {
  bolt:     <svg width="18" height="18" fill="none" viewBox="0 0 24 24"><path fill="currentColor" d="M13 2L4.09 12.96A1 1 0 005 14.5h5.5v7.5l8.91-10.96A1 1 0 0019 9.5H13.5V2z"/></svg>,
  plus:     <svg width="18" height="18" fill="none" viewBox="0 0 24 24"><path stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" d="M12 5v14M5 12h14"/></svg>,
  trash:    <svg width="16" height="16" fill="none" viewBox="0 0 24 24"><path stroke="currentColor" strokeWidth="2" strokeLinecap="round" d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/></svg>,
  trend:    <svg width="18" height="18" fill="none" viewBox="0 0 24 24"><path stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" d="M3 17l5-5 4 4 9-10"/></svg>,
  wallet:   <svg width="18" height="18" fill="none" viewBox="0 0 24 24"><rect x="2" y="5" width="20" height="15" rx="2" stroke="currentColor" strokeWidth="2"/><path stroke="currentColor" strokeWidth="2" d="M2 10h20"/><circle cx="17" cy="15" r="1.5" fill="currentColor"/></svg>,
  calendar: <svg width="14" height="14" fill="none" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="18" rx="2" stroke="currentColor" strokeWidth="2"/><path stroke="currentColor" strokeWidth="2" strokeLinecap="round" d="M16 2v4M8 2v4M3 10h18"/></svg>,
  cloud:    <svg width="14" height="14" fill="none" viewBox="0 0 24 24"><path stroke="currentColor" strokeWidth="2" strokeLinecap="round" d="M3 15a4 4 0 004 4h10a4 4 0 001-7.9A6 6 0 106.4 9.4 4 4 0 003 15z"/></svg>,
  chevron:  <svg width="16" height="16" fill="none" viewBox="0 0 24 24"><path stroke="currentColor" strokeWidth="2" strokeLinecap="round" d="M9 18l6-6-6-6"/></svg>,
  note:     <svg width="13" height="13" fill="none" viewBox="0 0 24 24"><path stroke="currentColor" strokeWidth="2" strokeLinecap="round" d="M9 12h6M9 16h4M5 4h14a2 2 0 012 2v14a2 2 0 01-2 2H5a2 2 0 01-2-2V6a2 2 0 012-2z"/></svg>,
};

// ─── Styles ──────────────────────────────────────────────────────────────────

const inputStyle = {
  width: "100%",
  boxSizing: "border-box",
  background: "#081525",
  border: "1.5px solid #1a3050",
  borderRadius: 10,
  color: "#c8dff0",
  padding: "12px 14px",
  fontFamily: "'Space Mono', monospace",
  fontSize: 14,
  outline: "none",
  WebkitAppearance: "none",
  transition: "border-color 0.2s",
};

// ─── Main Component ───────────────────────────────────────────────────────────

export default function ElectricityTracker() {
  const today = new Date().toISOString().split("T")[0];

  const [readings, setReadings]               = useState([]);
  const [fbStatus, setFbStatus]               = useState("loading");
  const [tariffMode, setTariffMode]           = useState("CUSTOM");
  const [plnTariff, setPlnTariff]             = useState("R1_1300");
  const [customPrice, setCustomPrice]         = useState(2500);
  const [customAbodemen, setCustomAbodemen]   = useState(0);
  const [customLabel, setCustomLabel]         = useState("Kontrakan");
  const [settingsLoaded, setSettingsLoaded]   = useState(false);
  const [form, setForm]                       = useState({ date: today, kwh: "", note: "" });
  const [error, setError]                     = useState("");
  const [activeTab, setActiveTab]             = useState("input");
  const [deleteConfirm, setDeleteConfirm]     = useState(null);
  const [showSettings, setShowSettings]       = useState(false);

  const effectivePrice    = tariffMode === "CUSTOM" ? (customPrice || 0)    : TARIFF_GROUPS[plnTariff].price;
  const effectiveAbodemen = tariffMode === "CUSTOM" ? (customAbodemen || 0) : ABODEMEN[plnTariff];
  const effectiveLabel    = tariffMode === "CUSTOM" ? (customLabel || "Custom") : TARIFF_GROUPS[plnTariff].label;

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
  const sparkMax   = sparkData.length ? Math.max(1, ...sparkData.slice(-100)) : 1;

  async function handleAdd() {
    setError("");
    const kwhVal = parseFloat(form.kwh);
    if (!form.date)                  return setError("Tanggal harus diisi.");
    if (isNaN(kwhVal) || kwhVal < 0) return setError("Angka kWh tidak valid.");
    if (readings.find(r => r.date === form.date))
      return setError("Sudah ada catatan untuk tanggal ini.");
    const last = sorted[sorted.length - 1];
    if (last && kwhVal < last.kwh)
      return setError(`kWh tidak boleh < pembacaan terakhir (${last.kwh} kWh).`);

    setFbStatus("saving");
    try {
      await push(ref(db, "readings"), {
        date: form.date, kwh: kwhVal, note: form.note,
        createdAt: new Date().toISOString(),
      });
      setForm({ date: today, kwh: "", note: "" });
      setActiveTab("history");
    } catch (e) {
      setError("Gagal menyimpan. Cek koneksi internet.");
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

  // ── Render ─────────────────────────────────────────────────────────────────
  return (
    <div style={{
      minHeight: "100vh",
      minHeight: "100dvh",
      background: "#060f1e",
      backgroundImage: "radial-gradient(ellipse at 20% 0%, rgba(0,180,130,0.1) 0%, transparent 50%), radial-gradient(ellipse at 80% 100%, rgba(0,120,255,0.08) 0%, transparent 50%)",
      fontFamily: "'Space Mono', monospace",
      color: "#c8dff0",
      paddingBottom: 80,
    }}>
      <link href="https://fonts.googleapis.com/css2?family=Space+Mono:wght@400;700&family=Syne:wght@400;700;800&display=swap" rel="stylesheet" />

      {/* ── Sticky Header ── */}
      <div style={{
        position: "sticky", top: 0, zIndex: 100,
        background: "rgba(6,15,30,0.92)",
        backdropFilter: "blur(16px)",
        WebkitBackdropFilter: "blur(16px)",
        borderBottom: "1px solid rgba(26,48,80,0.8)",
        padding: "12px 16px",
      }}>
        <div style={{ maxWidth: 480, margin: "0 auto", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <div style={{
              width: 34, height: 34, borderRadius: 10,
              background: "linear-gradient(135deg, #00d4aa, #0077ff)",
              display: "flex", alignItems: "center", justifyContent: "center",
              color: "#fff", flexShrink: 0,
            }}>{ICON.bolt}</div>
            <div>
              <div style={{ fontFamily: "'Syne', sans-serif", fontSize: 17, fontWeight: 800, color: "#e8f4ff", letterSpacing: "-0.02em", lineHeight: 1.1 }}>
                KWH Tracker
              </div>
              <div style={{ fontSize: 9, color: "#4a7a96", letterSpacing: "0.08em" }}>PENCATAT LISTRIK PLN</div>
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <StatusBadge status={fbStatus} />
            <button
              onClick={() => setShowSettings(s => !s)}
              style={{
                background: showSettings ? "rgba(0,212,170,0.15)" : "rgba(255,255,255,0.05)",
                border: `1px solid ${showSettings ? "#00d4aa" : "#1a3050"}`,
                borderRadius: 8, color: showSettings ? "#00d4aa" : "#6b8fa8",
                padding: "6px 10px", cursor: "pointer",
                fontFamily: "'Space Mono', monospace", fontSize: 11,
                transition: "all 0.2s",
              }}>
              {showSettings ? "✕" : "⚙ Tarif"}
            </button>
          </div>
        </div>
      </div>

      <div style={{ maxWidth: 480, margin: "0 auto", padding: "0 16px" }}>

        {/* ── Settings Panel ── */}
        {showSettings && (
          <div style={{
            marginTop: 16,
            background: "#0d1f35",
            borderRadius: 16,
            padding: 16,
            border: "1px solid #1a3050",
          }}>
            <div style={{ fontSize: 11, color: "#4a7a96", letterSpacing: "0.08em", marginBottom: 12 }}>PENGATURAN TARIF</div>

            {/* Mode toggle */}
            <div style={{ display: "flex", gap: 6, marginBottom: 14 }}>
              {[["CUSTOM", "⚡ Custom"], ["PLN", "🏛 PLN"]].map(([m, l]) => {
                const active = tariffMode === m;
                return (
                  <button key={m} onClick={() => setTariffMode(m)}
                    style={{
                      flex: 1, padding: "10px 0", borderRadius: 10, cursor: "pointer",
                      fontFamily: "'Space Mono', monospace", fontSize: 12, fontWeight: 700,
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
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <div>
                  <label style={{ fontSize: 10, color: "#4a7a96", letterSpacing: "0.06em", display: "block", marginBottom: 6 }}>LABEL LOKASI</label>
                  <input type="text" value={customLabel} onChange={e => setCustomLabel(e.target.value)}
                    placeholder="cth. Kontrakan" style={inputStyle} />
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                  <div>
                    <label style={{ fontSize: 10, color: "#4a7a96", letterSpacing: "0.06em", display: "block", marginBottom: 6 }}>HARGA/kWh (Rp)</label>
                    <input type="number" inputMode="numeric" value={customPrice}
                      onChange={e => setCustomPrice(Math.max(0, parseFloat(e.target.value) || 0))}
                      min="0" style={inputStyle} />
                  </div>
                  <div>
                    <label style={{ fontSize: 10, color: "#4a7a96", letterSpacing: "0.06em", display: "block", marginBottom: 6 }}>BIAYA TETAP (Rp)</label>
                    <input type="number" inputMode="numeric" value={customAbodemen}
                      onChange={e => setCustomAbodemen(Math.max(0, parseFloat(e.target.value) || 0))}
                      min="0" placeholder="0" style={inputStyle} />
                  </div>
                </div>
                <div style={{ background: "#081525", borderRadius: 8, padding: "10px 12px", border: "1px solid #1a3050", fontSize: 12 }}>
                  <span style={{ color: "#e8f4ff" }}>{customLabel || "Custom"}</span>
                  <span style={{ color: "#4a7a96" }}> · </span>
                  <span style={{ color: "#00d4aa", fontWeight: 700 }}>{formatRp(customPrice)}/kWh</span>
                  {customAbodemen > 0 && <span style={{ color: "#4a7a96" }}> + <span style={{ color: "#f59e0b" }}>{formatRp(customAbodemen)}</span> tetap</span>}
                </div>
              </div>
            ) : (
              <select value={plnTariff} onChange={e => setPlnTariff(e.target.value)}
                style={{ ...inputStyle, fontSize: 13 }}>
                {Object.entries(TARIFF_GROUPS).map(([k, v]) => (
                  <option key={k} value={k}>{v.label} — {formatRp(v.price)}/kWh</option>
                ))}
              </select>
            )}
          </div>
        )}

        {/* ── Loading ── */}
        {fbStatus === "loading" && readings.length === 0 && (
          <div style={{ background: "#0d1f35", borderRadius: 12, padding: 24, textAlign: "center", marginTop: 16, border: "1px solid #1a3050" }}>
            <div style={{ fontSize: 13, color: "#4a7a96" }}>⟳ Memuat data...</div>
          </div>
        )}

        {/* ── Stats Cards — 2 kolom di mobile ── */}
        {usages.length > 0 && (
          <div style={{ marginTop: 16 }}>
            {/* Row 1: 2 cards */}
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 10 }}>
              <StatCard
                icon={ICON.bolt} color="#00d4aa"
                label="Pemakaian Terakhir"
                value={`${latest?.kwh_used?.toFixed(1)} kWh`}
                sub={`${latest?.days} hari · ${formatDateShort(latest?.from)} – ${formatDateShort(latest?.date)}`}
              />
              <StatCard
                icon={ICON.trend} color="#0099ff"
                label="Rata-rata/Periode"
                value={`${avgMonthly.toFixed(1)} kWh`}
                sub={`${(avgMonthly / 30).toFixed(2)} kWh/hari`}
              />
            </div>
            {/* Row 2: 1 full-width card for tagihan */}
            <div style={{
              background: "#0d1f35",
              borderRadius: 14,
              padding: "14px 16px",
              border: "1px solid #1a3050",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
            }}>
              <div>
                <div style={{ color: "#f59e0b", marginBottom: 4 }}>{ICON.wallet}</div>
                <div style={{ fontSize: 10, color: "#4a7a96", letterSpacing: "0.06em", marginBottom: 4 }}>ESTIMASI TAGIHAN RATA-RATA</div>
                <div style={{ fontFamily: "'Syne', sans-serif", fontWeight: 800, fontSize: 22, color: "#f59e0b" }}>{formatRp(avgCost)}</div>
              </div>
              <div style={{ textAlign: "right" }}>
                <div style={{ fontSize: 10, color: "#3a6070", letterSpacing: "0.06em", marginBottom: 4 }}>PROYEKSI/TAHUN</div>
                <div style={{ fontFamily: "'Syne', sans-serif", fontWeight: 700, fontSize: 16, color: "#e8f4ff" }}>{formatRp(avgCost * 12)}</div>
                <div style={{ fontSize: 10, color: "#3a6070", marginTop: 2 }}>{effectiveLabel}</div>
              </div>
            </div>
          </div>
        )}

        {/* ── Sparkline ── */}
        {sparkData.length > 1 && (
          <div style={{ background: "#0d1f35", borderRadius: 14, padding: "14px 16px", marginTop: 10, border: "1px solid #1a3050" }}>
            <div style={{ fontSize: 10, color: "#4a7a96", letterSpacing: "0.08em", marginBottom: 10 }}>TREN PEMAKAIAN (kWh/periode)</div>
            <SparkBar data={sparkData} max={sparkMax} />
            <div style={{ display: "flex", justifyContent: "space-between", marginTop: 6, fontSize: 10, color: "#3a6070" }}>
              <span>{formatDateShort(usages[0]?.from)}</span>
              <span>{formatDateShort(usages[usages.length - 1]?.date)}</span>
            </div>
          </div>
        )}

        {/* ── Tabs ── */}
        <div style={{
          display: "flex", gap: 0, marginTop: 16, marginBottom: 12,
          background: "#0d1f35", borderRadius: 12, padding: 4,
          border: "1px solid #1a3050",
        }}>
          {[
            ["input",   "＋ Input"],
            ["history", "Riwayat"],
            ["bill",    "Tagihan"],
          ].map(([t, l]) => (
            <button key={t} onClick={() => setActiveTab(t)} style={{
              flex: 1, padding: "10px 4px", borderRadius: 9, border: "none",
              cursor: "pointer",
              fontFamily: "'Space Mono', monospace", fontSize: 12, fontWeight: 600,
              background: activeTab === t ? "#00d4aa" : "transparent",
              color:      activeTab === t ? "#0a1628" : "#6b8fa8",
              transition: "all 0.2s",
              whiteSpace: "nowrap",
            }}>{l}</button>
          ))}
        </div>

        {/* ── INPUT TAB ── */}
        {activeTab === "input" && (
          <div style={{ background: "#0d1f35", borderRadius: 16, padding: 16, border: "1px solid #1a3050" }}>
            <div style={{ fontSize: 11, color: "#4a7a96", letterSpacing: "0.08em", marginBottom: 14 }}>CATAT PEMBACAAN METERAN</div>

            <div style={{ marginBottom: 12 }}>
              <label style={{ fontSize: 11, color: "#4a7a96", letterSpacing: "0.06em", display: "block", marginBottom: 6 }}>TANGGAL BACA</label>
              <input type="date" value={form.date} max={today}
                onChange={e => setForm(f => ({ ...f, date: e.target.value }))}
                style={inputStyle} />
            </div>

            <div style={{ marginBottom: 12 }}>
              <label style={{ fontSize: 11, color: "#4a7a96", letterSpacing: "0.06em", display: "block", marginBottom: 6 }}>ANGKA kWh METERAN</label>
              <input
                type="number" inputMode="decimal"
                placeholder="cth. 5124"
                value={form.kwh}
                onChange={e => setForm(f => ({ ...f, kwh: e.target.value }))}
                style={{ ...inputStyle, fontSize: 22, fontWeight: 700, color: "#00d4aa", padding: "14px" }}
                min="0"
              />
            </div>

            <div style={{ marginBottom: 16 }}>
              <label style={{ fontSize: 11, color: "#4a7a96", letterSpacing: "0.06em", display: "block", marginBottom: 6 }}>CATATAN (opsional)</label>
              <input type="text"
                placeholder="cth. setelah lebaran, AC baru..."
                value={form.note}
                onChange={e => setForm(f => ({ ...f, note: e.target.value }))}
                style={inputStyle} />
            </div>

            {sorted.length > 0 && (
              <div style={{ background: "#081525", borderRadius: 10, padding: "10px 14px", marginBottom: 14, border: "1px solid #1a3050", fontSize: 12 }}>
                <span style={{ color: "#4a7a96" }}>Pembacaan terakhir: </span>
                <span style={{ color: "#00d4aa", fontWeight: 700 }}>{sorted[sorted.length - 1].kwh} kWh</span>
                <span style={{ color: "#3a6070" }}> · {formatDate(sorted[sorted.length - 1].date)}</span>
              </div>
            )}

            {error && (
              <div style={{
                background: "rgba(255,80,80,0.1)", border: "1px solid rgba(255,80,80,0.3)",
                borderRadius: 10, padding: "10px 14px", marginBottom: 14,
                fontSize: 12, color: "#ff8080", lineHeight: 1.5,
              }}>
                ⚠ {error}
              </div>
            )}

            <button onClick={handleAdd} disabled={fbStatus === "saving"}
              style={{
                width: "100%", padding: "14px", borderRadius: 12, border: "none",
                cursor: fbStatus === "saving" ? "not-allowed" : "pointer",
                background: fbStatus === "saving" ? "#1a3050" : "linear-gradient(135deg, #00d4aa, #0099cc)",
                color: fbStatus === "saving" ? "#4a7a96" : "#060f1e",
                fontFamily: "'Syne', sans-serif", fontWeight: 800, fontSize: 15,
                letterSpacing: "0.04em",
                display: "flex", alignItems: "center", justifyContent: "center", gap: 8,
                transition: "all 0.2s",
                WebkitTapHighlightColor: "transparent",
              }}>
              {fbStatus === "saving" ? "⟳ Menyimpan..." : <>{ICON.plus} SIMPAN PEMBACAAN</>}
            </button>
          </div>
        )}

        {/* ── HISTORY TAB ── */}
        {activeTab === "history" && (
          <div style={{ background: "#0d1f35", borderRadius: 16, border: "1px solid #1a3050", overflow: "hidden" }}>
            <div style={{ padding: "12px 16px", fontSize: 11, color: "#4a7a96", letterSpacing: "0.08em", borderBottom: "1px solid #1a3050" }}>
              RIWAYAT — {sorted.length} DATA TERSIMPAN
            </div>

            {sorted.length === 0 ? (
              <div style={{ padding: 40, textAlign: "center", color: "#3a6070", fontSize: 13 }}>
                {fbStatus === "loading" ? "Memuat..." : "Belum ada data.\nTambahkan pembacaan pertama."}
              </div>
            ) : (
              [...sorted].reverse().map((r, idx) => {
                const usage   = usages.find(u => u.id === r.id);
                const isFirst = sorted[0].id === r.id;
                const isDeleting = deleteConfirm === r.id;

                return (
                  <div key={r.id} style={{
                    padding: "14px 16px",
                    borderBottom: "1px solid rgba(26,48,80,0.6)",
                    background: isDeleting ? "rgba(255,80,80,0.05)" : idx % 2 === 0 ? "transparent" : "rgba(255,255,255,0.01)",
                    transition: "background 0.2s",
                  }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                          <span style={{ fontFamily: "'Syne', sans-serif", fontWeight: 700, fontSize: 18, color: "#e8f4ff" }}>
                            {r.kwh.toLocaleString("id-ID")} kWh
                          </span>
                          {isFirst && (
                            <span style={{ fontSize: 9, background: "rgba(0,212,170,0.15)", color: "#00d4aa", borderRadius: 4, padding: "2px 7px", letterSpacing: "0.06em", flexShrink: 0 }}>
                              AWAL
                            </span>
                          )}
                        </div>
                        <div style={{ fontSize: 11, color: "#4a7a96", marginTop: 3, display: "flex", alignItems: "center", gap: 5 }}>
                          {ICON.calendar}
                          <span>{formatDate(r.date)}</span>
                        </div>
                        {r.note && (
                          <div style={{ fontSize: 11, color: "#3a6070", marginTop: 2, display: "flex", alignItems: "center", gap: 4 }}>
                            {ICON.note} {r.note}
                          </div>
                        )}
                        {usage && (
                          <div style={{
                            marginTop: 6, padding: "6px 10px",
                            background: "rgba(0,170,136,0.08)", borderRadius: 8,
                            display: "inline-flex", alignItems: "center", gap: 8,
                          }}>
                            <span style={{ fontSize: 12, color: "#00aa88" }}>↑ {usage.kwh_used.toFixed(1)} kWh</span>
                            <span style={{ fontSize: 10, color: "#3a6070" }}>dalam {usage.days} hari</span>
                            <span style={{ fontSize: 12, color: "#f59e0b", fontWeight: 700 }}>{formatRp(usage.cost)}</span>
                          </div>
                        )}
                      </div>

                      {/* Delete button */}
                      <div style={{ marginLeft: 10, flexShrink: 0 }}>
                        {isDeleting ? (
                          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                            <button onClick={() => handleDelete(r.id)} style={{
                              background: "rgba(255,80,80,0.2)", border: "1px solid rgba(255,80,80,0.4)",
                              borderRadius: 8, color: "#ff8080", padding: "7px 12px",
                              cursor: "pointer", fontSize: 11,
                              fontFamily: "'Space Mono', monospace",
                            }}>Hapus</button>
                            <button onClick={() => setDeleteConfirm(null)} style={{
                              background: "rgba(255,255,255,0.05)", border: "1px solid #1a3050",
                              borderRadius: 8, color: "#6b8fa8", padding: "7px 12px",
                              cursor: "pointer", fontSize: 11,
                              fontFamily: "'Space Mono', monospace",
                            }}>Batal</button>
                          </div>
                        ) : (
                          <button onClick={() => setDeleteConfirm(r.id)} style={{
                            background: "transparent", border: "1px solid #1a3050",
                            borderRadius: 8, color: "#3a6070", padding: "8px 10px",
                            cursor: "pointer", transition: "all 0.2s",
                          }}>
                            {ICON.trash}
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

        {/* ── BILL TAB ── */}
        {activeTab === "bill" && (
          <div style={{ background: "#0d1f35", borderRadius: 16, border: "1px solid #1a3050", overflow: "hidden" }}>
            <div style={{ padding: "12px 16px", fontSize: 11, color: "#4a7a96", letterSpacing: "0.08em", borderBottom: "1px solid #1a3050" }}>
              ESTIMASI TAGIHAN · {formatRp(effectivePrice)}/kWh
            </div>

            {usages.length === 0 ? (
              <div style={{ padding: 40, textAlign: "center", color: "#3a6070", fontSize: 13 }}>
                Perlu minimal 2 data untuk menghitung tagihan.
              </div>
            ) : (
              <div>
                {[...usages].reverse().map((u) => (
                  <div key={u.id} style={{ padding: "14px 16px", borderBottom: "1px solid rgba(26,48,80,0.6)" }}>
                    {/* Tanggal */}
                    <div style={{ fontSize: 11, color: "#4a7a96", marginBottom: 8, display: "flex", alignItems: "center", gap: 4 }}>
                      {ICON.calendar}
                      <span>{formatDateShort(u.from)} → {formatDateShort(u.date)}</span>
                      <span style={{ color: "#3a6070" }}>({u.days} hari)</span>
                    </div>

                    {/* Main row: pemakaian + tagihan */}
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", marginBottom: 8 }}>
                      <div>
                        <div style={{ fontSize: 10, color: "#3a6070", letterSpacing: "0.06em", marginBottom: 2 }}>PEMAKAIAN</div>
                        <div style={{ fontFamily: "'Syne', sans-serif", fontWeight: 800, fontSize: 24, color: "#00d4aa", lineHeight: 1 }}>
                          {u.kwh_used.toFixed(1)}
                          <span style={{ fontSize: 14, fontWeight: 400, color: "#4a7a96", marginLeft: 4 }}>kWh</span>
                        </div>
                        <div style={{ fontSize: 11, color: "#3a6070", marginTop: 2 }}>{u.daily_avg.toFixed(2)} kWh/hari</div>
                      </div>
                      <div style={{ textAlign: "right" }}>
                        <div style={{ fontSize: 10, color: "#3a6070", letterSpacing: "0.06em", marginBottom: 2 }}>ESTIMASI</div>
                        <div style={{ fontFamily: "'Syne', sans-serif", fontWeight: 800, fontSize: 22, color: "#f59e0b", lineHeight: 1 }}>
                          {formatRp(u.cost)}
                        </div>
                        <div style={{ fontSize: 10, color: "#3a6070", marginTop: 2 }}>
                          {effectiveAbodemen > 0
                            ? `+${formatRp(effectiveAbodemen)} tetap`
                            : `${formatRp(effectivePrice)} × ${u.kwh_used.toFixed(1)}`}
                        </div>
                      </div>
                    </div>

                    {/* Progress bar */}
                    <div style={{ height: 4, background: "#0a1628", borderRadius: 2, overflow: "hidden" }}>
                      <div style={{
                        height: "100%", borderRadius: 2,
                        background: "linear-gradient(90deg, #00d4aa, #f59e0b)",
                        width: `${Math.min(100, (u.kwh_used / (avgMonthly * 2 || 1)) * 100)}%`,
                        transition: "width 0.5s cubic-bezier(.4,0,.2,1)",
                      }} />
                    </div>

                    {u.note && (
                      <div style={{ marginTop: 6, fontSize: 11, color: "#3a6070", display: "flex", alignItems: "center", gap: 4 }}>
                        {ICON.note} {u.note}
                      </div>
                    )}
                  </div>
                ))}

                {/* Summary footer */}
                <div style={{ padding: 16, background: "#081525", borderTop: "1px solid #1a3050" }}>
                  <div style={{ fontSize: 11, color: "#4a7a96", letterSpacing: "0.06em", marginBottom: 10 }}>RINGKASAN</div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                    <div style={{ background: "#0d1f35", borderRadius: 10, padding: "12px" }}>
                      <div style={{ fontSize: 10, color: "#3a6070", marginBottom: 4 }}>RATA-RATA/PERIODE</div>
                      <div style={{ fontFamily: "'Syne', sans-serif", fontWeight: 800, fontSize: 16, color: "#e8f4ff" }}>{formatRp(avgCost)}</div>
                    </div>
                    <div style={{ background: "#0d1f35", borderRadius: 10, padding: "12px" }}>
                      <div style={{ fontSize: 10, color: "#3a6070", marginBottom: 4 }}>PROYEKSI TAHUNAN</div>
                      <div style={{ fontFamily: "'Syne', sans-serif", fontWeight: 800, fontSize: 16, color: "#f59e0b" }}>{formatRp(avgCost * 12)}</div>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ── Footer ── */}
        <div style={{ marginTop: 20, textAlign: "center", fontSize: 10, color: "#1e3550", letterSpacing: "0.05em", lineHeight: 1.6 }}>
          {tariffMode === "CUSTOM"
            ? `Mode custom · ${formatRp(effectivePrice)}/kWh`
            : "Tarif berdasarkan PERPRES & Keputusan Direksi PLN"}<br />
          Estimasi tidak mengikat
        </div>

      </div>
    </div>
  );
}

// ─── StatCard ─────────────────────────────────────────────────────────────────
function StatCard({ icon, color, label, value, sub }) {
  return (
    <div style={{
      background: "#0d1f35", borderRadius: 14, padding: "14px 12px",
      border: "1px solid #1a3050",
    }}>
      <div style={{ color, marginBottom: 6 }}>{icon}</div>
      <div style={{ fontSize: 10, color: "#4a7a96", letterSpacing: "0.06em", marginBottom: 4, lineHeight: 1.4 }}>
        {label.toUpperCase()}
      </div>
      <div style={{ fontFamily: "'Syne', sans-serif", fontWeight: 800, fontSize: 18, color: "#e8f4ff", lineHeight: 1.1 }}>
        {value}
      </div>
      <div style={{ fontSize: 10, color: "#3a6070", marginTop: 4, lineHeight: 1.4 }}>{sub}</div>
    </div>
  );
}
