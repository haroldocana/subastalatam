import { useCallback, useEffect, useState } from "react";

const API_BASE = import.meta.env.VITE_API_URL || "";

async function fetchJsonSafe(url, options = {}) {
  const res = await fetch(url, options);
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    throw new Error("Respuesta no JSON del servidor de analítica.");
  }
  if (!res.ok || data?.ok === false) {
    throw new Error(data?.error || `HTTP ${res.status}`);
  }
  return data;
}

export default function AdminAnalyticsConsole({ token }) {
  const [country, setCountry] = useState("GT");
  const [days, setDays] = useState(30);
  const [orderRef, setOrderRef] = useState("SL-GT-6159967");
  const [overview, setOverview] = useState({ funnel: [], creators: [], carriers: [] });
  const [ledgerRows, setLedgerRows] = useState([]);
  const [statusMsg, setStatusMsg] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const authHeaders = {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  };

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await fetchJsonSafe(
        `${API_BASE}/api/admin/analytics/overview?days=${days}&country=${encodeURIComponent(country)}`,
        { headers: authHeaders }
      );
      setOverview({
        funnel: data.funnel || [],
        creators: data.creators || [],
        carriers: data.carriers || [],
      });
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [country, days, token]);

  const refreshViews = async () => {
    setError("");
    setStatusMsg("Refrescando vistas materializadas...");
    try {
      const data = await fetchJsonSafe(`${API_BASE}/api/admin/analytics/refresh`, {
        method: "POST",
        headers: authHeaders,
      });
      await loadOverview();
      setStatusMsg(`Actualizado: ${new Date(data.refreshed_at).toLocaleString("es-GT")}`);
    } catch (err) {
      setStatusMsg("");
      setError(err.message);
    }
  };

  const checkOrderLedger = async () => {
    setError("");
    try {
      const data = await fetchJsonSafe(
        `${API_BASE}/api/admin/analytics/carrier-ledger-check?order=${encodeURIComponent(orderRef.trim())}`,
        { headers: authHeaders }
      );
      setLedgerRows(data.rows || []);
    } catch (err) {
      setError(err.message);
    }
  };

  useEffect(() => {
    if (token) {
      loadOverview();
      checkOrderLedger();
    }
  }, [token, loadOverview]);

  const totals = overview.funnel.reduce(
    (acc, r) => ({
      views: acc.views + Number(r.views || 0),
      liveJoins: acc.liveJoins + Number(r.live_joins || 0),
      bids: acc.bids + Number(r.bids || 0),
      checkouts: acc.checkouts + Number(r.checkouts || 0),
      purchases: acc.purchases + Number(r.purchases || 0),
      gmvUsd: acc.gmvUsd + Number(r.gmv_usd || 0),
    }),
    { views: 0, liveJoins: 0, bids: 0, checkouts: 0, purchases: 0, gmvUsd: 0 }
  );

  return (
    <section className="sl-panel sl-stack" style={{ gap: 16 }}>
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
        }}
      >
        <div>
          <h2 className="sl-section-title" style={{ margin: 0 }}>
            Consola de Analítica & Atribución
          </h2>
          <p className="sl-section-sub" style={{ margin: "2px 0 0" }}>
            Supabase (analytics/ml) · Meta & TikTok Pixel (DCK7P2RC77U6UE01LS3G) · Ledger logístico
          </p>
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          <select
            value={country}
            onChange={(e) => setCountry(e.target.value)}
            className="sl-select"
            style={{ width: "auto" }}
          >
            <option value="GT">Guatemala (GT)</option>
            <option value="US">Estados Unidos (US)</option>
          </select>
          <select
            value={days}
            onChange={(e) => setDays(Number(e.target.value))}
            className="sl-select"
            style={{ width: "auto" }}
          >
            <option value={7}>7 días</option>
            <option value={30}>30 días</option>
            <option value={90}>90 días</option>
          </select>
          <button
            type="button"
            onClick={refreshViews}
            disabled={loading}
            className="sl-btn sl-btn-primary"
          >
            Refrescar Vistas
          </button>
        </div>
      </div>

      {error && (
        <div
          className="sl-panel"
          style={{ padding: 10, background: "#fff1f2", borderColor: "#fecdd3", color: "#9f1239", fontSize: 12.5 }}
        >
          {error}
        </div>
      )}
      {statusMsg && (
        <div style={{ fontSize: 12, color: "#059669", fontWeight: 600 }}>{statusMsg}</div>
      )}

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))",
          gap: 10,
        }}
      >
        <KpiCard label="Vistas" value={totals.views} />
        <KpiCard label="Entradas Live" value={totals.liveJoins} />
        <KpiCard label="Pujas" value={totals.bids} />
        <KpiCard label="Checkouts" value={totals.checkouts} />
        <KpiCard label="Compras" value={totals.purchases} />
        <KpiCard label="GMV (USD)" value={`$${totals.gmvUsd.toFixed(2)}`} />
      </div>

      <TableBlock
        title="Embudo diario (mv_daily_funnel)"
        headers={["Día GT", "Carril", "Vistas", "Live", "Pujas", "Checkouts", "Compras", "GMV USD"]}
        rows={overview.funnel.map((r) => [
          r.day_gt,
          r.shipping_lane,
          r.views,
          r.live_joins,
          r.bids,
          r.checkouts,
          r.purchases,
          Number(r.gmv_usd || 0).toFixed(2),
        ])}
      />

      <TableBlock
        title="Atribución de creadores (mv_creator_attribution)"
        headers={["Código", "Vistas", "Pujas", "Compras", "GMV USD", "Último evento"]}
        rows={overview.creators.map((r) => [
          r.referral_code || "DIRECTO",
          r.attributed_views,
          r.attributed_bids,
          r.attributed_purchases,
          Number(r.attributed_gmv_usd || 0).toFixed(2),
          r.last_event_at ? new Date(r.last_event_at).toLocaleString("es-GT") : "-",
        ])}
      />

      <TableBlock
        title="Desempeño de couriers (mv_carrier_performance)"
        headers={["Courier", "Modo", "Guías", "Entregadas", "% Entrega", "Devengado USD", "Liquidado USD"]}
        rows={overview.carriers.map((r) => [
          r.carrier_name,
          r.shipping_mode,
          r.total_labels,
          r.delivered_labels,
          `${Number(r.delivery_rate_pct || 0).toFixed(1)}%`,
          Number(r.accrued_usd || 0).toFixed(2),
          Number(r.settled_usd || 0).toFixed(2),
        ])}
      />

      <div className="sl-panel sl-stack" style={{ gap: 10, background: "var(--surface-soft)" }}>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", justifyContent: "space-between" }}>
          <strong style={{ fontSize: 13 }}>Conciliación de orden en carrier_settlement_ledger</strong>
          <div style={{ display: "flex", gap: 8 }}>
            <input
              value={orderRef}
              onChange={(e) => setOrderRef(e.target.value)}
              placeholder="SL-GT-6159967"
              className="sl-input"
              style={{ width: 180 }}
            />
            <button type="button" onClick={checkOrderLedger} className="sl-btn sl-btn-dark">
              Auditar
            </button>
          </div>
        </div>
        <pre
          style={{
            margin: 0,
            fontSize: 11.5,
            background: "#0f172a",
            color: "#e2e8f0",
            padding: 12,
            borderRadius: 10,
            overflowX: "auto",
          }}
        >
          {JSON.stringify(ledgerRows, null, 2)}
        </pre>
      </div>
    </section>
  );
}

function KpiCard({ label, value }) {
  return (
    <div className="sl-panel" style={{ padding: 12, background: "var(--surface-soft)" }}>
      <div className="sl-card-meta" style={{ margin: 0 }}>{label}</div>
      <div style={{ fontSize: 18, fontWeight: 900, marginTop: 4 }}>{value}</div>
    </div>
  );
}

function TableBlock({ title, headers, rows }) {
  return (
    <div className="sl-panel sl-stack" style={{ gap: 8, background: "var(--surface-soft)" }}>
      <strong style={{ fontSize: 13 }}>{title}</strong>
      <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
          <thead>
            <tr style={{ borderBottom: "1px solid var(--line)", color: "var(--muted)", textAlign: "left" }}>
              {headers.map((h) => (
                <th key={h} style={{ padding: "8px 10px", whiteSpace: "nowrap" }}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={headers.length} style={{ padding: 10, color: "var(--muted)" }}>
                  Sin registros para el filtro actual.
                </td>
              </tr>
            ) : (
              rows.map((cells, i) => (
                <tr key={i} style={{ borderBottom: "1px solid var(--line)" }}>
                  {cells.map((c, j) => (
                    <td key={j} style={{ padding: "8px 10px", whiteSpace: "nowrap" }}>{c}</td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
