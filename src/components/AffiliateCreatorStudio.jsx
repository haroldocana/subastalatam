import React, { useEffect, useMemo, useState } from "react";
import {
  Share2,
  Copy,
  CheckCircle2,
  Sparkles,
  Users,
  DollarSign,
  TrendingUp,
  RefreshCw,
  ShieldCheck,
  ExternalLink,
  Award,
  Download,
  Lock,
} from "lucide-react";
import { formatCountryMoney } from "../data/catalogData";
import { buildAuthHeaders } from "../utils/authSession";

const API_URL = import.meta.env.VITE_API_URL || "";

const TIER_BENEFITS = [
  {
    name: "Bronce",
    range: "0-9 vendedores",
    subRate: "10%",
    orderRate: "1.0%",
    perk: "Enlace personal + panel de clics y conversiones.",
  },
  {
    name: "Plata",
    range: "10-24 vendedores",
    subRate: "12%",
    orderRate: "1.25%",
    perk: "Comisión escalonada + reportes exportables.",
  },
  {
    name: "Oro",
    range: "25+ vendedores",
    subRate: "15%",
    orderRate: "1.5%",
    perk: "Máxima comisión + prioridad en campañas Live.",
  },
];

const SOCIAL_CHANNELS = [
  "TikTok",
  "Instagram",
  "Facebook",
  "YouTube",
  "WhatsApp",
  "X / Threads",
];

function buildHeaders() {
  return buildAuthHeaders({ "Content-Type": "application/json" });
}

