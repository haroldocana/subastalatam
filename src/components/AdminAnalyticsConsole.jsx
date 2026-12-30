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
    <section className="space-y-6 p-6 bg-slate-950 text-slate-100 rounded-2xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold">Consola de Analítica & Atribución</h2>
          <p className="text-xs text-slate-400">
            Supabase (analytics/ml) · Meta & TikTok Pixel (DCK7P2RC77U6UE01LS3G) · Ledger logístico
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <select
            value={country}
            onChange={(e) => setCountry(e.target.value)}
            className="bg-slate-900 border border-slate-700 rounded px-3 py-1.5 text-sm"
          >
            <option value="GT">Guatemala (GT)</option>
            <option value="US">Estados Unidos (US)</option>
          </select>
          <select
            value={days}
            onChange={(e) => setDays(Number(e.target.value))}
            className="bg-slate-900 border border-slate-700 rounded px-3 py-1.5 text-sm"
          >
            <option value={7}>7 días</option>
            <option value={30}>30 días</option>
            <option value={90}>90 días</option>
          </select>
          <button
            onClick={refreshViews}
            disabled={loading}
            className="bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 px-4 py-1.5 rounded text-sm font-semibold"
          >
            Refrescar Vistas
          </button>
        </div>
      </div>

      {error && <div className="p-3 rounded bg-rose-950 border border-rose-700 text-sm">{error}</div>}
      {statusMsg && <div className="text-xs text-emerald-400">{statusMsg}</div>}

      <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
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

      <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap gap-2 items-center justify-between">
          <h3 className="font-semibold text-sm">Conciliación de orden en carrier_settlement_ledger</h3>
          <div className="flex gap-2">
            <input
              value={orderRef}
              onChange={(e) => setOrderRef(e.target.value)}
              placeholder="SL-GT-6159967"
              className="bg-slate-950 border border-slate-700 rounded px-3 py-1 text-sm"
            />
            <button
              onClick={checkOrderLedger}
              className="bg-sky-600 hover:bg-sky-500 px-3 py-1 rounded text-sm font-semibold"
            >
              Auditar
            </button>
          </div>
        </div>
        <pre className="text-xs bg-slate-950 p-3 rounded overflow-x-auto">
          {JSON.stringify(ledgerRows, null, 2)}
        </pre>
      </div>
    </section>
  );
}

function KpiCard({ label, value }) {
  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl p-3">
      <div className="text-xs text-slate-400">{label}</div>
      <div className="text-lg font-bold mt-1">{value}</div>
    </div>
  );
}

function TableBlock({ title, headers, rows }) {
  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-2">
      <h3 className="font-semibold text-sm">{title}</h3>
      <div className="overflow-x-auto">
        <table className="w-full text-xs text-left">
          <thead className="text-slate-400 border-b border-slate-800">
            <tr>
              {headers.map((h) => (
                <th key={h} className="py-2 pr-3">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={headers.length} className="py-3 text-slate-500">
                  Sin registros para el filtro actual.
                </td>
              </tr>
            ) : (
              rows.map((cells, i) => (
                <tr key={i} className="border-b border-slate-900">
                  {cells.map((c, j) => (
                    <td key={j} className="py-2 pr-3 whitespace-nowrap">{c}</td>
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
