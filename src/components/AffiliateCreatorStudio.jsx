import React, { useEffect, useState } from "react";
import {
  Crown,
  Copy,
  Check,
  Share2,
  Users,
  Wallet,
  TrendingUp,
  ShieldCheck,
  RefreshCw,
  Sparkles,
  AlertTriangle,
  Lock,
} from "lucide-react";
import SocialInviteHub from "./SocialInviteHub";

const API_BASE = import.meta.env.VITE_API_URL || "";

const PLATFORMS = [
  { value: "TIKTOK", label: "TikTok" },
  { value: "INSTAGRAM", label: "Instagram" },
  { value: "FACEBOOK", label: "Facebook" },
  { value: "YOUTUBE", label: "YouTube" },
  { value: "WHATSAPP", label: "WhatsApp / Comunidad" },
];

function buildAuthHeaders(extra = {}) {
  const token =
    typeof localStorage !== "undefined"
      ? localStorage.getItem("subastalatam_auth_token") ||
        localStorage.getItem("sl_token") ||
        localStorage.getItem("token") ||
        ""
      : "";
  return {
    ...extra,
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

async function safeJson(res) {
  const text = await res.text().catch(() => "");
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    return { error: `Respuesta inesperada del servidor (HTTP ${res.status}).` };
  }
}

export default function AffiliateCreatorStudio({
  currentUser,
  isAdmin = false,
  country,
  onGoToAuth,
  onNotify,
}) {
  const [loading, setLoading] = useState(false);
  const [meData, setMeData] = useState(null);
  const [adminData, setAdminData] = useState(null);
  const [errorMsg, setErrorMsg] = useState("");
  const [successMsg, setSuccessMsg] = useState("");
  const [copiedKey, setCopiedKey] = useState("");

  // Formulario alta creador
  const [primaryPlatform, setPrimaryPlatform] = useState("TIKTOK");
  const [socialHandle, setSocialHandle] = useState("");
  const [referralCodeInput, setReferralCodeInput] = useState("");
  const [payoutEmail, setPayoutEmail] = useState(currentUser?.email || "");
  const [acceptedCreatorTerms, setAcceptedCreatorTerms] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Preferencias de privacidad ARCO
  const [privacyOptIn, setPrivacyOptIn] = useState(true);
  const [marketingOptIn, setMarketingOptIn] = useState(false);
  const [savingPrivacy, setSavingPrivacy] = useState(false);

  // Admin payout busy state
  const [payingId, setPayingId] = useState(null);

  useEffect(() => {
    if (currentUser?.email && !payoutEmail) {
      setPayoutEmail(currentUser.email);
    }
  }, [currentUser?.email]);

  async function loadAll() {
    if (!currentUser || !API_BASE) return;
    setLoading(true);
    setErrorMsg("");
    try {
      const res = await fetch(`${API_BASE}/api/affiliates/me`, {
        headers: buildAuthHeaders(),
      });
      const data = await safeJson(res);
      if (!res.ok) {
        throw new Error(data.error || "No se pudo cargar tu panel de creador.");
      }
      setMeData(data);
      if (data.privacy) {
        setPrivacyOptIn(data.privacy.privacyOptIn !== false);
        setMarketingOptIn(Boolean(data.privacy.marketingOptIn));
      }
      if (data.partner) {
        setPrimaryPlatform(data.partner.primary_platform || "TIKTOK");
        setSocialHandle(data.partner.social_handle || "");
        setPayoutEmail(data.partner.payout_paypal_email || currentUser.email || "");
      }

      if (isAdmin) {
        const aRes = await fetch(`${API_BASE}/api/admin/affiliates/overview`, {
          headers: buildAuthHeaders(),
        });
        const aData = await safeJson(aRes);
        if (aRes.ok) setAdminData(aData);
      }
    } catch (err) {
      setErrorMsg(err.message || "Error consultando el programa de creadores.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, [currentUser?.id, isAdmin]);

  async function handleEnroll(e) {
    e.preventDefault();
    if (!API_BASE) {
      setErrorMsg("Configura VITE_API_URL para activar tu cuenta de creador.");
      return;
    }
    setSubmitting(true);
    setErrorMsg("");
    setSuccessMsg("");
    try {
      const res = await fetch(`${API_BASE}/api/affiliates/enroll`, {
        method: "POST",
        headers: buildAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          primaryPlatform,
          socialHandle,
          referralCode: referralCodeInput,
          payoutPaypalEmail: payoutEmail,
          acceptedCreatorTerms,
        }),
      });
      const data = await safeJson(res);
      if (!res.ok) {
        throw new Error(data.error || "No se pudo activar tu perfil de creador.");
      }
      const msg = data.message || "Cuenta de creador activada correctamente.";
      setSuccessMsg(msg);
      onNotify?.(msg);
      await loadAll();
    } catch (err) {
      setErrorMsg(err.message || "Error registrando perfil de creador.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSavePrivacy() {
    if (!API_BASE || !currentUser) return;
    setSavingPrivacy(true);
    setErrorMsg("");
    setSuccessMsg("");
    try {
      const res = await fetch(`${API_BASE}/api/affiliates/privacy-preferences`, {
        method: "POST",
        headers: buildAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ privacyOptIn, marketingOptIn }),
      });
      const data = await safeJson(res);
      if (!res.ok) {
        throw new Error(data.error || "Error guardando preferencias.");
      }
      const msg = `Preferencias de privacidad actualizadas (SHA-256: ${String(
        data.privacyConsentHash || ""
      ).slice(0, 12)}…).`;
      setSuccessMsg(msg);
      onNotify?.(msg);
    } catch (err) {
      setErrorMsg(err.message || "No se pudieron guardar tus preferencias.");
    } finally {
      setSavingPrivacy(false);
    }
  }

  async function handleAdminCommissionAction(commId, status) {
    if (!API_BASE || !isAdmin) return;
    const payoutReference =
      status === "PAID"
        ? window.prompt(
            "Referencia de pago PayPal / transferencia (opcional):",
            `PP-${Date.now().toString().slice(-6)}`
          ) || ""
        : "REVERSAL_ADMIN";

    setPayingId(commId);
    setErrorMsg("");
    try {
      const res = await fetch(
        `${API_BASE}/api/admin/affiliates/commissions/${commId}/pay`,
        {
          method: "POST",
          headers: buildAuthHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify({ status, payoutReference }),
        }
      );
      const data = await safeJson(res);
      if (!res.ok) {
        throw new Error(data.error || "No se pudo actualizar la comisión.");
      }
      setSuccessMsg(`Comisión #${commId} marcada como ${status}.`);
      await loadAll();
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setPayingId(null);
    }
  }

  async function copyText(key, value) {
    if (!value) return;
    try {
      await navigator.clipboard?.writeText(String(value));
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(""), 1800);
    } catch {
      // Sin permiso portapapeles
    }
  }

  const shareUrl = meData?.shareUrl || "";
  const partner = meData?.partner || null;
  const stats = meData?.stats || null;
  const maxRecurringMonths =
    meData?.policy?.maxRecurringSubscriptionMonths ||
    stats?.maxRecurringSubscriptionMonths ||
    6;
  const contractVersion = meData?.policy?.contractVersion || "2026.12-creator-v2";

  const tiktokBioTemplate = shareUrl
    ? `🔥 Subastas EN VIVO desde Q10 con pago protegido y video SHA-256 👇 ${shareUrl} #AliadoSubastaLatam`
    : "";

  return (
    <section className="sl-stack">
      {/* Encabezado */}
      <div className="sl-panel sl-stack">
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: 12,
          }}
        >
          <div>
            <p className="sl-kicker">
              <Sparkles size={14} /> PROGRAMA DE CREADORES E INFLUENCERS ·{" "}
              {(country?.name || "LATAM").toUpperCase()}
            </p>
            <h1 className="sl-section-title" style={{ marginBottom: 4 }}>
              Gana comisiones trayendo vendedores y compradores a SubastaLatam
            </h1>
            <p className="sl-muted" style={{ margin: 0 }}>
              Comparte tu enlace oficial en TikTok, Instagram, Facebook o WhatsApp y gana{" "}
              <strong>
                10% a 15% recurrente durante los primeros {maxRecurringMonths} meses
              </strong>{" "}
              en suscripciones pagadas de vendedores +{" "}
              <strong>1.0% a 1.5%</strong> en ventas entregadas (con validación PayPal y
              retención anti-contracargos de 15 días).
            </p>
          </div>

          {currentUser && (
            <button
              type="button"
              className="sl-btn-outline"
              onClick={loadAll}
              disabled={loading}
            >
              <RefreshCw size={14} /> {loading ? "Actualizando..." : "Actualizar datos"}
            </button>
          )}
        </div>

        {/* Niveles de comisión */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
            gap: 10,
          }}
        >
          <div className="sl-detail-card" style={{ padding: 12 }}>
            <strong style={{ color: "#92400e" }}>🥉 Bronce (0–9 vendedores)</strong>
            <p className="sl-small sl-muted" style={{ margin: "4px 0 0" }}>
              <strong>10%</strong> mensual por suscripción de vendedor (hasta{" "}
              <strong>{maxRecurringMonths} meses</strong>) + <strong>1.0%</strong> en
              compras entregadas.
            </p>
          </div>
          <div className="sl-detail-card" style={{ padding: 12 }}>
            <strong style={{ color: "#1d4ed8" }}>🥈 Plata (10–24 vendedores)</strong>
            <p className="sl-small sl-muted" style={{ margin: "4px 0 0" }}>
              <strong>12%</strong> mensual por suscripción de vendedor (hasta{" "}
              <strong>{maxRecurringMonths} meses</strong>) + <strong>1.25%</strong> en
              compras entregadas.
            </p>
          </div>
          <div className="sl-detail-card" style={{ padding: 12 }}>
            <strong style={{ color: "#065f46" }}>🥇 Oro (25+ vendedores)</strong>
            <p className="sl-small sl-muted" style={{ margin: "4px 0 0" }}>
              <strong>15%</strong> mensual por suscripción de vendedor (hasta{" "}
              <strong>{maxRecurringMonths} meses</strong>) + <strong>1.5%</strong> en
              compras entregadas + prioridad en Lives.
            </p>
          </div>
        </div>

        {errorMsg && (
          <div
            style={{
              background: "#fff1f2",
              border: "1px solid #fecdd3",
              color: "#9f1239",
              padding: "10px 12px",
              borderRadius: 10,
              fontSize: 13,
            }}
          >
            {errorMsg}
          </div>
        )}
        {successMsg && (
          <div
            style={{
              background: "#ecfdf5",
              border: "1px solid #a7f3d0",
              color: "#065f46",
              padding: "10px 12px",
              borderRadius: 10,
              fontSize: 13,
            }}
          >
            {successMsg}
          </div>
        )}
      </div>

      {/* Visitante sin sesión */}
      {!currentUser && (
        <div className="sl-panel sl-stack" style={{ textAlign: "center", padding: 28 }}>
          <Lock size={28} style={{ margin: "0 auto", color: "#1d4ed8" }} />
          <h2 className="sl-panel-title" style={{ margin: 0 }}>
            Inicia sesión o regístrate gratis para obtener tu enlace de Creador
          </h2>
          <p className="sl-muted" style={{ maxWidth: 520, margin: "0 auto" }}>
            Cualquier creador de TikTok, Instagram, Facebook o WhatsApp puede generar su
            código único en 30 segundos y empezar a acumular comisiones verificadas.
          </p>
          <div>
            <button
              type="button"
              className="sl-btn-primary"
              onClick={() => onGoToAuth?.()}
            >
              Iniciar sesión / Crear cuenta
            </button>
          </div>
        </div>
      )}

      {/* Alta de creador (usuario autenticado aún no inscrito) */}
      {currentUser && !meData?.enrolled && (
        <form className="sl-panel sl-stack" onSubmit={handleEnroll}>
          <h2 className="sl-panel-title" style={{ margin: 0 }}>
            Activa tu cuenta de Creador / Influencer
          </h2>
          <div className="sl-form-grid">
            <div>
              <label className="sl-label">Red social principal *</label>
              <select
                className="sl-input"
                value={primaryPlatform}
                onChange={(e) => setPrimaryPlatform(e.target.value)}
              >
                {PLATFORMS.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="sl-label">Tu @usuario o canal *</label>
              <input
                className="sl-input"
                placeholder="Ej. @ofertasgt o TiendaLive"
                value={socialHandle}
                onChange={(e) => setSocialHandle(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="sl-label">
                Código personalizado (opcional, ej. MARIAVIP)
              </label>
              <input
                className="sl-input"
                placeholder="Déjalo vacío para generar uno automático"
                value={referralCodeInput}
                onChange={(e) =>
                  setReferralCodeInput(
                    e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, "")
                  )
                }
                maxLength={24}
              />
            </div>
            <div>
              <label className="sl-label">Correo PayPal para cobrar comisiones *</label>
              <input
                type="email"
                className="sl-input"
                placeholder="tucorreo@paypal.com"
                value={payoutEmail}
                onChange={(e) => setPayoutEmail(e.target.value)}
                required
              />
            </div>
          </div>

          <label
            style={{
              display: "flex",
              alignItems: "flex-start",
              gap: 10,
              fontSize: 13,
              background: "#f8fafc",
              border: "1px solid #cbd5e1",
              borderRadius: 10,
              padding: 12,
              cursor: "pointer",
            }}
          >
            <input
              type="checkbox"
              checked={acceptedCreatorTerms}
              onChange={(e) => setAcceptedCreatorTerms(e.target.checked)}
              style={{ marginTop: 3 }}
            />
            <span>
              Acepto los{" "}
              <strong>
                Términos para Creadores de Contenido ({contractVersion})
              </strong>
              : las comisiones recurrentes sobre suscripciones de vendedores referidos son
              del <strong>10% al 15%</strong> según nivel y aplican{" "}
              <strong>
                únicamente durante los primeros {maxRecurringMonths} meses (6 ciclos
                mensuales efectivamente pagados)
              </strong>
              ; a partir del mes 7 no generan comisión recurrente. Todas las comisiones se
              acreditan solo sobre pagos confirmados sin contracargo (maduración de 15
              días), queda prohibido el spam, bots o auto-referidos y me comprometo a
              divulgar mi alianza usando <code>#AliadoSubastaLatam</code> o{" "}
              <code>#Publicidad</code>.
            </span>
          </label>

          <div>
            <button
              type="submit"
              className="sl-btn-primary"
              disabled={submitting}
            >
              <Crown size={15} />{" "}
              {submitting ? "Activando..." : "Activar mi enlace de Creador"}
            </button>
          </div>
        </form>
      )}

      {/* Panel activo del Creador */}
      {currentUser && meData?.enrolled && partner && stats && (
        <>
          <div className="sl-panel sl-stack">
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
                <span className="sl-badge">
                  <Crown size={12} /> Rango {partner.tier_label || partner.tier} ·{" "}
                  {partner.sub_commission_percent}% Suscripciones (máx.{" "}
                  {maxRecurringMonths} meses) · {partner.gmv_commission_percent}% Ventas
                </span>
                <h2 className="sl-panel-title" style={{ margin: "6px 0 2px" }}>
                  Tu enlace oficial de referido ({partner.referral_code})
                </h2>
                <p className="sl-small sl-muted" style={{ margin: 0 }}>
                  {partner.primary_platform} ({partner.social_handle}) · Retiros PayPal:{" "}
                  <strong>{partner.payout_paypal_email}</strong>
                </p>
              </div>
              {stats.nextTier && (
                <span className="sl-small" style={{ color: "#1d4ed8", fontWeight: 600 }}>
                  Te faltan {stats.sellersNeededForNext} vendedor(es) activo(s) para subir a{" "}
                  {stats.nextTier}
                </span>
              )}
            </div>

            <div
              style={{
                display: "flex",
                gap: 8,
                flexWrap: "wrap",
                alignItems: "center",
                background: "#eff6ff",
                border: "1px solid #bfdbfe",
                borderRadius: 10,
                padding: 10,
              }}
            >
              <code
                style={{
                  flex: 1,
                  minWidth: 220,
                  fontSize: 13,
                  color: "#1e3a8a",
                  wordBreak: "break-all",
                }}
              >
                {shareUrl}
              </code>
              <button
                type="button"
                className="sl-btn-primary"
                onClick={() => copyText("shareUrl", shareUrl)}
              >
                {copiedKey === "shareUrl" ? <Check size={14} /> : <Copy size={14} />}{" "}
                {copiedKey === "shareUrl" ? "¡Copiado!" : "Copiar enlace"}
              </button>
              <a
                className="sl-btn-outline"
                href={`https://wa.me/?text=${encodeURIComponent(tiktokBioTemplate)}`}
                target="_blank"
                rel="noreferrer"
              >
                <Share2 size={14} /> Compartir WhatsApp
              </a>
            </div>

            <div className="sl-detail-card" style={{ padding: 10 }}>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 8,
                }}
              >
                <strong style={{ fontSize: 12.5 }}>
                  Texto listo para tu bio o comentario fijado en TikTok / Instagram:
                </strong>
                <button
                  type="button"
                  className="sl-btn-outline"
                  onClick={() => copyText("bioText", tiktokBioTemplate)}
                  style={{ padding: "4px 10px", fontSize: 12 }}
                >
                  {copiedKey === "bioText" ? "Copiado" : "Copiar texto"}
                </button>
              </div>
              <p className="sl-small sl-muted" style={{ margin: "6px 0 0" }}>
                {tiktokBioTemplate}
              </p>
            </div>

            {/* 4 KPIs */}
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))",
                gap: 10,
              }}
            >
              <div className="sl-detail-card" style={{ padding: 12 }}>
                <p className="sl-small sl-muted" style={{ margin: 0 }}>
                  Clics en tu enlace
                </p>
                <p style={{ fontSize: 22, fontWeight: 800, margin: "4px 0 0" }}>
                  {stats.clicks}
                </p>
              </div>
              <div className="sl-detail-card" style={{ padding: 12 }}>
                <p className="sl-small sl-muted" style={{ margin: 0 }}>
                  Registros atribuidos
                </p>
                <p style={{ fontSize: 22, fontWeight: 800, margin: "4px 0 0" }}>
                  {stats.totalReferrals}
                </p>
                <p className="sl-small sl-muted" style={{ margin: 0 }}>
                  {stats.referredBuyers} compradores · {stats.activeSubscribedSellers}{" "}
                  vendedores activos
                </p>
              </div>
              <div className="sl-detail-card" style={{ padding: 12 }}>
                <p className="sl-small sl-muted" style={{ margin: 0 }}>
                  En maduración (15 días)
                </p>
                <p
                  style={{
                    fontSize: 22,
                    fontWeight: 800,
                    margin: "4px 0 0",
                    color: "#b45309",
                  }}
                >
                  ${Number(stats.pendingMaturityUsd || 0).toFixed(2)} USD
                </p>
              </div>
              <div className="sl-detail-card" style={{ padding: 12 }}>
                <p className="sl-small sl-muted" style={{ margin: 0 }}>
                  Disponible / Pagado
                </p>
                <p
                  style={{
                    fontSize: 22,
                    fontWeight: 800,
                    margin: "4px 0 0",
                    color: "#065f46",
                  }}
                >
                  ${Number(stats.availableUsd || 0).toFixed(2)} USD
                </p>
                <p className="sl-small sl-muted" style={{ margin: 0 }}>
                  Pagado histórico: ${Number(stats.paidUsd || 0).toFixed(2)} USD
                </p>
              </div>
            </div>
          </div>

          {/* Hub de invitación multicanal */}
          <SocialInviteHub
            shareUrl={shareUrl}
            referralCode={partner.referral_code}
            title={`Subastas y Open House EN VIVO en ${country?.name || "LATAM"}`}
            countryName={country?.name || "Guatemala"}
            campaign="creator_affiliate"
            onNotify={(msg) => setSuccessMsg(msg)}
          />

          {/* Comisiones recientes */}
          <div className="sl-panel sl-stack">
            <h3 className="sl-panel-title" style={{ margin: 0 }}>
              <Wallet size={16} /> Historial de tus comisiones
            </h3>
            {(!meData.recentCommissions || meData.recentCommissions.length === 0) ? (
              <p className="sl-small sl-muted" style={{ margin: 0 }}>
                Aún no tienes comisiones acreditadas. Comparte tu enlace en tu próximo TikTok
                o historia de Instagram para registrar tus primeros vendedores y compradores.
              </p>
            ) : (
              <div style={{ overflowX: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                  <thead>
                    <tr style={{ textAlign: "left", borderBottom: "1px solid #e2e8f0" }}>
                      <th style={{ padding: 8 }}>Tipo</th>
                      <th style={{ padding: 8 }}>Monto base</th>
                      <th style={{ padding: 8 }}>%</th>
                      <th style={{ padding: 8 }}>Tu comisión</th>
                      <th style={{ padding: 8 }}>Estado</th>
                      <th style={{ padding: 8 }}>Madura</th>
                    </tr>
                  </thead>
                  <tbody>
                    {meData.recentCommissions.map((c) => (
                      <tr key={c.id} style={{ borderBottom: "1px solid #f1f5f9" }}>
                        <td style={{ padding: 8 }}>{c.source_type}</td>
                        <td style={{ padding: 8 }}>${Number(c.gross_amount_usd).toFixed(2)}</td>
                        <td style={{ padding: 8 }}>{c.commission_rate_percent}%</td>
                        <td style={{ padding: 8, fontWeight: 700, color: "#065f46" }}>
                          ${Number(c.commission_usd).toFixed(2)} USD
                        </td>
                        <td style={{ padding: 8 }}>{c.status}</td>
                        <td style={{ padding: 8 }}>
                          {c.matures_at
                            ? new Date(c.matures_at).toLocaleDateString()
                            : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {/* Derechos ARCO y Preferencias de Privacidad First-Party */}
      {currentUser && (
        <div className="sl-panel sl-stack">
          <h3 className="sl-panel-title" style={{ margin: 0 }}>
            <ShieldCheck size={16} /> Privacidad, Datos First-Party y Derechos ARCO
          </h3>
          <p className="sl-small sl-muted" style={{ margin: 0 }}>
            Tú controlas cómo se usan tus preferencias dentro de SubastaLatam. Nunca vendemos
            datos personales ni enviamos tu DPI/NIT a modelos externos.
          </p>
          <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13 }}>
            <input
              type="checkbox"
              checked={privacyOptIn}
              onChange={(e) => setPrivacyOptIn(e.target.checked)}
            />
            <span>
              Permitir analítica First-Party anonimizada para mejorar recomendaciones de
              subastas y categorías.
            </span>
          </label>
          <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13 }}>
            <input
              type="checkbox"
              checked={marketingOptIn}
              onChange={(e) => setMarketingOptIn(e.target.checked)}
            />
            <span>
              Recibir alertas de próximos Lives, lotes gancho y promociones de mis categorías
              favoritas (puedes desactivarlo cuando quieras).
            </span>
          </label>
          <div>
            <button
              type="button"
              className="sl-btn-outline"
              onClick={handleSavePrivacy}
              disabled={savingPrivacy}
            >
              {savingPrivacy ? "Guardando..." : "Guardar preferencias de privacidad"}
            </button>
          </div>
        </div>
      )}

      {/* Consola Exclusiva Admin */}
      {isAdmin && adminData && (
        <div className="sl-panel sl-stack" style={{ borderColor: "#93c5fd" }}>
          <p className="sl-kicker">
            <TrendingUp size={14} /> CONSOLA ADMIN · CRECIMIENTO, INFLUENCERS Y SEÑALES ML
          </p>
          <h2 className="sl-panel-title" style={{ margin: 0 }}>
            Ranking de Creadores, Liquidaciones y Retención de Vendedores
          </h2>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))",
              gap: 12,
            }}
          >
            <div className="sl-detail-card" style={{ padding: 12 }}>
              <strong style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <Sparkles size={14} /> Señales First-Party (últimos 30 días)
              </strong>
              {(!adminData.mlSignals30d || adminData.mlSignals30d.length === 0) ? (
                <p className="sl-small sl-muted" style={{ marginTop: 6 }}>
                  Aún sin eventos suficientes. Cada clic <code>?ref=</code>, vista de lote y
                  Live alimentará este tablero automáticamente.
                </p>
              ) : (
                <ul style={{ margin: "8px 0 0", paddingLeft: 18, fontSize: 12.5 }}>
                  {adminData.mlSignals30d.slice(0, 8).map((s, idx) => (
                    <li key={idx}>
                      <strong>{s.event_type}</strong> ({s.category_slug}):{" "}
                      {s.events_count} eventos
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="sl-detail-card" style={{ padding: 12 }}>
              <strong
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 6,
                  color: "#b45309",
                }}
              >
                <AlertTriangle size={14} /> Alerta Churn: Vendedores inactivos (&gt;7 días)
              </strong>
              {(!adminData.sellerChurnAlerts ||
                adminData.sellerChurnAlerts.length === 0) ? (
                <p className="sl-small sl-muted" style={{ marginTop: 6 }}>
                  Sin alertas de fuga de vendedores en este momento.
                </p>
              ) : (
                <ul style={{ margin: "8px 0 0", paddingLeft: 18, fontSize: 12.5 }}>
                  {adminData.sellerChurnAlerts.map((u) => (
                    <li key={u.id}>
                      <strong>{u.full_name || u.email}</strong> ({u.role_type} ·{" "}
                      {u.country_code}) — {u.total_listings} lotes
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          <div>
            <h4 style={{ margin: "8px 0 6px" }}>
              <Users size={14} /> Influencers registrados ({adminData.partners?.length || 0})
            </h4>
            {(!adminData.partners || adminData.partners.length === 0) ? (
              <p className="sl-small sl-muted">Todavía no hay creadores registrados.</p>
            ) : (
              <div style={{ overflowX: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
                  <thead>
                    <tr style={{ textAlign: "left", borderBottom: "1px solid #cbd5e1" }}>
                      <th style={{ padding: 6 }}>Código</th>
                      <th style={{ padding: 6 }}>Creador</th>
                      <th style={{ padding: 6 }}>Rango</th>
                      <th style={{ padding: 6 }}>Clics</th>
                      <th style={{ padding: 6 }}>Referidos</th>
                      <th style={{ padding: 6 }}>Vend. activos</th>
                      <th style={{ padding: 6 }}>Generado</th>
                      <th style={{ padding: 6 }}>Disponible</th>
                    </tr>
                  </thead>
                  <tbody>
                    {adminData.partners.map((p) => (
                      <tr key={p.id} style={{ borderBottom: "1px solid #f1f5f9" }}>
                        <td style={{ padding: 6, fontWeight: 700 }}>{p.referral_code}</td>
                        <td style={{ padding: 6 }}>
                          {p.display_name} ({p.primary_platform}: {p.social_handle})
                        </td>
                        <td style={{ padding: 6 }}>{p.tier}</td>
                        <td style={{ padding: 6 }}>{p.clicks_count}</td>
                        <td style={{ padding: 6 }}>{p.referred_total}</td>
                        <td style={{ padding: 6 }}>{p.active_sellers}</td>
                        <td style={{ padding: 6 }}>${Number(p.generated_usd).toFixed(2)}</td>
                        <td style={{ padding: 6, fontWeight: 700, color: "#065f46" }}>
                          ${Number(p.available_usd).toFixed(2)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {adminData.commissions && adminData.commissions.length > 0 && (
            <div>
              <h4 style={{ margin: "8px 0 6px" }}>Comisiones recientes (Liquidación)</h4>
              <div style={{ overflowX: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
                  <thead>
                    <tr style={{ textAlign: "left", borderBottom: "1px solid #cbd5e1" }}>
                      <th style={{ padding: 6 }}>#</th>
                      <th style={{ padding: 6 }}>Creador / PayPal</th>
                      <th style={{ padding: 6 }}>Origen</th>
                      <th style={{ padding: 6 }}>Comisión</th>
                      <th style={{ padding: 6 }}>Estado</th>
                      <th style={{ padding: 6 }}>Acción</th>
                    </tr>
                  </thead>
                  <tbody>
                    {adminData.commissions.map((c) => (
                      <tr key={c.id} style={{ borderBottom: "1px solid #f1f5f9" }}>
                        <td style={{ padding: 6 }}>#{c.id}</td>
                        <td style={{ padding: 6 }}>
                          {c.affiliate_name || c.referral_code} ({c.payout_paypal_email || "N/D"})
                        </td>
                        <td style={{ padding: 6 }}>{c.source_type}</td>
                        <td style={{ padding: 6, fontWeight: 700 }}>
                          ${Number(c.commission_usd).toFixed(2)} USD
                        </td>
                        <td style={{ padding: 6 }}>{c.status}</td>
                        <td style={{ padding: 6, display: "flex", gap: 6 }}>
                          {c.status !== "PAID" && c.status !== "REVERSED" && (
                            <>
                              <button
                                type="button"
                                className="sl-btn-primary"
                                style={{ padding: "4px 8px", fontSize: 11.5 }}
                                disabled={payingId === c.id}
                                onClick={() => handleAdminCommissionAction(c.id, "PAID")}
                              >
                                Pagar
                              </button>
                              <button
                                type="button"
                                className="sl-btn-outline"
                                style={{ padding: "4px 8px", fontSize: 11.5 }}
                                disabled={payingId === c.id}
                                onClick={() => handleAdminCommissionAction(c.id, "REVERSED")}
                              >
                                Revertir
                              </button>
                            </>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