export default function AffiliateCreatorStudio({
  currentUser,
  isAdmin = false,
  country,
  onGoToAuth,
  onNotify,
}) {
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [requestingPayout, setRequestingPayout] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [copiedLink, setCopiedLink] = useState(false);

  const [affiliate, setAffiliate] = useState(null);
  const [summary, setSummary] = useState(null);
  const [referrals, setReferrals] = useState([]);
  const [commissions, setCommissions] = useState([]);
  const [payouts, setPayouts] = useState([]);

  // Formulario de alta/actualización de creador
  const [socialPlatform, setSocialPlatform] = useState("TikTok");
  const [socialHandle, setSocialHandle] = useState("");
  const [customCode, setCustomCode] = useState("");
  const [payoutEmail, setPayoutEmail] = useState("");
  const [bio, setBio] = useState("");
  const [acceptedTerms, setAcceptedTerms] = useState(false);

  // Solicitud de retiro
  const [payoutNotes, setPayoutNotes] = useState("");

  // Panel Admin de afiliados
  const [adminAffiliates, setAdminAffiliates] = useState([]);
  const [adminPayouts, setAdminPayouts] = useState([]);
  const [payoutRefById, setPayoutRefById] = useState({});

  // Pestaña ARCO de privacidad y consentimiento
  const [privacyOptIn, setPrivacyOptIn] = useState(true);
  const [marketingOptIn, setMarketingOptIn] = useState(false);
  const [arcoMessage, setArcoMessage] = useState("");
  const [arcoExportData, setArcoExportData] = useState(null);

  const activeCurrency = country?.currency || "USD";
  const rate = Number(country?.rate || 1);

  const shareUrl = useMemo(() => {
    const base =
      typeof window !== "undefined"
        ? `${window.location.origin}${window.location.pathname}`
        : "https://subastalatam.onrender.com";
    if (!affiliate?.referral_code) return base;
    return `${base}?ref=${encodeURIComponent(affiliate.referral_code)}`;
  }, [affiliate?.referral_code]);

  async function loadCreatorDashboard() {
    if (!API_URL || !currentUser?.id) return;
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`${API_URL}/api/affiliates/me`, {
        headers: buildHeaders(),
      });
      const data = await res.json();
      if (!res.ok) {
        if (res.status === 404) {
          setAffiliate(null);
          setSummary(null);
        } else {
          setError(data.error || "No se pudo cargar el panel de creadores.");
        }
        return;
      }
      setAffiliate(data.affiliate || null);
      setSummary(data.summary || null);
      setReferrals(data.referrals || []);
      setCommissions(data.commissions || []);
      setPayouts(data.payouts || []);
      if (data.affiliate) {
        setSocialPlatform(data.affiliate.social_platform || "TikTok");
        setSocialHandle(data.affiliate.social_handle || "");
        setCustomCode(data.affiliate.referral_code || "");
        setPayoutEmail(data.affiliate.payout_paypal_email || currentUser.email || "");
        setBio(data.affiliate.bio || "");
      } else {
        setPayoutEmail(currentUser.email || "");
      }
    } catch (err) {
      setError(`Error cargando datos de creador: ${err.message}`);
    } finally {
      setLoading(false);
    }
  }

  async function loadAdminDashboard() {
    if (!API_URL || !isAdmin) return;
    try {
      const [affRes, payRes] = await Promise.all([
        fetch(`${API_URL}/api/admin/affiliates`, { headers: buildHeaders() }),
        fetch(`${API_URL}/api/admin/affiliates/payouts`, { headers: buildHeaders() }),
      ]);
      if (affRes.ok) {
        const affData = await affRes.json();
        setAdminAffiliates(affData.affiliates || []);
      }
      if (payRes.ok) {
        const payData = await payRes.json();
        setAdminPayouts(payData.payouts || []);
      }
    } catch {
      // Ignorar si no hay sesión admin
    }
  }

  useEffect(() => {
    if (currentUser?.id) {
      setPrivacyOptIn(currentUser.privacy_opt_in !== false);
      setMarketingOptIn(Boolean(currentUser.marketing_opt_in));
      loadCreatorDashboard();
    } else {
      setAffiliate(null);
      setSummary(null);
    }
    if (isAdmin) {
      loadAdminDashboard();
    }
  }, [currentUser?.id, isAdmin]);

  async function handleEnrollCreator(e) {
    e.preventDefault();
    setError("");
    setNotice("");

    if (!currentUser?.id) {
      setError("Inicia sesión o regístrate primero para activar tu cuenta de creador.");
      return;
    }
    if (!socialHandle.trim()) {
      setError("Indica tu @usuario o canal principal.");
      return;
    }
    if (!acceptedTerms) {
      setError("Debes aceptar las reglas de atribución, antifraude y retención de 15 días.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(`${API_URL}/api/affiliates/enroll`, {
        method: "POST",
        headers: buildHeaders(),
        body: JSON.stringify({
          socialPlatform,
          socialHandle: socialHandle.trim(),
          customCode: customCode.trim(),
          payoutPaypalEmail: (payoutEmail || currentUser.email || "").trim(),
          bio: bio.trim(),
          countryCode: country?.code || "GT",
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "No se pudo activar la cuenta de creador.");
        return;
      }
      setNotice(data.message || "Cuenta de creador activada.");
      onNotify?.(`Creador activado con código ${data.affiliate?.referral_code}.`);
      await loadCreatorDashboard();
      if (isAdmin) await loadAdminDashboard();
    } catch (err) {
      setError(`Error activando creador: ${err.message}`);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCopyShareLink() {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2200);
    } catch {
      setNotice(`Copia tu enlace: ${shareUrl}`);
    }
  }

  async function handleRequestPayout(e) {
    e.preventDefault();
    setError("");
    setNotice("");
    setRequestingPayout(true);
    try {
      const res = await fetch(`${API_URL}/api/affiliates/payouts/request`, {
        method: "POST",
        headers: buildHeaders(),
        body: JSON.stringify({ notes: payoutNotes.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "No se pudo solicitar el retiro.");
        return;
      }
      setPayoutNotes("");
      setNotice(data.message || "Solicitud de retiro enviada.");
      await loadCreatorDashboard();
      if (isAdmin) await loadAdminDashboard();
    } catch (err) {
      setError(`Error solicitando retiro: ${err.message}`);
    } finally {
      setRequestingPayout(false);
    }
  }

  async function handleAdminAffiliateStatus(affiliateId, status) {
    if (!API_URL || !isAdmin) return;
    const res = await fetch(`${API_URL}/api/admin/affiliates/${affiliateId}/status`, {
      method: "PATCH",
      headers: buildHeaders(),
      body: JSON.stringify({ status }),
    });
    if (res.ok) {
      setNotice(`Estado de afiliado #${affiliateId} actualizado a ${status}.`);
      await loadAdminDashboard();
    }
  }

  async function handleAdminPayoutAction(payoutId, action) {
    if (!API_URL || !isAdmin) return;
    const ref = (payoutRefById[payoutId] || "").trim();
    const res = await fetch(`${API_URL}/api/admin/affiliates/payouts/${payoutId}`, {
      method: "PATCH",
      headers: buildHeaders(),
      body: JSON.stringify({
        action,
        payoutReference: ref || `PP-AFF-${Date.now()}`,
      }),
    });
    if (res.ok) {
      setNotice(`Retiro #${payoutId} procesado (${action}).`);
      await loadAdminDashboard();
      await loadCreatorDashboard();
    }
  }

  async function handleSavePrivacy(e) {
    e.preventDefault();
    setArcoMessage("");
    if (!API_URL || !currentUser?.id) return;
    const res = await fetch(`${API_URL}/api/privacy/consent`, {
      method: "POST",
      headers: buildHeaders(),
      body: JSON.stringify({ privacyOptIn, marketingOptIn }),
    });
    const data = await res.json();
    if (res.ok) {
      setArcoMessage("Preferencias ARCO guardadas en tu cuenta.");
    } else {
      setArcoMessage(data.error || "No se pudo guardar privacidad.");
    }
  }

  async function handleExportArcoData() {
    setArcoMessage("");
    if (!API_URL || !currentUser?.id) return;
    const res = await fetch(`${API_URL}/api/privacy/export`, {
      headers: buildHeaders(),
    });
    const data = await res.json();
    if (res.ok) {
      setArcoExportData(data);
      setArcoMessage("Exportación ARCO lista (JSON).");
    }
  }

  const availableUsd = Number(summary?.available_usd || 0);
  const pendingHoldUsd = Number(summary?.pending_hold_usd || 0);
  const paidUsd = Number(summary?.paid_usd || 0);

  return (
    <div className="sl-stack" style={{ gap: 20 }}>
      {/* Encabezado del programa */}
      <section className="sl-panel sl-stack" style={{ gap: 14 }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-start",
            gap: 12,
            flexWrap: "wrap",
          }}
        >
          <div>
            <p className="sl-card-cat" style={{ color: "var(--accent)" }}>
              <Sparkles size={13} style={{ display: "inline", marginRight: 5 }} />
              Programa de Creadores e Influencers · {country?.name || "Latinoamérica"}
            </p>
            <h1 className="sl-section-title">
              Gana comisiones trayendo vendedores y compradores a SubastaLatam
            </h1>
            <p className="sl-section-sub">
              Comparte tu enlace oficial en TikTok, Instagram, Facebook o WhatsApp y gana{" "}
              <strong>10% a 15% recurrente durante los primeros 6 meses</strong> en
              suscripciones pagadas de vendedores + <strong>1.0% a 1.5% en ventas entregadas</strong>{" "}
              (con validación PayPal y retención anti-contracargos de 15 días).
            </p>
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            {currentUser?.id && (
              <button
                type="button"
                onClick={loadCreatorDashboard}
                disabled={loading}
                className="sl-btn sl-btn-light"
              >
                <RefreshCw size={14} />
                {loading ? "Actualizando..." : "Actualizar datos"}
              </button>
            )}
            {!currentUser?.id && onGoToAuth && (
              <button
                type="button"
                onClick={onGoToAuth}
                className="sl-btn sl-btn-primary"
              >
                <ShieldCheck size={14} />
                Iniciar sesión para activar
              </button>
            )}
          </div>
        </div>

        {/* Niveles de comisión */}
        <div className="sl-grid-3" style={{ gap: 12 }}>
          {TIER_BENEFITS.map((t) => (
            <div
              key={t.name}
              className="sl-panel"
              style={{ padding: 14, background: "var(--surface-soft)" }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 800 }}>
                <Award size={15} color="#2563eb" />
                <span>
                  {t.name} ({t.range})
                </span>
              </div>
              <p className="sl-card-desc" style={{ marginTop: 6 }}>
                <strong>{t.subRate}</strong> mensual por suscripción de vendedor (hasta 6
                meses) + <strong>{t.orderRate}</strong> en compras entregadas. {t.perk}
              </p>
            </div>
          ))}
        </div>
      </section>

      {error && (
        <div
          className="sl-panel"
          style={{
            padding: 12,
            background: "#fff1f2",
            borderColor: "#fecdd3",
            color: "#9f1239",
            fontSize: 12.5,
          }}
        >
          {error}
        </div>
      )}

      {notice && (
        <div
          className="sl-panel"
          style={{
            padding: 12,
            background: "#ecfdf5",
            borderColor: "#a7f3d0",
            color: "#065f46",
            fontSize: 12.5,
          }}
        >
          <CheckCircle2 size={14} style={{ display: "inline", marginRight: 6 }} />
          {notice}
        </div>
      )}

      {!currentUser?.id ? (
        <div className="sl-panel sl-stack" style={{ gap: 10 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 800 }}>
            <Lock size={16} />
            <span>Inicia sesión para crear tu enlace de creador y ver tus comisiones</span>
          </div>
          <p className="sl-card-desc">
            Tu cuenta de creador se vincula a tu usuario autenticado con JWT para proteger
            tus retiros por PayPal y registrar la atribución de 30 días.
          </p>
          {onGoToAuth && (
            <button
              type="button"
              onClick={onGoToAuth}
              className="sl-btn sl-btn-primary"
              style={{ width: "fit-content" }}
            >
              Ir a Iniciar sesión / Registro
            </button>
          )}
        </div>
      ) : (
        <>
          {/* KPIs del creador */}
          {affiliate && (
            <section className="sl-grid-3" style={{ gap: 14 }}>
              <div className="sl-stat-card">
                <p className="sl-stat-label">
                  <DollarSign size={13} style={{ display: "inline" }} /> Disponible para
                  retiro (PayPal)
                </p>
                <p className="sl-stat-value">
                  {formatCountryMoney(availableUsd, country || { symbol: "$", rate: 1, currency: "USD" })}
                </p>
                <p className="sl-stat-sub">
                  Equivalente base: USD {availableUsd.toFixed(2)} · Mínimo USD 25.00
                </p>
              </div>
              <div className="sl-stat-card">
                <p className="sl-stat-label">
                  <TrendingUp size={13} style={{ display: "inline" }} /> En retención
                  segura (15 días)
                </p>
                <p className="sl-stat-value">USD {pendingHoldUsd.toFixed(2)}</p>
                <p className="sl-stat-sub">
                  Pagado acumulado: USD {paidUsd.toFixed(2)}
                </p>
              </div>
              <div className="sl-stat-card">
                <p className="sl-stat-label">
                  <Users size={13} style={{ display: "inline" }} /> Red y Nivel actual
                </p>
                <p className="sl-stat-value">
                  {affiliate.tier || "BRONCE"} · {summary?.clicks_30d || 0} clics
                </p>
                <p className="sl-stat-sub">
                  {summary?.sellers_referred || 0} vendedor(es) ·{" "}
                  {summary?.buyers_referred || 0} comprador(es)
                </p>
              </div>
            </section>
          )}

          {/* Enlace oficial para compartir */}
          {affiliate && (
            <section className="sl-panel sl-stack" style={{ gap: 10 }}>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: 8,
                }}
              >
                <div>
                  <strong>
                    Tu enlace oficial de creador ({affiliate.referral_code}) · Estado:{" "}
                    {affiliate.status}
                  </strong>
                  <div className="sl-card-meta">
                    Atribución de 30 días activa · PayPal de cobro:{" "}
                    {affiliate.payout_paypal_email || currentUser.email}
                  </div>
                </div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <button
                    type="button"
                    onClick={handleCopyShareLink}
                    className="sl-btn sl-btn-primary"
                  >
                    {copiedLink ? <CheckCircle2 size={14} /> : <Copy size={14} />}
                    {copiedLink ? "¡Enlace copiado!" : "Copiar enlace ?ref="}
                  </button>
                  <a
                    href={shareUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="sl-btn sl-btn-light"
                  >
                    <ExternalLink size={14} /> Probar enlace
                  </a>
                </div>
              </div>
              <input type="text" readOnly value={shareUrl} className="sl-input" />
            </section>
          )}

          {/* Formulario de alta/edición */}
          <form onSubmit={handleEnrollCreator} className="sl-panel sl-stack" style={{ gap: 12 }}>
            <h2 style={{ margin: 0, fontSize: 17, fontWeight: 900 }}>
              {affiliate
                ? "Actualizar perfil y código de Creador"
                : "Activa tu cuenta de Creador / Influencer"}
            </h2>
            <div className="sl-grid-2" style={{ gap: 12 }}>
              <div>
                <label className="sl-card-meta" style={{ display: "block", fontWeight: 700 }}>
                  Red social principal *
                </label>
                <select
                  value={socialPlatform}
                  onChange={(e) => setSocialPlatform(e.target.value)}
                  className="sl-select"
                >
                  {SOCIAL_CHANNELS.map((ch) => (
                    <option key={ch} value={ch}>
                      {ch}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="sl-card-meta" style={{ display: "block", fontWeight: 700 }}>
                  Tu @usuario o canal *
                </label>
                <input
                  type="text"
                  value={socialHandle}
                  onChange={(e) => setSocialHandle(e.target.value)}
                  placeholder="Ej. @ofertasgt o TiendaLive"
                  className="sl-input"
                />
              </div>
            </div>

            <div className="sl-grid-2" style={{ gap: 12 }}>
              <div>
                <label className="sl-card-meta" style={{ display: "block", fontWeight: 700 }}>
                  Código personalizado (opcional, ej. MARIAVIP)
                </label>
                <input
                  type="text"
                  value={customCode}
                  onChange={(e) => setCustomCode(e.target.value.toUpperCase())}
                  placeholder="Se genera automáticamente si lo dejas vacío"
                  className="sl-input"
                />
              </div>
              <div>
                <label className="sl-card-meta" style={{ display: "block", fontWeight: 700 }}>
                  Correo PayPal para retiros *
                </label>
                <input
                  type="email"
                  value={payoutEmail}
                  onChange={(e) => setPayoutEmail(e.target.value)}
                  placeholder={currentUser.email}
                  className="sl-input"
                />
              </div>
            </div>

            <div>
              <label className="sl-card-meta" style={{ display: "block", fontWeight: 700 }}>
                Temática / audiencia (opcional)
              </label>
              <input
                type="text"
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                placeholder="Ej. Moda, tecnología, autos o remates en vivo"
                className="sl-input"
              />
            </div>

            <label style={{ display: "flex", gap: 8, alignItems: "flex-start", fontSize: 12.5 }}>
              <input
                type="checkbox"
                checked={acceptedTerms}
                onChange={(e) => setAcceptedTerms(e.target.checked)}
                style={{ marginTop: 2 }}
              />
              <span>
                Acepto las reglas del Programa de Creadores: prohibido auto-referido o
                tráfico fraudulento; comisiones sujetas a liquidación real y retención
                anti-contracargos de 15 días.
              </span>
            </label>

            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              <button
                type="submit"
                disabled={submitting}
                className="sl-btn sl-btn-primary"
              >
                <Share2 size={14} />
                {submitting
                  ? "Guardando..."
                  : affiliate
                  ? "Guardar cambios de creador"
                  : "Activar mi enlace de creador"}
              </button>
            </div>
          </form>

          {/* Retiros por PayPal */}
          {affiliate && (
            <form onSubmit={handleRequestPayout} className="sl-panel sl-stack" style={{ gap: 10 }}>
              <h2 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>
                Solicitar retiro de comisiones disponibles (PayPal)
              </h2>
              <div className="sl-grid-2" style={{ gap: 10 }}>
                <input
                  type="text"
                  value={payoutNotes}
                  onChange={(e) => setPayoutNotes(e.target.value)}
                  placeholder="Nota opcional para administración (ej. corte diciembre)"
                  className="sl-input"
                />
                <button
                  type="submit"
                  disabled={requestingPayout || availableUsd < 25}
                  className="sl-btn sl-btn-dark"
                >
                  {requestingPayout
                    ? "Enviando solicitud..."
                    : availableUsd < 25
                    ? "Mínimo USD 25.00 disponible"
                    : `Solicitar retiro de USD ${availableUsd.toFixed(2)}`}
                </button>
              </div>
            </form>
          )}

          {/* Tablas de referidos, comisiones y retiros */}
          {affiliate && (
            <div className="sl-grid-2" style={{ gap: 16 }}>
              <div className="sl-panel sl-stack" style={{ gap: 8 }}>
                <h3 style={{ margin: 0, fontSize: 15, fontWeight: 800 }}>
                  Referidos registrados ({referrals.length})
                </h3>
                {referrals.length === 0 ? (
                  <p className="sl-card-desc">Aún no hay registros con tu enlace.</p>
                ) : (
                  referrals.slice(0, 12).map((r) => (
                    <div
                      key={r.id}
                      style={{
                        padding: 8,
                        borderRadius: 8,
                        border: "1px solid var(--line)",
                        fontSize: 12,
                      }}
                    >
                      <strong>{r.referred_email || `Usuario #${r.referred_user_id}`}</strong>{" "}
                      · {r.attribution_source} ·{" "}
                      {new Date(r.created_at).toLocaleDateString("es-419")}
                    </div>
                  ))
                )}
              </div>

              <div className="sl-panel sl-stack" style={{ gap: 8 }}>
                <h3 style={{ margin: 0, fontSize: 15, fontWeight: 800 }}>
                  Comisiones y retiros ({commissions.length} / {payouts.length})
                </h3>
                {commissions.slice(0, 8).map((c) => (
                  <div
                    key={c.id}
                    style={{
                      padding: 8,
                      borderRadius: 8,
                      border: "1px solid var(--line)",
                      fontSize: 12,
                    }}
                  >
                    <strong>
                      USD {Number(c.commission_amount_usd).toFixed(2)}
                    </strong>{" "}
                    · {c.source_type} · <strong>{c.status}</strong>
                  </div>
                ))}
                {payouts.map((p) => (
                  <div
                    key={p.id}
                    style={{
                      padding: 8,
                      borderRadius: 8,
                      border: "1px solid var(--line)",
                      background: "var(--surface-soft)",
                      fontSize: 12,
                    }}
                  >
                    Retiro #{p.id}: <strong>USD {Number(p.amount_usd).toFixed(2)}</strong> ·{" "}
                    <strong>{p.status}</strong>
                    {p.payout_reference ? ` · Ref: ${p.payout_reference}` : ""}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Derechos ARCO y exportación de datos */}
          <section className="sl-panel sl-stack" style={{ gap: 10 }}>
            <h2 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>
              Privacidad y Derechos ARCO (Consentimiento y Exportación)
            </h2>
            <form onSubmit={handleSavePrivacy} className="sl-stack" style={{ gap: 8 }}>
              <label style={{ display: "flex", gap: 8, fontSize: 12.5 }}>
                <input
                  type="checkbox"
                  checked={privacyOptIn}
                  onChange={(e) => setPrivacyOptIn(e.target.checked)}
                />
                <span>
                  Permitir analítica First-Party anonimizada para recomendaciones en{" "}
                  {activeCurrency}.
                </span>
              </label>
              <label style={{ display: "flex", gap: 8, fontSize: 12.5 }}>
                <input
                  type="checkbox"
                  checked={marketingOptIn}
                  onChange={(e) => setMarketingOptIn(e.target.checked)}
                />
                <span>Recibir alertas de subastas Live y campañas de creadores.</span>
              </label>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button type="submit" className="sl-btn sl-btn-light">
                  Guardar preferencias
                </button>
                <button
                  type="button"
                  onClick={handleExportArcoData}
                  className="sl-btn sl-btn-light"
                >
                  <Download size={14} /> Exportar mis datos (JSON)
                </button>
              </div>
            </form>
            {arcoMessage && (
              <p className="sl-card-meta" style={{ color: "var(--brand)" }}>
                {arcoMessage}
              </p>
            )}
            {arcoExportData && (
              <pre
                style={{
                  background: "#0f172a",
                  color: "#e2e8f0",
                  padding: 12,
                  borderRadius: 10,
                  fontSize: 11,
                  maxHeight: 220,
                  overflow: "auto",
                }}
              >
                {JSON.stringify(arcoExportData, null, 2)}
              </pre>
            )}
          </section>

          {/* Consola Admin de Creadores */}
          {isAdmin && (
            <section className="sl-panel sl-stack" style={{ gap: 12 }}>
              <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
                <h2 style={{ margin: 0, fontSize: 16, fontWeight: 900 }}>
                  Administración de Creadores y Liquidaciones PayPal
                </h2>
                <button
                  type="button"
                  onClick={loadAdminDashboard}
                  className="sl-btn sl-btn-light"
                >
                  Recargar panel admin
                </button>
              </div>

              {adminAffiliates.map((a) => (
                <div
                  key={a.id}
                  style={{
                    padding: 10,
                    borderRadius: 10,
                    border: "1px solid var(--line)",
                    background: "var(--surface-soft)",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    flexWrap: "wrap",
                    gap: 8,
                    fontSize: 12,
                  }}
                >
                  <div>
                    <strong>
                      #{a.id} · {a.referral_code} ({a.email})
                    </strong>{" "}
                    · {a.social_platform} {a.social_handle} · Nivel {a.tier} · Estado:{" "}
                    <strong>{a.status}</strong>
                  </div>
                  <div style={{ display: "flex", gap: 6 }}>
                    <button
                      type="button"
                      onClick={() => handleAdminAffiliateStatus(a.id, "ACTIVE")}
                      className="sl-btn sl-btn-primary"
                    >
                      Activar
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAdminAffiliateStatus(a.id, "SUSPENDED")}
                      className="sl-btn sl-btn-dark"
                    >
                      Suspender
                    </button>
                  </div>
                </div>
              ))}

              {adminPayouts.map((p) => (
                <div
                  key={p.id}
                  style={{
                    padding: 10,
                    borderRadius: 10,
                    border: "1px solid var(--line)",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    flexWrap: "wrap",
                    gap: 8,
                    fontSize: 12,
                  }}
                >
                  <div>
                    <strong>
                      Retiro #{p.id} · {p.referral_code} ({p.payout_paypal_email})
                    </strong>{" "}
                    · USD {Number(p.amount_usd).toFixed(2)} · Estado:{" "}
                    <strong>{p.status}</strong>
                  </div>
                  {p.status === "REQUESTED" && (
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                      <input
                        type="text"
                        value={payoutRefById[p.id] || ""}
                        onChange={(e) =>
                          setPayoutRefById((prev) => ({ ...prev, [p.id]: e.target.value }))
                        }
                        placeholder="Ref. PayPal"
                        className="sl-input"
                        style={{ width: 150 }}
                      />
                      <button
                        type="button"
                        onClick={() => handleAdminPayoutAction(p.id, "MARK_PAID")}
                        className="sl-btn sl-btn-primary"
                      >
                        Marcar pagado
                      </button>
                      <button
                        type="button"
                        onClick={() => handleAdminPayoutAction(p.id, "REJECT")}
                        className="sl-btn sl-btn-dark"
                      >
                        Rechazar
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </section>
          )}
        </>
      )}
    </div>
  );
}
