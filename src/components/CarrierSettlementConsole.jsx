import React, { useEffect, useState } from "react";
import { RefreshCw, CheckCircle2, DollarSign, Truck, AlertCircle } from "lucide-react";

export default function CarrierSettlementConsole({
  mode = "CARRIER", // "ADMIN" | "CARRIER"
  apiUrl = "",
  token = "",
  currentUser = null,
}) {
  const isAdmin = mode === "ADMIN";

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  // Admin state
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [carrierIdFilter, setCarrierIdFilter] = useState("");
  const [adminTotals, setAdminTotals] = useState({
    guides: 0,
    gross: 0,
    commission: 0,
    netPayable: 0,
  });
  const [adminItems, setAdminItems] = useState([]);
  const [carriers, setCarriers] = useState([]);

  // Commission editor state (Admin)
  const [commCarrierId, setCommCarrierId] = useState("");
  const [commType, setCommType] = useState("FIXED");
  const [commValue, setCommValue] = useState("4.00");
  const [commCurrency, setCommCurrency] = useState("GTQ");
  const [commCycle, setCommCycle] = useState("WEEKLY");

  // Close settlement batch state (Admin)
  const [closeCarrierId, setCloseCarrierId] = useState("");
  const [payoutReference, setPayoutReference] = useState("");
  const [adminNote, setAdminNote] = useState("");

  // Carrier state
  const [carrierSummary, setCarrierSummary] = useState({
    carriers: [],
    byStatus: [],
    heldGuides: 0,
  });
  const [carrierItems, setCarrierItems] = useState([]);

  const authHeaders = {
    "Content-Type": "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };

  async function loadAdminData() {
    if (!apiUrl || !token) return;
    setLoading(true);
    setErrorMsg("");
    try {
      const qs = new URLSearchParams();
      if (statusFilter && statusFilter !== "ALL") qs.set("status", statusFilter);
      if (carrierIdFilter.trim()) qs.set("carrierId", carrierIdFilter.trim());

      const [settleRes, carRes] = await Promise.all([
        fetch(`${apiUrl}/api/admin/logistics/settlements?${qs.toString()}`, {
          headers: authHeaders,
        }),
        fetch(`${apiUrl}/api/admin/carriers`, { headers: authHeaders }),
      ]);

      const settleData = await settleRes.json().catch(() => ({}));
      if (!settleRes.ok) {
        throw new Error(settleData.error || `Error HTTP ${settleRes.status} cargando cuadre.`);
      }
      setAdminTotals(
        settleData.totals || { guides: 0, gross: 0, commission: 0, netPayable: 0 }
      );
      setAdminItems(Array.isArray(settleData.items) ? settleData.items : []);

      if (carRes.ok) {
        const carData = await carRes.json().catch(() => ({}));
        const list = Array.isArray(carData.carriers) ? carData.carriers : [];
        setCarriers(list);
        if (!commCarrierId && list[0]?.id) setCommCarrierId(String(list[0].id));
        if (!closeCarrierId && list[0]?.id) setCloseCarrierId(String(list[0].id));
      }
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function loadCarrierData() {
    if (!apiUrl || !token) return;
    setLoading(true);
    setErrorMsg("");
    try {
      const [sumRes, itemsRes] = await Promise.all([
        fetch(`${apiUrl}/api/carrier/settlements/summary`, { headers: authHeaders }),
        fetch(`${apiUrl}/api/carrier/settlements/items`, { headers: authHeaders }),
      ]);

      const sumData = await sumRes.json().catch(() => ({}));
      if (!sumRes.ok) {
        throw new Error(sumData.error || `Error HTTP ${sumRes.status} cargando resumen.`);
      }
      const itemsData = await itemsRes.json().catch(() => ({}));
      if (!itemsRes.ok) {
        throw new Error(itemsData.error || `Error HTTP ${itemsRes.status} cargando detalle.`);
      }

      setCarrierSummary({
        carriers: Array.isArray(sumData.carriers) ? sumData.carriers : [],
        byStatus: Array.isArray(sumData.byStatus) ? sumData.byStatus : [],
        heldGuides: Number(sumData.heldGuides || 0),
      });
      setCarrierItems(Array.isArray(itemsData.items) ? itemsData.items : []);
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (isAdmin) {
      loadAdminData();
    } else {
      loadCarrierData();
    }
  }, [mode, statusFilter, apiUrl, token]);

  async function handleSaveCommission(e) {
    e.preventDefault();
    setErrorMsg("");
    setSuccessMsg("");
    if (!commCarrierId) {
      setErrorMsg("Selecciona un transportista.");
      return;
    }
    try {
      const res = await fetch(`${apiUrl}/api/admin/carriers/${commCarrierId}/commission`, {
        method: "PATCH",
        headers: authHeaders,
        body: JSON.stringify({
          commissionType: commType,
          commissionValue: Number(commValue),
          settlementCurrency: commCurrency,
          payoutCycle: commCycle,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "No se pudo actualizar la comisión.");
      setSuccessMsg(
        `Comisión actualizada para ${data.carrier?.carrier_name || `carrier #${commCarrierId}`} (${commType}: ${commValue} ${commCurrency}).`
      );
      await loadAdminData();
    } catch (err) {
      setErrorMsg(err.message);
    }
  }

  async function handleCloseSettlement(e) {
    e.preventDefault();
    setErrorMsg("");
    setSuccessMsg("");
    if (!closeCarrierId || !payoutReference.trim()) {
      setErrorMsg("Selecciona transportista e ingresa la referencia bancaria del pago.");
      return;
    }
    try {
      const res = await fetch(`${apiUrl}/api/admin/logistics/settlements/close`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          carrierId: Number(closeCarrierId),
          payoutReference: payoutReference.trim(),
          adminNote: adminNote.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "No se pudo cerrar el corte.");
      setSuccessMsg(
        `Corte ${data.batchId} cerrado: ${data.settledCount} guía(s) marcadas como PAID.`
      );
      setPayoutReference("");
      setAdminNote("");
      await loadAdminData();
    } catch (err) {
      setErrorMsg(err.message);
    }
  }

  const rows = isAdmin ? adminItems : carrierItems;

  return (
    <div className="sl-panel sl-stack" style={{ gap: 16 }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: 10,
        }}
      >
        <div>
          <p className="sl-card-cat" style={{ color: "var(--brand)" }}>
            {isAdmin ? "Administración Logística" : "Portal de Transportista"}
          </p>
          <h2 style={{ margin: 0, fontSize: 18, fontWeight: 900 }}>
            {isAdmin
              ? "Cuadre de Comisiones por Guía (Admin)"
              : "Mi Cuadre de Envíos y Comisiones"}
          </h2>
        </div>

        <button
          type="button"
          className="sl-btn sl-btn-light"
          disabled={loading}
          onClick={() => (isAdmin ? loadAdminData() : loadCarrierData())}
        >
          <RefreshCw size={14} />
          {loading ? "Actualizando..." : "Actualizar"}
        </button>
      </div>

      {errorMsg && (
        <div
          className="sl-panel"
          style={{
            padding: 10,
            background: "#fff1f2",
            borderColor: "#fecdd3",
            color: "#9f1239",
            fontSize: 12.5,
          }}
        >
          <AlertCircle size={14} style={{ display: "inline", marginRight: 6 }} />
          {errorMsg}
        </div>
      )}

      {successMsg && (
        <div
          className="sl-panel"
          style={{
            padding: 10,
            background: "#ecfdf5",
            borderColor: "#86efac",
            color: "#065f46",
            fontSize: 12.5,
          }}
        >
          <CheckCircle2 size={14} style={{ display: "inline", marginRight: 6 }} />
          {successMsg}
        </div>
      )}

      {isAdmin ? (
        <>
          {/* KPIs Admin */}
          <div className="sl-grid-3" style={{ gap: 10 }}>
            <div className="sl-stat-card">
              <p className="sl-stat-label">Guías devengadas</p>
              <p className="sl-stat-value">{adminTotals.guides}</p>
            </div>
            <div className="sl-stat-card">
              <p className="sl-stat-label">Flete bruto</p>
              <p className="sl-stat-value">Q {Number(adminTotals.gross || 0).toFixed(2)}</p>
            </div>
            <div className="sl-stat-card">
              <p className="sl-stat-label">Comisión SubastaLatam</p>
              <p className="sl-stat-value" style={{ color: "#059669" }}>
                Q {Number(adminTotals.commission || 0).toFixed(2)}
              </p>
              <p className="sl-stat-sub">
                Neto a pagar al courier: Q {Number(adminTotals.netPayable || 0).toFixed(2)}
              </p>
            </div>
          </div>

          {/* Tarifario + Cierre de corte */}
          <div className="sl-grid-2" style={{ gap: 12 }}>
            <form
              onSubmit={handleSaveCommission}
              className="sl-panel sl-stack"
              style={{ gap: 8, background: "var(--surface-soft)" }}
            >
              <strong style={{ fontSize: 13 }}>
                <DollarSign size={14} style={{ display: "inline", marginRight: 4 }} />
                Configurar comisión por guía
              </strong>
              <select
                className="sl-select"
                value={commCarrierId}
                onChange={(e) => setCommCarrierId(e.target.value)}
              >
                <option value="">Selecciona transportista...</option>
                {carriers.map((c) => (
                  <option key={c.id} value={c.id}>
                    #{c.id} · {c.carrier_name} ({c.country_code})
                  </option>
                ))}
              </select>
              <div className="sl-grid-2" style={{ gap: 8 }}>
                <select
                  className="sl-select"
                  value={commType}
                  onChange={(e) => setCommType(e.target.value)}
                >
                  <option value="FIXED">Fija por guía</option>
                  <option value="PERCENT">Porcentaje (%)</option>
                </select>
                <input
                  type="number"
                  step="0.01"
                  className="sl-input"
                  value={commValue}
                  onChange={(e) => setCommValue(e.target.value)}
                  placeholder="Monto o %"
                />
              </div>
              <div className="sl-grid-2" style={{ gap: 8 }}>
                <select
                  className="sl-select"
                  value={commCurrency}
                  onChange={(e) => setCommCurrency(e.target.value)}
                >
                  <option value="GTQ">GTQ</option>
                  <option value="USD">USD</option>
                </select>
                <select
                  className="sl-select"
                  value={commCycle}
                  onChange={(e) => setCommCycle(e.target.value)}
                >
                  <option value="WEEKLY">Semanal</option>
                  <option value="BIWEEKLY">Quincenal</option>
                  <option value="MONTHLY">Mensual</option>
                </select>
              </div>
              <button type="submit" className="sl-btn sl-btn-dark">
                Guardar tarifa
              </button>
            </form>

            <form
              onSubmit={handleCloseSettlement}
              className="sl-panel sl-stack"
              style={{ gap: 8, background: "var(--surface-soft)" }}
            >
              <strong style={{ fontSize: 13 }}>
                <Truck size={14} style={{ display: "inline", marginRight: 4 }} />
                Cerrar corte y marcar PAID
              </strong>
              <select
                className="sl-select"
                value={closeCarrierId}
                onChange={(e) => setCloseCarrierId(e.target.value)}
              >
                <option value="">Selecciona transportista...</option>
                {carriers.map((c) => (
                  <option key={c.id} value={c.id}>
                    #{c.id} · {c.carrier_name} ({c.country_code})
                  </option>
                ))}
              </select>
              <input
                type="text"
                className="sl-input"
                value={payoutReference}
                onChange={(e) => setPayoutReference(e.target.value)}
                placeholder="Referencia bancaria / transferencia *"
              />
              <input
                type="text"
                className="sl-input"
                value={adminNote}
                onChange={(e) => setAdminNote(e.target.value)}
                placeholder="Nota administrativa (opcional)"
              />
              <button type="submit" className="sl-btn sl-btn-primary">
                Cerrar corte ahora
              </button>
            </form>
          </div>

          {/* Filtros de tabla */}
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <select
              className="sl-select"
              style={{ maxWidth: 190 }}
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="ALL">Estado: Todos</option>
              <option value="ACCRUED">ACCRUED (pendiente)</option>
              <option value="IN_SETTLEMENT">IN_SETTLEMENT</option>
              <option value="PAID">PAID (liquidado)</option>
              <option value="REVERSED">REVERSED</option>
            </select>
            <input
              type="text"
              className="sl-input"
              style={{ maxWidth: 180 }}
              value={carrierIdFilter}
              onChange={(e) => setCarrierIdFilter(e.target.value)}
              placeholder="Filtrar carrier ID..."
            />
            <button
              type="button"
              className="sl-btn sl-btn-light"
              onClick={loadAdminData}
            >
              Filtrar
            </button>
          </div>
        </>
      ) : (
        <>
          {/* Resumen Transportista */}
          <div className="sl-grid-3" style={{ gap: 10 }}>
            <div className="sl-stat-card">
              <p className="sl-stat-label">Guías en tránsito (HELD)</p>
              <p className="sl-stat-value">{carrierSummary.heldGuides}</p>
            </div>
            {(carrierSummary.byStatus || []).map((st) => (
              <div key={st.status} className="sl-stat-card">
                <p className="sl-stat-label">{st.status}</p>
                <p className="sl-stat-value">
                  Q {Number(st.net_payable || 0).toFixed(2)}
                </p>
                <p className="sl-stat-sub">
                  {st.guides} guía(s) · Comisión: Q {Number(st.commission || 0).toFixed(2)}
                </p>
              </div>
            ))}
          </div>
        </>
      )}

      {/* Tabla de asientos del ledger */}
      <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
          <thead>
            <tr style={{ textAlign: "left", borderBottom: "1px solid var(--line)" }}>
              <th style={{ padding: 8 }}>Guía</th>
              <th style={{ padding: 8 }}>Modo</th>
              {isAdmin && <th style={{ padding: 8 }}>Transportista</th>}
              <th style={{ padding: 8 }}>Flete Bruto</th>
              <th style={{ padding: 8 }}>Comisión</th>
              <th style={{ padding: 8 }}>Neto</th>
              <th style={{ padding: 8 }}>Estado</th>
              <th style={{ padding: 8 }}>Lote / Ref</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={isAdmin ? 8 : 7} style={{ padding: 14, color: "var(--muted)" }}>
                  No hay asientos de cuadre registrados todavía. Los asientos se crean
                  automáticamente cuando una guía llega a <strong>DELIVERED</strong>.
                </td>
              </tr>
            ) : (
              rows.map((r) => (
                <tr key={r.id} style={{ borderBottom: "1px solid var(--line)" }}>
                  <td style={{ padding: 8 }}>
                    <code>{r.tracking_number}</code>
                  </td>
                  <td style={{ padding: 8 }}>{r.shipping_mode}</td>
                  {isAdmin && (
                    <td style={{ padding: 8 }}>
                      {r.carrier_name || `#${r.carrier_id}`}
                    </td>
                  )}
                  <td style={{ padding: 8 }}>
                    {r.currency_code} {Number(r.gross_shipping || 0).toFixed(2)}
                  </td>
                  <td style={{ padding: 8 }}>
                    {r.currency_code} {Number(r.commission_amount || 0).toFixed(2)}
                  </td>
                  <td style={{ padding: 8, fontWeight: 700 }}>
                    {r.currency_code} {Number(r.net_payable || 0).toFixed(2)}
                  </td>
                  <td style={{ padding: 8 }}>{r.status}</td>
                  <td style={{ padding: 8 }}>
                    {r.payout_batch_id || r.payout_reference || "—"}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
