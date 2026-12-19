import React, { useEffect, useMemo, useState } from "react";
import {
  Users,
  Globe,
  ShoppingBag,
  Package,
  Radio,
  AlertTriangle,
  Search,
  RefreshCw,
  Download,
  CheckCircle2,
  Ban,
  ShieldCheck,
  Unlock,
} from "lucide-react";

const API_BASE = import.meta.env.VITE_API_URL || "";

function csvEscape(value) {
  if (value === null || value === undefined) return "";
  const str = String(value);
  if (/[",\r\n]/.test(str)) return `"${str.replace(/"/g, '""')}"`;
  return str;
}

function downloadCsv(filename, headers, rows) {
  const head = headers.map((h) => csvEscape(h.label)).join(",");
  const lines = rows.map((r) => headers.map((h) => csvEscape(r[h.key])).join(","));
  const blob = new Blob([`\uFEFF${[head, ...lines].join("\r\n")}`], {
    type: "text/csv;charset=utf-8;",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function formatDate(iso) {
  if (!iso) return "—";
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso).slice(0, 10);
    return d.toLocaleString("es-GT", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return String(iso).slice(0, 16);
  }
}

function StatusBadge({ status, sanctioned }) {
  if (sanctioned) {
    return (
      <span style={{ padding: "2px 8px", borderRadius: 999, fontSize: 11, fontWeight: 800, background: "#fee2e2", color: "#991b1b" }}>
        SANCIONADO UNPAID
      </span>
    );
  }
  const s = String(status || "PENDING").toUpperCase();
  const styles =
    s === "APPROVED" || s === "ACTIVE" || s === "PAID" || s === "LIVE"
      ? { background: "#dcfce7", color: "#166534" }
      : s === "SUSPENDED" || s === "REJECTED" || s === "FAILED"
      ? { background: "#fee2e2", color: "#991b1b" }
      : { background: "#fef3c7", color: "#92400e" };

  return (
    <span style={{ padding: "2px 8px", borderRadius: 999, fontSize: 11, fontWeight: 800, ...styles }}>
      {s}
    </span>
  );
}

export default function AdminGlobalUsersPanel({ currentUser, apiUrl = API_BASE }) {
  const effectiveApi = apiUrl || API_BASE;
  const [activeTab, setActiveTab] = useState("users"); // "users" | "countries" | "orders" | "listings" | "live_strikes"
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [actionNotice, setActionNotice] = useState("");
  const [busyUserId, setBusyUserId] = useState(null);

  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [countryFilter, setCountryFilter] = useState("ALL");

  async function loadGlobalTables() {
    if (!effectiveApi || !currentUser?.email) return;
    setLoading(true);
    setErrorMsg("");
    try {
      const res = await fetch(`${effectiveApi}/api/admin/global-tables`);
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json.error || "No se pudieron cargar las tablas globales.");
      }
      setData(json);
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadGlobalTables();
  }, [currentUser?.email, effectiveApi]);

  async function handleUserAction(userId, action) {
    if (!effectiveApi) return;
    setBusyUserId(userId);
    setActionNotice("");
    setErrorMsg("");
    try {
      const res = await fetch(`${effectiveApi}/api/admin/users/${userId}/manage`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json.error || "No se pudo actualizar el usuario.");
      }
      setActionNotice(json.message || "Usuario actualizado.");
      await loadGlobalTables();
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setBusyUserId(null);
    }
  }

  async function handleExportUsersCsv() {
    if (effectiveApi) {
      try {
        const qs = new URLSearchParams({
          format: "csv",
          role: roleFilter,
          status: statusFilter,
          country: countryFilter,
          search,
        });
        const res = await fetch(`${effectiveApi}/api/admin/global-tables?${qs.toString()}`);
        if (res.ok) {
          const csv = await res.text();
          const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
          const url = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = url;
          a.download = "subastalatam-usuarios-globales.csv";
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          setTimeout(() => URL.revokeObjectURL(url), 1000);
          return;
        }
      } catch {
        // Fallback local abajo
      }
    }
    downloadCsv(
      "subastalatam-usuarios-globales.csv",
      [
        { key: "id", label: "ID" },
        { key: "full_name", label: "Nombre" },
        { key: "email", label: "Correo" },
        { key: "role_type", label: "Rol" },
        { key: "country_code", label: "País" },
        { key: "account_status", label: "Estado" },
        { key: "unpaid_strikes", label: "Strikes Unpaid" },
      ],
      filteredUsers
    );
  }

  const summary = data?.summary || {};
  const byCountry = data?.byCountry || [];
  const allUsers = data?.users || [];
  const recentOrders = data?.recentOrders || [];
  const recentListings = data?.recentListings || [];
  const activeLives = data?.activeLives || [];
  const unpaidStrikes = data?.unpaidStrikes || [];

  const availableCountries = useMemo(() => {
    const set = new Set(allUsers.map((u) => u.country_code).filter(Boolean));
    return ["ALL", ...Array.from(set).sort()];
  }, [allUsers]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allUsers.filter((u) => {
      const uRole = String(u.role_type || u.role || "").toUpperCase();
      const uStatus = String(u.account_status || "").toUpperCase();
      const uCountry = String(u.country_code || "").toUpperCase();
      if (roleFilter !== "ALL" && uRole !== roleFilter) return false;
      if (statusFilter !== "ALL") {
        if (statusFilter === "SANCTIONED" && !u.is_sanctioned_unpaid) return false;
        if (statusFilter !== "SANCTIONED" && uStatus !== statusFilter) return false;
      }
      if (countryFilter !== "ALL" && uCountry !== countryFilter) return false;
      if (q) {
        const hay = `${u.full_name || ""} ${u.email || ""} ${u.id}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [allUsers, search, roleFilter, statusFilter, countryFilter]);

  return (
    <div className="sl-panel sl-stack" style={{ gap: 14 }}>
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
          <h3 style={{ margin: 0, fontSize: 18, fontWeight: 900, display: "flex", alignItems: "center", gap: 8 }}>
            <Globe size={19} color="#1d4ed8" />
            Tablas Globales y Directorio de Usuarios
          </h3>
          <p className="sl-card-desc" style={{ margin: "3px 0 0" }}>
            Control centralizado de usuarios, métricas por país, órdenes PayPal/Escrow, catálogo global, Lives activos y sanciones unpaid.
          </p>
        </div>

        <button
          type="button"
          className="sl-btn sl-btn-light"
          onClick={loadGlobalTables}
          disabled={loading}
        >
          <RefreshCw size={14} /> {loading ? "Actualizando..." : "Actualizar tablas"}
        </button>
      </div>

      {/* KPIs Globales */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
          gap: 10,
        }}
      >
        <div className="sl-panel" style={{ background: "#f8fafc", padding: 12 }}>
          <div style={{ fontSize: 11, color: "#64748b", fontWeight: 700 }}>USUARIOS TOTALES</div>
          <div style={{ fontSize: 22, fontWeight: 900 }}>{summary.totalUsers ?? 0}</div>
          <div style={{ fontSize: 11, color: "#059669", fontWeight: 700 }}>
            {summary.approvedUsers ?? 0} aprobados · {summary.pendingUsers ?? 0} pend.
          </div>
        </div>

        <div className="sl-panel" style={{ background: "#f8fafc", padding: 12 }}>
          <div style={{ fontSize: 11, color: "#64748b", fontWeight: 700 }}>POR ROL</div>
          <div style={{ fontSize: 13, fontWeight: 800, marginTop: 4 }}>
            Compradores: {summary.buyersCount ?? 0}
          </div>
          <div style={{ fontSize: 12, color: "#1d4ed8", fontWeight: 700 }}>
            Vendedores: {summary.sellersCount ?? 0} · Courier: {summary.carriersUsersCount ?? 0}
          </div>
        </div>

        <div className="sl-panel" style={{ background: "#f8fafc", padding: 12 }}>
          <div style={{ fontSize: 11, color: "#64748b", fontWeight: 700 }}>PUBLICACIONES</div>
          <div style={{ fontSize: 22, fontWeight: 900 }}>{summary.totalListings ?? 0}</div>
          <div style={{ fontSize: 11, color: "#475569" }}>
            {summary.activeListings ?? 0} activas · {summary.soldListings ?? 0} vendidas
          </div>
        </div>

        <div className="sl-panel" style={{ background: "#f8fafc", padding: 12 }}>
          <div style={{ fontSize: 11, color: "#64748b", fontWeight: 700 }}>ÓRDENES & ESCROW</div>
          <div style={{ fontSize: 22, fontWeight: 900, color: "#059669" }}>
            ${Number(summary.totalRevenue || 0).toFixed(2)}
          </div>
          <div style={{ fontSize: 11, color: "#475569" }}>
            {summary.paidOrders ?? 0} pagadas · {summary.escrowHeldCount ?? 0} en custodia
          </div>
        </div>

        <div className="sl-panel" style={{ background: "#f8fafc", padding: 12 }}>
          <div style={{ fontSize: 11, color: "#64748b", fontWeight: 700 }}>LIVES & IMPAGOS</div>
          <div style={{ fontSize: 22, fontWeight: 900, color: "#e11d48" }}>
            {summary.activeLivesCount ?? 0} Live
          </div>
          <div style={{ fontSize: 11, color: "#dc2626", fontWeight: 700 }}>
            {summary.sanctionedUsers ?? 0} sancionados · {summary.unpaidStrikesCount ?? 0} strikes
          </div>
        </div>
      </div>

      {errorMsg && (
        <div style={{ padding: 10, borderRadius: 10, background: "#fef2f2", color: "#991b1b", fontSize: 13 }}>
          {errorMsg}
        </div>
      )}
      {actionNotice && (
        <div style={{ padding: 10, borderRadius: 10, background: "#dcfce7", color: "#166534", fontSize: 13 }}>
          {actionNotice}
        </div>
      )}

      {/* Pestañas */}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button
          type="button"
          className={`sl-btn ${activeTab === "users" ? "sl-btn-primary" : "sl-btn-light"}`}
          onClick={() => setActiveTab("users")}
        >
          <Users size={14} /> Usuarios ({allUsers.length})
        </button>
        <button
          type="button"
          className={`sl-btn ${activeTab === "countries" ? "sl-btn-primary" : "sl-btn-light"}`}
          onClick={() => setActiveTab("countries")}
        >
          <Globe size={14} /> Global por País ({byCountry.length})
        </button>
        <button
          type="button"
          className={`sl-btn ${activeTab === "orders" ? "sl-btn-primary" : "sl-btn-light"}`}
          onClick={() => setActiveTab("orders")}
        >
          <ShoppingBag size={14} /> Órdenes & Escrow ({recentOrders.length})
        </button>
        <button
          type="button"
          className={`sl-btn ${activeTab === "listings" ? "sl-btn-primary" : "sl-btn-light"}`}
          onClick={() => setActiveTab("listings")}
        >
          <Package size={14} /> Publicaciones ({recentListings.length})
        </button>
        <button
          type="button"
          className={`sl-btn ${activeTab === "live_strikes" ? "sl-btn-dark" : "sl-btn-light"}`}
          onClick={() => setActiveTab("live_strikes")}
        >
          <Radio size={14} /> Lives ({activeLives.length}) & Impagos ({unpaidStrikes.length})
        </button>
      </div>

      {/* 1. TABLA DE USUARIOS */}
      {activeTab === "users" && (
        <div className="sl-stack" style={{ gap: 10 }}>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <div style={{ position: "relative", flex: "1 1 220px" }}>
              <Search size={14} style={{ position: "absolute", left: 10, top: 12, color: "#64748b" }} />
              <input
                type="text"
                className="sl-input"
                style={{ paddingLeft: 32 }}
                placeholder="Buscar por nombre, correo o ID..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>

            <select className="sl-input" style={{ width: "auto" }} value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)}>
              <option value="ALL">Todos los roles</option>
              <option value="BUYER">Comprador (BUYER)</option>
              <option value="SELLER_BASIC">Vendedor Básico</option>
              <option value="SELLER_LIVE_PRO">Vendedor Live Pro</option>
              <option value="LOGISTICS_PROVIDER">Transportista</option>
              <option value="ADMIN">Admin</option>
            </select>

            <select className="sl-input" style={{ width: "auto" }} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="ALL">Todos los estados</option>
              <option value="APPROVED">Aprobados</option>
              <option value="PENDING_ADMIN_REVIEW">Pendientes</option>
              <option value="SUSPENDED">Suspendidos</option>
              <option value="REJECTED">Rechazados</option>
              <option value="SANCTIONED">Sancionados Unpaid</option>
            </select>

            <select className="sl-input" style={{ width: "auto" }} value={countryFilter} onChange={(e) => setCountryFilter(e.target.value)}>
              {availableCountries.map((c) => (
                <option key={c} value={c}>
                  {c === "ALL" ? "Todos los países" : c}
                </option>
              ))}
            </select>

            <button type="button" className="sl-btn sl-btn-accent" onClick={handleExportUsersCsv}>
              <Download size={14} /> CSV Usuarios
            </button>
          </div>

          <div style={{ width: "100%", overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
              <thead>
                <tr style={{ background: "#f1f5f9", textAlign: "left" }}>
                  <th style={{ padding: "8px 10px", borderBottom: "1px solid #cbd5e1" }}>ID</th>
                  <th style={{ padding: "8px 10px", borderBottom: "1px solid #cbd5e1" }}>Usuario</th>
                  <th style={{ padding: "8px 10px", borderBottom: "1px solid #cbd5e1" }}>Rol / País</th>
                  <th style={{ padding: "8px 10px", borderBottom: "1px solid #cbd5e1" }}>Estado</th>
                  <th style={{ padding: "8px 10px", borderBottom: "1px solid #cbd5e1" }}>Permisos</th>
                  <th style={{ padding: "8px 10px", borderBottom: "1px solid #cbd5e1" }}>Unpaid</th>
                  <th style={{ padding: "8px 10px", borderBottom: "1px solid #cbd5e1" }}>Último acceso</th>
                  <th style={{ padding: "8px 10px", borderBottom: "1px solid #cbd5e1" }}>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {filteredUsers.length === 0 ? (
                  <tr>
                    <td colSpan={8} style={{ padding: 16, textAlign: "center", color: "#64748b" }}>
                      No se encontraron usuarios con los filtros seleccionados.
                    </td>
                  </tr>
                ) : (
                  filteredUsers.map((u) => {
                    const isRowAdmin = String(u.role_type || u.role || "").toUpperCase() === "ADMIN";
                    const perms = [
                      u.can_buy ? "Compra" : null,
                      u.can_sell ? "Venta" : null,
                      u.can_broadcast_live ? "Live" : null,
                      u.can_transport ? "Courier" : null,
                    ]
                      .filter(Boolean)
                      .join(" · ");
                    return (
                      <tr key={u.id} style={{ borderBottom: "1px solid #e2e8f0" }}>
                        <td style={{ padding: "8px 10px", fontWeight: 700 }}>#{u.id}</td>
                        <td style={{ padding: "8px 10px" }}>
                          <div style={{ fontWeight: 800 }}>{u.full_name || "Sin nombre"}</div>
                          <div style={{ color: "#64748b" }}>{u.email}</div>
                        </td>
                        <td style={{ padding: "8px 10px" }}>
                          <div style={{ fontWeight: 700 }}>{u.role_type || u.role}</div>
                          <div style={{ color: "#64748b" }}>{u.country_code || "GT"}</div>
                        </td>
                        <td style={{ padding: "8px 10px" }}>
                          <StatusBadge status={u.account_status} sanctioned={u.is_sanctioned_unpaid} />
                        </td>
                        <td style={{ padding: "8px 10px", color: "#334155" }}>
                          {perms || "Sin permisos activos"}
                        </td>
                        <td style={{ padding: "8px 10px", fontWeight: 800, color: (u.unpaid_strikes || 0) > 0 ? "#dc2626" : "#64748b" }}>
                          {u.unpaid_strikes || 0}/3
                        </td>
                        <td style={{ padding: "8px 10px", whiteSpace: "nowrap", color: "#475569" }}>
                          {formatDate(u.last_login_at || u.created_at)}
                        </td>
                        <td style={{ padding: "8px 10px" }}>
                          {isRowAdmin ? (
                            <span style={{ fontSize: 11, color: "#1d4ed8", fontWeight: 700, display: "inline-flex", alignItems: "center", gap: 4 }}>
                              <ShieldCheck size={13} /> Admin
                            </span>
                          ) : (
                            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                              {u.account_status !== "APPROVED" && (
                                <button
                                  type="button"
                                  className="sl-btn sl-btn-accent"
                                  style={{ padding: "4px 8px", fontSize: 11 }}
                                  disabled={busyUserId === u.id}
                                  onClick={() => handleUserAction(u.id, "APPROVE")}
                                >
                                  <CheckCircle2 size={12} /> Aprobar
                                </button>
                              )}
                              {u.account_status !== "SUSPENDED" && (
                                <button
                                  type="button"
                                  className="sl-btn sl-btn-light"
                                  style={{ padding: "4px 8px", fontSize: 11, color: "#b91c1c" }}
                                  disabled={busyUserId === u.id}
                                  onClick={() => handleUserAction(u.id, "SUSPEND")}
                                >
                                  <Ban size={12} /> Suspender
                                </button>
                              )}
                              {(u.is_sanctioned_unpaid || (u.unpaid_strikes || 0) > 0) && (
                                <button
                                  type="button"
                                  className="sl-btn sl-btn-dark"
                                  style={{ padding: "4px 8px", fontSize: 11 }}
                                  disabled={busyUserId === u.id}
                                  onClick={() => handleUserAction(u.id, "CLEAR_SANCTION")}
                                >
                                  <Unlock size={12} /> Quitar sanción
                                </button>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 2. TABLA GLOBAL POR PAÍS */}
      {activeTab === "countries" && (
        <div className="sl-stack" style={{ gap: 10 }}>
          <div style={{ display: "flex", justifyContent: "flex-end" }}>
            <button
              type="button"
              className="sl-btn sl-btn-accent"
              onClick={() =>
                downloadCsv(
                  "subastalatam-global-por-pais.csv",
                  [
                    { key: "country_code", label: "País" },
                    { key: "users_total", label: "Usuarios" },
                    { key: "buyers", label: "Compradores" },
                    { key: "sellers", label: "Vendedores" },
                    { key: "carriers", label: "Transportistas" },
                    { key: "approved_users", label: "Aprobados" },
                    { key: "active_listings", label: "Pub. Activas" },
                    { key: "sold_listings", label: "Pub. Vendidas" },
                    { key: "orders_paid", label: "Órdenes Pagadas" },
                    { key: "revenue_total", label: "Ingresos Totales" },
                    { key: "active_lives", label: "Lives Activos" },
                  ],
                  byCountry
                )
              }
            >
              <Download size={14} /> Descargar CSV por País
            </button>
          </div>
          <div style={{ width: "100%", overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
              <thead>
                <tr style={{ background: "#f1f5f9", textAlign: "left" }}>
                  <th style={{ padding: "8px 10px", borderBottom: "1px solid #cbd5e1" }}>País</th>
                  <th style={{ padding: "8px 10px", borderBottom: "1px solid #cbd5e1" }}>Usuarios</th>
                  <th style={{ padding: "8px 10px", borderBottom: "1px solid #cbd5e1" }}>Compradores</th>
                  <th style={{ padding: "8px 10px", borderBottom: "1px solid #cbd5e1" }}>Vendedores</th>
                  <th style={{ padding: "8px 10px", borderBottom: "1px solid #cbd5e1" }}>Couriers</th>
                  <th style={{ padding: "8px 10px", borderBottom: "1px solid #cbd5e1" }}>Pub. Activas</th>
                  <th style={{ padding: "8px 10px", borderBottom: "1px solid #cbd5e1" }}>Vendidas</th>
                  <th style={{ padding: "8px 10px", borderBottom: "1px solid #cbd5e1" }}>Órdenes Pagadas</th>
                  <th style={{ padding: "8px 10px", borderBottom: "1px solid #cbd5e1" }}>Ingresos</th>
                  <th style={{ padding: "8px 10px", borderBottom: "1px solid #cbd5e1" }}>Lives</th>
                </tr>
              </thead>
              <tbody>
                {byCountry.length === 0 ? (
                  <tr>
                    <td colSpan={10} style={{ padding: 16, textAlign: "center", color: "#64748b" }}>
                      Sin métricas globales aún.
                    </td>
                  </tr>
                ) : (
                  byCountry.map((c) => (
                    <tr key={c.country_code} style={{ borderBottom: "1px solid #e2e8f0" }}>
                      <td style={{ padding: "8px 10px", fontWeight: 900 }}>{c.country_code}</td>
                      <td style={{ padding: "8px 10px", fontWeight: 700 }}>{c.users_total}</td>
                      <td style={{ padding: "8px 10px" }}>{c.buyers}</td>
                      <td style={{ padding: "8px 10px" }}>{c.sellers}</td>
                      <td style={{ padding: "8px 10px" }}>{c.carriers}</td>
                      <td style={{ padding: "8px 10px" }}>{c.active_listings}</td>
                      <td style={{ padding: "8px 10px" }}>{c.sold_listings}</td>
                      <td style={{ padding: "8px 10px" }}>{c.orders_paid}</td>
                      <td style={{ padding: "8px 10px", fontWeight: 800, color: "#059669" }}>
                        ${Number(c.revenue_total || 0).toFixed(2)}
                      </td>
                      <td style={{ padding: "8px 10px", fontWeight: 700, color: "#e11d48" }}>
                        {c.active_lives}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 3. ÓRDENES & ESCROW GLOBALES */}
      {activeTab === "orders" && (
        <div className="sl-stack" style={{ gap: 10 }}>
          <div style={{ display: "flex", justifyContent: "flex-end" }}>
            <button
              type="button"
              className="sl-btn sl-btn-accent"
              onClick={() =>
                downloadCsv(
                  "subastalatam-ordenes-globales.csv",
                  [
                    { key: "id", label: "Orden ID" },
                    { key: "listing_title", label: "Producto" },
                    { key: "buyer_email", label: "Comprador" },
                    { key: "seller_email", label: "Vendedor" },
                    { key: "country_code", label: "País" },
                    { key: "sale_channel", label: "Canal" },
                    { key: "currency_code", label: "Moneda" },
                    { key: "total_amount", label: "Total" },
                    { key: "payment_status", label: "Pago" },
                    { key: "escrow_status", label: "Escrow" },
                    { key: "tracking_number", label: "Guía" },
                  ],
                  recentOrders
                )
              }
            >
              <Download size={14} /> Descargar CSV Órdenes
            </button>
          </div>
          <div style={{ width: "100%", overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
              <thead>
                <tr style={{ background: "#f1f5f9", textAlign: "left" }}>
                  <th style={{ padding: "8px 10px", borderBottom: "1px solid #cbd5e1" }}>Orden</th>
                  <th style={{ padding: "8px 10px", borderBottom: "1px solid #cbd5e1" }}>Producto</th>
                  <th style={{ padding: "8px 10px", borderBottom: "1px solid #cbd5e1" }}>Comprador / Vendedor</th>
                  <th style={{ padding: "8px 10px", borderBottom: "1px solid #cbd5e1" }}>Canal</th>
                  <th style={{ padding: "8px 10px", borderBottom: "1px solid #cbd5e1" }}>Total</th>
                  <th style={{ padding: "8px 10px", borderBottom: "1px solid #cbd5e1" }}>Pago / Escrow</th>
                  <th style={{ padding: "8px 10px", borderBottom: "1px solid #cbd5e1" }}>Guía / ETA</th>
                </tr>
              </thead>
              <tbody>
                {recentOrders.length === 0 ? (
                  <tr>
                    <td colSpan={7} style={{ padding: 16, textAlign: "center", color: "#64748b" }}>
                      Aún no hay órdenes registradas en la tabla global.
                    </td>
                  </tr>
                ) : (
                  recentOrders.map((o) => (
                    <tr key={o.id} style={{ borderBottom: "1px solid #e2e8f0" }}>
                      <td style={{ padding: "8px 10px", fontWeight: 700 }}>#{o.id}</td>
                      <td style={{ padding: "8px 10px" }}>
                        <div style={{ fontWeight: 700 }}>{o.listing_title || `Lote #${o.listing_id}`}</div>
                        <div style={{ color: "#64748b" }}>{o.country_code} · {formatDate(o.created_at)}</div>
                      </td>
                      <td style={{ padding: "8px 10px" }}>
                        <div>C: {o.buyer_email || "—"}</div>
                        <div style={{ color: "#64748b" }}>V: {o.seller_email || "—"}</div>
                      </td>
                      <td style={{ padding: "8px 10px" }}>{o.sale_channel}</td>
                      <td style={{ padding: "8px 10px", fontWeight: 800 }}>
                        {o.currency_code} {Number(o.total_amount || 0).toFixed(2)}
                      </td>
                      <td style={{ padding: "8px 10px" }}>
                        <StatusBadge status={o.payment_status} />
                        <div style={{ fontSize: 11, color: "#475569", marginTop: 3 }}>{o.escrow_status}</div>
                      </td>
                      <td style={{ padding: "8px 10px" }}>
                        <div style={{ fontWeight: 700 }}>{o.tracking_number || "Pendiente"}</div>
                        <div style={{ fontSize: 11, color: "#64748b" }}>
                          {o.carrier_name || "Courier"} · {o.committed_eta_text || "—"}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 4. PUBLICACIONES GLOBALES */}
      {activeTab === "listings" && (
        <div className="sl-stack" style={{ gap: 10 }}>
          <div style={{ display: "flex", justifyContent: "flex-end" }}>
            <button
              type="button"
              className="sl-btn sl-btn-accent"
              onClick={() =>
                downloadCsv(
                  "subastalatam-publicaciones-globales.csv",
                  [
                    { key: "id", label: "ID" },
                    { key: "item_code", label: "Código" },
                    { key: "title", label: "Título" },
                    { key: "seller_email", label: "Vendedor" },
                    { key: "category_slug", label: "Categoría" },
                    { key: "mode_label", label: "Modalidad" },
                    { key: "country_code", label: "País" },
                    { key: "currency_code", label: "Moneda" },
                    { key: "price", label: "Precio" },
                    { key: "status", label: "Estado" },
                  ],
                  recentListings
                )
              }
            >
              <Download size={14} /> Descargar CSV Publicaciones
            </button>
          </div>
          <div style={{ width: "100%", overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
              <thead>
                <tr style={{ background: "#f1f5f9", textAlign: "left" }}>
                  <th style={{ padding: "8px 10px", borderBottom: "1px solid #cbd5e1" }}>ID / Código</th>
                  <th style={{ padding: "8px 10px", borderBottom: "1px solid #cbd5e1" }}>Producto</th>
                  <th style={{ padding: "8px 10px", borderBottom: "1px solid #cbd5e1" }}>Vendedor</th>
                  <th style={{ padding: "8px 10px", borderBottom: "1px solid #cbd5e1" }}>Modalidad</th>
                  <th style={{ padding: "8px 10px", borderBottom: "1px solid #cbd5e1" }}>Precio</th>
                  <th style={{ padding: "8px 10px", borderBottom: "1px solid #cbd5e1" }}>Estado</th>
                </tr>
              </thead>
              <tbody>
                {recentListings.length === 0 ? (
                  <tr>
                    <td colSpan={6} style={{ padding: 16, textAlign: "center", color: "#64748b" }}>
                      Aún no hay publicaciones guardadas en PostgreSQL.
                    </td>
                  </tr>
                ) : (
                  recentListings.map((l) => (
                    <tr key={l.id} style={{ borderBottom: "1px solid #e2e8f0" }}>
                      <td style={{ padding: "8px 10px", fontWeight: 700 }}>
                        #{l.id} {l.item_code ? `· ${l.item_code}` : ""}
                      </td>
                      <td style={{ padding: "8px 10px" }}>
                        <div style={{ fontWeight: 700 }}>{l.title}</div>
                        <div style={{ color: "#64748b" }}>{l.category_slug} · {l.country_code}</div>
                      </td>
                      <td style={{ padding: "8px 10px" }}>{l.seller_email || "—"}</td>
                      <td style={{ padding: "8px 10px" }}>
                        {l.is_live_auction ? "Subasta Live" : l.mode_label || "Precio Fijo"}
                      </td>
                      <td style={{ padding: "8px 10px", fontWeight: 800 }}>
                        {l.currency_code} {Number(l.price || 0).toFixed(2)}
                      </td>
                      <td style={{ padding: "8px 10px" }}>
                        <StatusBadge status={l.status} />
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 5. LIVES ACTIVOS & STRIKES UNPAID */}
      {activeTab === "live_strikes" && (
        <div className="sl-stack" style={{ gap: 16 }}>
          <div>
            <h4 style={{ margin: "0 0 8px", fontSize: 14, fontWeight: 800, display: "flex", alignItems: "center", gap: 6 }}>
              <Radio size={15} color="#e11d48" /> Transmisiones Live Activas ({activeLives.length})
            </h4>
            <div style={{ width: "100%", overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
                <thead>
                  <tr style={{ background: "#f1f5f9", textAlign: "left" }}>
                    <th style={{ padding: "8px 10px", borderBottom: "1px solid #cbd5e1" }}>Live #</th>
                    <th style={{ padding: "8px 10px", borderBottom: "1px solid #cbd5e1" }}>Anfitrión</th>
                    <th style={{ padding: "8px 10px", borderBottom: "1px solid #cbd5e1" }}>Título / Banner</th>
                    <th style={{ padding: "8px 10px", borderBottom: "1px solid #cbd5e1" }}>Lote en pantalla</th>
                    <th style={{ padding: "8px 10px", borderBottom: "1px solid #cbd5e1" }}>Likes / Reloj</th>
                  </tr>
                </thead>
                <tbody>
                  {activeLives.length === 0 ? (
                    <tr>
                      <td colSpan={5} style={{ padding: 14, textAlign: "center", color: "#64748b" }}>
                        No hay transmisiones Live activas en este momento.
                      </td>
                    </tr>
                  ) : (
                    activeLives.map((s) => (
                      <tr key={s.id} style={{ borderBottom: "1px solid #e2e8f0" }}>
                        <td style={{ padding: "8px 10px", fontWeight: 700 }}>#{s.id} ({s.country_code})</td>
                        <td style={{ padding: "8px 10px" }}>{s.host_name || `Usuario #${s.host_user_id}`}</td>
                        <td style={{ padding: "8px 10px" }}>
                          <div style={{ fontWeight: 700 }}>{s.title}</div>
                          <div style={{ color: "#64748b" }}>{s.stream_banner_text || "—"}</div>
                        </td>
                        <td style={{ padding: "8px 10px" }}>
                          {s.active_listing_title || "Sin lote fijado"}
                        </td>
                        <td style={{ padding: "8px 10px" }}>
                          ♥ {s.likes_count || 0} · {s.default_timer_seconds}s
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div>
            <h4 style={{ margin: "0 0 8px", fontSize: 14, fontWeight: 800, display: "flex", alignItems: "center", gap: 6 }}>
              <AlertTriangle size={15} color="#dc2626" /> Historial Global de Impagos / Strikes Unpaid ({unpaidStrikes.length})
            </h4>
            <div style={{ width: "100%", overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
                <thead>
                  <tr style={{ background: "#fef2f2", textAlign: "left" }}>
                    <th style={{ padding: "8px 10px", borderBottom: "1px solid #fecaca" }}>Fecha</th>
                    <th style={{ padding: "8px 10px", borderBottom: "1px solid #fecaca" }}>Comprador</th>
                    <th style={{ padding: "8px 10px", borderBottom: "1px solid #fecaca" }}>Reportado por</th>
                    <th style={{ padding: "8px 10px", borderBottom: "1px solid #fecaca" }}>Lote / Monto</th>
                    <th style={{ padding: "8px 10px", borderBottom: "1px solid #fecaca" }}>Motivo</th>
                  </tr>
                </thead>
                <tbody>
                  {unpaidStrikes.length === 0 ? (
                    <tr>
                      <td colSpan={5} style={{ padding: 14, textAlign: "center", color: "#64748b" }}>
                        No hay strikes por impagos registrados.
                      </td>
                    </tr>
                  ) : (
                    unpaidStrikes.map((st) => (
                      <tr key={st.id} style={{ borderBottom: "1px solid #fee2e2" }}>
                        <td style={{ padding: "8px 10px" }}>{formatDate(st.created_at)}</td>
                        <td style={{ padding: "8px 10px", fontWeight: 700 }}>
                          {st.buyer_name || st.buyer_email || `#${st.buyer_user_id}`}
                        </td>
                        <td style={{ padding: "8px 10px" }}>{st.seller_email || `#${st.seller_user_id}`}</td>
                        <td style={{ padding: "8px 10px" }}>
                          {st.listing_title || `Lote #${st.listing_id || "—"}`} · {st.currency_code} {Number(st.amount || 0).toFixed(2)}
                        </td>
                        <td style={{ padding: "8px 10px" }}>{st.reason}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
