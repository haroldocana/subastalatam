import React, { useEffect, useState } from "react";
import {
  ShieldCheck,
  KeyRound,
  Mail,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  Copy,
  Check,
  Lock,
  Clock,
  Activity,
  X,
} from "lucide-react";

async function parseJsonSafe(res) {
  const text = await res.text().catch(() => "");
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    return { error: `Respuesta inesperada del servidor (HTTP ${res.status}).` };
  }
}

function StatusPill({ ok, labelOk, labelFail, warn = false }) {
  const bg = ok ? "#ecfdf5" : warn ? "#fffbeb" : "#fff1f2";
  const color = ok ? "#065f46" : warn ? "#92400e" : "#9f1239";
  const border = ok ? "#a7f3d0" : warn ? "#fcd34d" : "#fecdd3";

  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 6,
        padding: "4px 10px",
        borderRadius: 999,
        fontSize: 12,
        fontWeight: 700,
        background: bg,
        color,
        border: `1px solid ${border}`,
      }}
    >
      {ok ? <CheckCircle2 size={13} /> : <AlertCircle size={13} />}
      {ok ? labelOk : labelFail}
    </span>
  );
}

export default function SecurityAccountPanel({
  mode = "forgot", // "forgot" | "verify-email" | "admin-security"
  apiUrl = "",
  defaultEmail = "",
  currentUser = null,
  isAdmin = false,
  onClose,
  onPasswordResetSuccess,
  onEmailVerified,
}) {
  // Estados para recuperación de contraseña
  const [step, setStep] = useState("request"); // "request" | "confirm" | "done"
  const [email, setEmail] = useState(defaultEmail || currentUser?.email || "");
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [noticeMsg, setNoticeMsg] = useState("");

  // Estados para verificación de correo
  const [verifySent, setVerifySent] = useState(false);
  const [verifyCode, setVerifyCode] = useState("");

  // Estados para panel de seguridad del Admin
  const [overview, setOverview] = useState(null);
  const [loadingOverview, setLoadingOverview] = useState(false);
  const [copiedCode, setCopiedCode] = useState("");

  useEffect(() => {
    if (defaultEmail && !email) {
      setEmail(defaultEmail);
    }
  }, [defaultEmail, email]);

  async function loadAdminOverview() {
    if (!apiUrl || !isAdmin) return;
    setLoadingOverview(true);
    setErrorMsg("");
    try {
      const res = await fetch(`${apiUrl}/api/admin/security/overview`);
      const data = await parseJsonSafe(res);
      if (!res.ok) {
        throw new Error(data.error || "No se pudo cargar el estado de seguridad.");
      }
      setOverview(data);
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setLoadingOverview(false);
    }
  }

  useEffect(() => {
    if (mode === "admin-security" && isAdmin && apiUrl) {
      loadAdminOverview();
    }
  }, [mode, isAdmin, apiUrl]);

  async function handleRequestResetCode(e) {
    e.preventDefault();
    setErrorMsg("");
    setNoticeMsg("");

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes("@")) {
      setErrorMsg("Ingresa tu correo electrónico registrado.");
      return;
    }
    if (!apiUrl) {
      setErrorMsg("Conecta el backend (VITE_API_URL) para recuperar tu contraseña.");
      return;
    }

    setLoading(true);
    try {
      const res = await fetch(`${apiUrl}/api/auth/forgot-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: cleanEmail }),
      });
      const data = await parseJsonSafe(res);
      if (!res.ok) {
        throw new Error(data.error || "No se pudo solicitar el código.");
      }
      setNoticeMsg(
        data.message ||
          "Si el correo está registrado, generamos tu código de 6 dígitos (válido por 15 minutos)."
      );
      setStep("confirm");
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleConfirmResetPassword(e) {
    e.preventDefault();
    setErrorMsg("");
    setNoticeMsg("");

    const cleanEmail = email.trim().toLowerCase();
    const cleanCode = code.trim();

    if (!cleanEmail || !cleanEmail.includes("@")) {
      setErrorMsg("Correo electrónico inválido.");
      return;
    }
    if (!/^\d{6}$/.test(cleanCode)) {
      setErrorMsg("Ingresa el código numérico de 6 dígitos.");
      return;
    }
    if (newPassword.length < 8) {
      setErrorMsg("La nueva contraseña debe tener al menos 8 caracteres.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMsg("Las contraseñas no coinciden.");
      return;
    }

    setLoading(true);
    try {
      const res = await fetch(`${apiUrl}/api/auth/reset-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: cleanEmail,
          code: cleanCode,
          newPassword,
        }),
      });
      const data = await parseJsonSafe(res);
      if (!res.ok) {
        throw new Error(data.error || "No se pudo actualizar la contraseña.");
      }
      setNoticeMsg(
        data.message ||
          "Contraseña restablecida con éxito. Ya puedes iniciar sesión."
      );
      setStep("done");
      setCode("");
      setNewPassword("");
      setConfirmPassword("");
      onPasswordResetSuccess?.(cleanEmail);
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleSendEmailVerification() {
    setErrorMsg("");
    setNoticeMsg("");
    if (!apiUrl) {
      setErrorMsg("Backend no conectado.");
      return;
    }
    setLoading(true);
    try {
      const res = await fetch(`${apiUrl}/api/auth/send-verification`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });
      const data = await parseJsonSafe(res);
      if (!res.ok) {
        throw new Error(data.error || "No se pudo generar el código.");
      }
      setVerifySent(true);
      setNoticeMsg(data.message || "Código de verificación generado.");
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleVerifyEmailCode(e) {
    e.preventDefault();
    setErrorMsg("");
    setNoticeMsg("");

    const cleanCode = verifyCode.trim();
    if (!/^\d{6}$/.test(cleanCode)) {
      setErrorMsg("El código debe tener 6 dígitos.");
      return;
    }

    setLoading(true);
    try {
      const res = await fetch(`${apiUrl}/api/auth/verify-email`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: cleanCode }),
      });
      const data = await parseJsonSafe(res);
      if (!res.ok) {
        throw new Error(data.error || "Código incorrecto.");
      }
      setNoticeMsg(data.message || "Correo verificado correctamente.");
      setVerifyCode("");
      setVerifySent(false);
      onEmailVerified?.();
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleCopy(text) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCode(text);
      setTimeout(() => setCopiedCode(""), 1800);
    } catch {
      // Ignorar si el navegador bloquea portapapeles
    }
  }

  // =========================================================================
  // MODO 1: VERIFICACIÓN DE CORREO PARA USUARIO CONECTADO
  // =========================================================================
  if (mode === "verify-email") {
    if (!currentUser?.email) return null;

    if (currentUser.email_verified) {
      return (
        <div
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            padding: "5px 10px",
            borderRadius: 999,
            background: "#ecfdf5",
            color: "#065f46",
            border: "1px solid #a7f3d0",
            fontSize: 12,
            fontWeight: 700,
          }}
        >
          <CheckCircle2 size={14} /> Correo verificado
        </div>
      );
    }

    return (
      <div
        className="sl-panel sl-stack"
        style={{
          gap: 10,
          background: "#fffbeb",
          border: "1px solid #fcd34d",
          padding: 14,
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: 8,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Mail size={16} color="#92400e" />
            <strong style={{ fontSize: 13, color: "#78350f" }}>
              Verifica tu correo ({currentUser.email})
            </strong>
          </div>
          {!verifySent && (
            <button
              type="button"
              className="sl-btn sl-btn-primary"
              style={{ padding: "6px 12px", fontSize: 12 }}
              onClick={handleSendEmailVerification}
              disabled={loading}
            >
              {loading ? "Generando..." : "Enviar código de 6 dígitos"}
            </button>
          )}
        </div>

        {noticeMsg && (
          <div style={{ fontSize: 12, color: "#065f46", fontWeight: 600 }}>
            {noticeMsg}
          </div>
        )}
        {errorMsg && (
          <div style={{ fontSize: 12, color: "#b91c1c", fontWeight: 600 }}>
            {errorMsg}
          </div>
        )}

        {verifySent && (
          <form
            onSubmit={handleVerifyEmailCode}
            style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}
          >
            <input
              type="text"
              inputMode="numeric"
              maxLength={6}
              placeholder="Código de 6 dígitos"
              value={verifyCode}
              onChange={(e) => setVerifyCode(e.target.value.replace(/\D/g, ""))}
              style={{
                padding: "8px 10px",
                borderRadius: 10,
                border: "1px solid #cbd5e1",
                width: 170,
                fontWeight: 700,
                letterSpacing: 3,
              }}
            />
            <button
              type="submit"
              className="sl-btn sl-btn-primary"
              style={{ padding: "8px 14px", fontSize: 12 }}
              disabled={loading}
            >
              {loading ? "Validando..." : "Confirmar correo"}
            </button>
            <button
              type="button"
              className="sl-btn sl-btn-light"
              style={{ padding: "8px 12px", fontSize: 12 }}
              onClick={handleSendEmailVerification}
              disabled={loading}
            >
              Reenviar
            </button>
          </form>
        )}
      </div>
    );
  }

  // =========================================================================
  // MODO 2: PANEL ADMIN DE SEGURIDAD, RATE LIMIT Y WORKER DE SUBASTAS
  // =========================================================================
  if (mode === "admin-security") {
    if (!isAdmin) return null;

    const env = overview?.environment || {};
    const rl = overview?.rateLimitStats || {};
    const worker = overview?.auctionWorker || {};
    const assistCodes = overview?.pendingAdminAssistCodes || [];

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
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <ShieldCheck size={20} color="#1d4ed8" />
            <div>
              <h3 style={{ margin: 0, fontSize: 16, fontWeight: 900 }}>
                Seguridad de Producción y Worker de Subastas
              </h3>
              <p className="sl-card-desc" style={{ margin: 0, fontSize: 12 }}>
                Cabeceras HTTP, protección anti-bots/Gemini, cierre automático de subastas de 6 días y códigos de soporte.
              </p>
            </div>
          </div>

          <button
            type="button"
            className="sl-btn sl-btn-light"
            onClick={loadAdminOverview}
            disabled={loadingOverview}
            style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
          >
            <RefreshCw size={14} />
            {loadingOverview ? "Actualizando..." : "Actualizar estado"}
          </button>
        </div>

        {errorMsg && (
          <div
            style={{
              padding: 10,
              borderRadius: 10,
              background: "#fff1f2",
              color: "#9f1239",
              fontSize: 13,
              fontWeight: 600,
            }}
          >
            {errorMsg}
          </div>
        )}

        {overview && (
          <>
            {/* Semáforo de variables de producción */}
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              <StatusPill
                ok={Boolean(env.jwtSecretConfigured)}
                labelOk="JWT Secret configurado"
                labelFail="Falta AUTH_JWT_SECRET"
              />
              <StatusPill
                ok={!env.legacyHeaderAuthEnabled}
                labelOk="Auth JWT estricto"
                labelFail="Auth heredado activo"
                warn
              />
              <StatusPill
                ok={env.paypalEnv === "live"}
                labelOk="PayPal LIVE"
                labelFail="PayPal SANDBOX"
                warn
              />
              <StatusPill
                ok={Boolean(env.paypalWebhookConfigured)}
                labelOk="Webhook PayPal verificado"
                labelFail="Sin PAYPAL_WEBHOOK_ID"
                warn
              />
              <StatusPill
                ok={Boolean(env.geminiConfigured)}
                labelOk="Gemini IA conectado"
                labelFail="Gemini en modo respaldo"
                warn
              />
              <StatusPill
                ok={Boolean(env.wasabiConfigured)}
                labelOk="Wasabi S3 conectado"
                labelFail="Wasabi pendiente"
                warn
              />
              <StatusPill
                ok={Boolean(env.emailProviderConfigured)}
                labelOk="Correo saliente activo"
                labelFail="Correo: asistencia Admin"
                warn
              />
            </div>

            {/* Tarjetas de métricas */}
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
                gap: 12,
              }}
            >
              <div
                style={{
                  padding: 12,
                  borderRadius: 12,
                  background: "#f8fafc",
                  border: "1px solid #e2e8f0",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 6,
                    fontWeight: 800,
                    fontSize: 13,
                    marginBottom: 6,
                  }}
                >
                  <Clock size={15} color="#1d4ed8" /> Worker de Subastas (60s)
                </div>
                <div style={{ fontSize: 12, color: "#334155", lineHeight: 1.6 }}>
                  <div>
                    Último barrido:{" "}
                    <strong>
                      {worker.lastRunAt
                        ? new Date(worker.lastRunAt).toLocaleTimeString()
                        : "Iniciando..."}
                    </strong>
                  </div>
                  <div>
                    Cerradas automáticamente: <strong>{worker.totalFinalized || 0}</strong> (
                    {worker.totalSold || 0} vendidas · {worker.totalNoBids || 0} sin pujas)
                  </div>
                  {worker.lastError && (
                    <div style={{ color: "#b91c1c" }}>Error: {worker.lastError}</div>
                  )}
                </div>
              </div>

              <div
                style={{
                  padding: 12,
                  borderRadius: 12,
                  background: "#f8fafc",
                  border: "1px solid #e2e8f0",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 6,
                    fontWeight: 800,
                    fontSize: 13,
                    marginBottom: 6,
                  }}
                >
                  <Activity size={15} color="#059669" /> Protección Rate-Limit
                </div>
                <div style={{ fontSize: 12, color: "#334155", lineHeight: 1.6 }}>
                  <div>
                    Solicitudes bloqueadas: <strong>{rl.totalBlocked || 0}</strong>
                  </div>
                  <div>
                    Auth: <strong>{rl.byBucket?.auth || 0}</strong> · IA:{" "}
                    <strong>{rl.byBucket?.ai || 0}</strong> · Pujas:{" "}
                    <strong>{rl.byBucket?.bidding || 0}</strong>
                  </div>
                </div>
              </div>
            </div>

            {/* Códigos temporales de soporte cuando no hay proveedor SMTP/Resend */}
            <div
              style={{
                padding: 12,
                borderRadius: 12,
                background: "#f8fafc",
                border: "1px solid #e2e8f0",
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 6,
                  fontWeight: 800,
                  fontSize: 13,
                  marginBottom: 6,
                }}
              >
                <KeyRound size={15} color="#d97706" /> Códigos temporales de recuperación / verificación ({assistCodes.length})
              </div>
              {assistCodes.length === 0 ? (
                <div style={{ fontSize: 12, color: "#64748b" }}>
                  No hay solicitudes pendientes de asistencia manual en este momento.
                </div>
              ) : (
                <div style={{ display: "grid", gap: 8 }}>
                  {assistCodes.map((item) => (
                    <div
                      key={`${item.purpose}-${item.email}`}
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        flexWrap: "wrap",
                        gap: 8,
                        padding: "8px 10px",
                        borderRadius: 10,
                        background: "#ffffff",
                        border: "1px solid #cbd5e1",
                        fontSize: 12,
                      }}
                    >
                      <div>
                        <strong>{item.email}</strong> ·{" "}
                        <span style={{ color: "#475569" }}>{item.purpose}</span>
                        <div style={{ fontSize: 11, color: "#64748b" }}>
                          Expira: {new Date(item.expiresAt).toLocaleTimeString()}
                        </div>
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <code
                          style={{
                            fontSize: 16,
                            fontWeight: 900,
                            letterSpacing: 3,
                            color: "#1d4ed8",
                            padding: "4px 10px",
                          }}
                        >
                          {item.code}
                        </code>
                        <button
                          type="button"
                          className="sl-btn sl-btn-light"
                          style={{ padding: "5px 10px", fontSize: 11 }}
                          onClick={() => handleCopy(item.code)}
                        >
                          {copiedCode === item.code ? (
                            <>
                              <Check size={12} /> Copiado
                            </>
                          ) : (
                            <>
                              <Copy size={12} /> Copiar
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </div>
    );
  }

  // =========================================================================
  // MODO 3: RECUPERACIÓN DE CONTRASEÑA ("¿Olvidaste tu contraseña?")
  // =========================================================================
  return (
    <div
      className="sl-panel sl-stack"
      style={{
        gap: 12,
        border: "1px solid #bfdbfe",
        background: "#ffffff",
        boxSizing: "border-box",
      }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 8,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <Lock size={18} color="#1d4ed8" />
          <h4 style={{ margin: 0, fontSize: 15, fontWeight: 900 }}>
            Recuperar contraseña
          </h4>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar recuperación"
            style={{
              border: "none",
              background: "transparent",
              cursor: "pointer",
              color: "#64748b",
              padding: 4,
            }}
          >
            <X size={16} />
          </button>
        )}
      </div>

      {noticeMsg && (
        <div
          style={{
            padding: 10,
            borderRadius: 10,
            background: "#ecfdf5",
            border: "1px solid #a7f3d0",
            color: "#065f46",
            fontSize: 13,
            fontWeight: 600,
          }}
        >
          {noticeMsg}
        </div>
      )}

      {errorMsg && (
        <div
          style={{
            padding: 10,
            borderRadius: 10,
            background: "#fff1f2",
            border: "1px solid #fecdd3",
            color: "#9f1239",
            fontSize: 13,
            fontWeight: 600,
          }}
        >
          {errorMsg}
        </div>
      )}

      {step === "request" && (
        <form onSubmit={handleRequestResetCode} className="sl-stack" style={{ gap: 10 }}>
          <p className="sl-card-desc" style={{ margin: 0, fontSize: 13 }}>
            Ingresa tu correo registrado para generar un código temporal de 6 dígitos (válido por 15 minutos).
          </p>
          <input
            type="email"
            required
            placeholder="tu-correo@ejemplo.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            style={{
              width: "100%",
              boxSizing: "border-box",
              padding: "10px 12px",
              borderRadius: 10,
              border: "1px solid #cbd5e1",
              fontSize: 14,
            }}
          />
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button
              type="submit"
              className="sl-btn sl-btn-primary"
              disabled={loading}
            >
              {loading ? "Solicitando..." : "Enviar código de recuperación"}
            </button>
            <button
              type="button"
              className="sl-btn sl-btn-light"
              onClick={() => {
                setErrorMsg("");
                setStep("confirm");
              }}
            >
              Ya tengo mi código
            </button>
          </div>
        </form>
      )}

      {step === "confirm" && (
        <form onSubmit={handleConfirmResetPassword} className="sl-stack" style={{ gap: 10 }}>
          <input
            type="email"
            required
            placeholder="Correo electrónico"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            style={{
              width: "100%",
              boxSizing: "border-box",
              padding: "10px 12px",
              borderRadius: 10,
              border: "1px solid #cbd5e1",
              fontSize: 14,
            }}
          />
          <input
            type="text"
            inputMode="numeric"
            maxLength={6}
            required
            placeholder="Código de 6 dígitos"
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
            style={{
              width: "100%",
              boxSizing: "border-box",
              padding: "10px 12px",
              borderRadius: 10,
              border: "1px solid #cbd5e1",
              fontSize: 16,
              fontWeight: 800,
              letterSpacing: 4,
            }}
          />
          <input
            type="password"
            required
            minLength={8}
            placeholder="Nueva contraseña (mínimo 8 caracteres)"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            style={{
              width: "100%",
              boxSizing: "border-box",
              padding: "10px 12px",
              borderRadius: 10,
              border: "1px solid #cbd5e1",
              fontSize: 14,
            }}
          />
          <input
            type="password"
            required
            minLength={8}
            placeholder="Confirmar nueva contraseña"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            style={{
              width: "100%",
              boxSizing: "border-box",
              padding: "10px 12px",
              borderRadius: 10,
              border: "1px solid #cbd5e1",
              fontSize: 14,
            }}
          />
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button
              type="submit"
              className="sl-btn sl-btn-primary"
              disabled={loading}
            >
              {loading ? "Actualizando..." : "Guardar nueva contraseña"}
            </button>
            <button
              type="button"
              className="sl-btn sl-btn-light"
              onClick={() => {
                setErrorMsg("");
                setStep("request");
              }}
            >
              Solicitar otro código
            </button>
          </div>
        </form>
      )}

      {step === "done" && (
        <div className="sl-stack" style={{ gap: 10 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, color: "#065f46", fontWeight: 700 }}>
            <CheckCircle2 size={18} /> ¡Listo! Ya puedes iniciar sesión con tu nueva contraseña.
          </div>
          {onClose && (
            <button type="button" className="sl-btn sl-btn-primary" onClick={onClose}>
              Volver a Iniciar sesión
            </button>
          )}
        </div>
      )}
    </div>
  );
}
