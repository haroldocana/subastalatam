import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  MessageSquare,
  Mail,
  ScrollText,
  Send,
  CheckCircle2,
  Filter,
  Sparkles,
  Download,
  Search,
  Copy,
  Check,
  FileJson,
  ExternalLink,
  AlertCircle,
  KeyRound,
  ShieldAlert,
  User,
  Store,
  Truck,
} from "lucide-react";
import { getAuthToken } from "../utils/authSession";

const API_URL = import.meta.env.VITE_API_URL || "";
const DEFAULT_ADMIN_EMAIL = "haroldocana@comptech.lat";
const SUPPORT_EMAIL = "soporte@subastalatam.com";

const QUICK_PROMPTS = [
  "¿Cómo funciona el cobro automático en SubastaLatam Live?",
  "Tengo un problema con mi pago PayPal",
  "Quiero consultar el estado de mi envío courier",
  "Mi cuenta sigue pendiente de validación antifraude",
];

const ROLE_QUEUES = [
  { id: "ALL", label: "Todas las colas", icon: Filter },
  { id: "BUYER", label: "Compradores", icon: User },
  { id: "SELLER", label: "Vendedores", icon: Store },
  { id: "LOGISTICS_PROVIDER", label: "Transportistas", icon: Truck },
];

function getEventBadgeStyle(type = "") {
  const t = String(type).toUpperCase();
  if (t.includes("CONSENTIMIENTO") || t.includes("LEGAL")) {
    return { background: "#ecfdf5", color: "#065f46", border: "1px solid #a7f3d0" };
  }
  if (t.includes("PAGO") || t.includes("COBRO") || t.includes("SUSCRIPCION")) {
    return { background: "#eff6ff", color: "#1d4ed8", border: "1px solid #bfdbfe" };
  }
  if (t.includes("FALLIDO") || t.includes("RECHAZ") || t.includes("FRAUDE")) {
    return { background: "#fff1f2", color: "#9f1239", border: "1px solid #fecdd3" };
  }
  if (t.includes("SOPORTE") || t.includes("ACCOUNT_RECOVERY")) {
    return { background: "#fffbeb", color: "#92400e", border: "1px solid #fcd34d" };
  }
  return { background: "#f1f5f9", color: "#334155", border: "1px solid #cbd5e1" };
}

function getPriorityStyle(priority = "") {
  const p = String(priority).toUpperCase();
  if (p === "ALTA") {
    return { background: "#fff1f2", color: "#9f1239", border: "1px solid #fecdd3" };
  }
  if (p === "MEDIA") {
    return { background: "#fffbeb", color: "#92400e", border: "1px solid #fcd34d" };
  }
  return { background: "#ecfdf5", color: "#065f46", border: "1px solid #a7f3d0" };
}

function buildAuthHeaders(currentUser) {
  const token =
    getAuthToken?.() ||
    localStorage.getItem("sl_token") ||
    localStorage.getItem("token") ||
    "";
  const headers = { "Content-Type": "application/json" };
  if (token) headers["Authorization"] = `Bearer ${token}`;
  if (currentUser?.id) headers["x-user-id"] = String(currentUser.id);
  if (currentUser?.email) headers["x-user-email"] = String(currentUser.email);
  return headers;
}

export default function SupportAndLogs({
  country = { code: "GT", name: "Guatemala", currency: "GTQ", flag: "🇬🇹" },
  logs = [],
  onLogEvent,
  tickets = [],
  onCreateTicket,
  currentUser = null,
}) {
  const userRole = String(
    currentUser?.role_type || currentUser?.role || "BUYER"
  ).toUpperCase();
  const isAdmin = userRole === "ADMIN" || Boolean(currentUser?.isAdmin);

  const [activeTab, setActiveTab] = useState("chat"); // "chat" | "email" | "logs"
  const [activeQueue, setActiveQueue] = useState(isAdmin ? "ALL" : userRole);
  const [chatText, setChatText] = useState("");
  const [chatMessages, setChatMessages] = useState([
    {
      id: "welcome",
      role: "support",
      sender: "Soporte SubastaLatam",
      text: "Hola, bienvenido al soporte de SubastaLatam. ¿En qué podemos ayudarte con tus pujas, pagos PayPal, alquileres, entregas o validación antifraude?",
      time: "Ahora",
    },
  ]);
  const [aiLoading, setAiLoading] = useState(false);
  const chatEndRef = useRef(null);

  const [emailFrom, setEmailFrom] = useState(currentUser?.email || "");
  const [subject, setSubject] = useState("");
  const [referenceCode, setReferenceCode] = useState("");
  const [messageBody, setMessageBody] = useState("");
  const [ticketCategory, setTicketCategory] = useState("GENERAL");
  const [ticketPriority, setTicketPriority] = useState("MEDIA");
  const [ticketAiNote, setTicketAiNote] = useState("");
  const [emailError, setEmailError] = useState("");
  const [emailSentNotice, setEmailSentNotice] = useState("");
  const [copiedTicketId, setCopiedTicketId] = useState("");

  const [logCountryFilter, setLogCountryFilter] = useState("ALL");
  const [logTypeFilter, setLogTypeFilter] = useState("ALL");
  const [logSearch, setLogSearch] = useState("");

  useEffect(() => {
    if (currentUser?.email && !emailFrom) {
      setEmailFrom(currentUser.email);
    }
  }, [currentUser?.email, emailFrom]);

  useEffect(() => {
    if (activeTab === "chat") {
      chatEndRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [chatMessages, activeTab]);

  const safeLogs = Array.isArray(logs) ? logs : [];
  const safeTickets = Array.isArray(tickets) ? tickets : [];

  const filteredTickets = useMemo(() => {
    return safeTickets.filter((t) => {
      if (isAdmin && activeQueue !== "ALL") {
        const r = String(t.role_type || t.role || "BUYER").toUpperCase();
        return r === activeQueue;
      }
      return true;
    });
  }, [safeTickets, activeQueue, isAdmin]);

  const logCountries = useMemo(() => {
    const set = new Set(safeLogs.map((l) => l.countryCode).filter(Boolean));
    if (country?.code) set.add(country.code);
    return ["ALL", ...Array.from(set).sort()];
  }, [safeLogs, country?.code]);

  const logTypes = useMemo(() => {
    const set = new Set(safeLogs.map((l) => l.type).filter(Boolean));
    return ["ALL", ...Array.from(set).sort()];
  }, [safeLogs]);

  const filteredLogs = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    return safeLogs.filter((entry) => {
      const matchCountry =
        logCountryFilter === "ALL" || entry.countryCode === logCountryFilter;
      const matchType = logTypeFilter === "ALL" || entry.type === logTypeFilter;
      const matchSearch =
        !q ||
        String(entry.actor || "").toLowerCase().includes(q) ||
        String(entry.detail || "").toLowerCase().includes(q) ||
        String(entry.type || "").toLowerCase().includes(q) ||
        String(entry.countryCode || "").toLowerCase().includes(q);
      return matchCountry && matchType && matchSearch;
    });
  }, [safeLogs, logCountryFilter, logTypeFilter, logSearch]);

  async function requestSupportAi({
    promptText,
    ticketSubject = "",
    refCode = "",
  }) {
    if (!API_URL) return null;
    setAiLoading(true);
    try {
      const res = await fetch(`${API_URL}/api/ai/assist`, {
        method: "POST",
        headers: buildAuthHeaders(currentUser),
        body: JSON.stringify({
          task: "SUPPORT_TRIAGE",
          payload: {
            countryCode: country.code,
            currencyCode: country.currency,
            roleType: userRole,
            subject: ticketSubject || subject || "Consulta de soporte",
            message: promptText,
            referenceCode: refCode || referenceCode,
          },
        }),
      });
      if (!res.ok) return null;
      const data = await res.json();
      return data.result || null;
    } catch {
      return null;
    } finally {
      setAiLoading(false);
    }
  }

  async function submitChatText(rawText) {
    const userMsg = String(rawText || "").trim();
    if (!userMsg || aiLoading) return;

    const nowLabel = new Date().toLocaleTimeString("es-419", {
      hour: "2-digit",
      minute: "2-digit",
    });
    const actorLabel =
      currentUser?.email || `usuario_${country.code.toLowerCase()}`;

    setChatMessages((prev) => [
      ...prev,
      {
        id: `u-${Date.now()}`,
        role: "user",
        sender: `Tú (${country.code})`,
        text: userMsg,
        time: nowLabel,
      },
    ]);
    setChatText("");

    const aiResult = await requestSupportAi({
      promptText: userMsg,
      ticketSubject: "Chat de soporte en línea",
    });

    const replyText =
      aiResult?.draftReply ||
      aiResult?.reply ||
      aiResult?.summary ||
      `Recibimos tu consulta en ${country.name} (${country.currency}). Si requieres seguimiento formal o adjuntar referencia, regístrala en "Soporte por Correo".`;

    setChatMessages((prev) => [
      ...prev,
      {
        id: `s-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        role: "support",
        sender: aiResult ? "Soporte IA SubastaLatam" : "Agente de Soporte",
        text: replyText,
        category: aiResult?.category || null,
        priority: aiResult?.priority || null,
        time: new Date().toLocaleTimeString("es-419", {
          hour: "2-digit",
          minute: "2-digit",
        }),
      },
    ]);

    onLogEvent?.({
      type: "SOPORTE_CHAT",
      countryCode: country.code,
      actor: actorLabel,
      detail: `Mensaje en chat de soporte [${userRole}]${
        aiResult?.category
          ? ` [${aiResult.category}/${aiResult.priority || "MEDIA"}]`
          : ""
      }: "${userMsg}"`,
    });
  }

  function handleSendChat(e) {
    e.preventDefault();
    submitChatText(chatText);
  }

  async function handleAiTriageTicket() {
    setTicketAiNote("");
    if (!subject.trim() && !messageBody.trim()) {
      setTicketAiNote(
        "Escribe el asunto o detalle del caso para clasificarlo con IA."
      );
      return;
    }
    const res = await requestSupportAi({
      promptText: messageBody.trim() || subject.trim(),
      ticketSubject: subject.trim() || "Ticket de soporte",
      refCode: referenceCode.trim(),
    });
    if (!res) {
      setTicketAiNote(
        "Clasificación IA no disponible ahora (verifica VITE_API_URL y sesión aprobada)."
      );
      return;
    }
    if (res.category) setTicketCategory(res.category);
    if (res.priority) setTicketPriority(res.priority);
    setTicketAiNote(
      `Clasificado como ${res.category || "GENERAL"} (prioridad ${
        res.priority || "MEDIA"
      }). ${res.draftReply || ""}`
    );
  }

  async function handleSendEmailTicket(e) {
    e.preventDefault();
    setEmailSentNotice("");
    setEmailError("");

    const cleanEmail = emailFrom.trim();
    if (!cleanEmail || !cleanEmail.includes("@")) {
      setEmailError("Ingresa un correo electrónico válido.");
      return;
    }
    if (!subject.trim() || !messageBody.trim()) {
      setEmailError("Completa el asunto y el detalle del caso.");
      return;
    }

    const isAccountRecovery = ticketCategory === "ACCOUNT_RECOVERY";
    const newTicket = {
      id: `TCK-${Math.floor(100000 + Math.random() * 900000)}`,
      email: cleanEmail,
      role_type: isAdmin ? "BUYER" : userRole,
      countryCode: country.code,
      countryName: country.name,
      subject: subject.trim(),
      referenceCode: referenceCode.trim() || "Sin referencia",
      category: ticketCategory,
      priority: isAccountRecovery ? "ALTA" : ticketPriority,
      message: messageBody.trim(),
      status: isAccountRecovery ? "ESCALATED_ADMIN" : "Abierto",
      createdAt: new Date().toLocaleString("es-419"),
    };

    onCreateTicket?.(newTicket);

    if (API_URL) {
      fetch(`${API_URL}/api/support/tickets`, {
        method: "POST",
        headers: buildAuthHeaders(currentUser),
        body: JSON.stringify(newTicket),
      }).catch(() => {});
    }

    onLogEvent?.({
      type: "SOPORTE_CORREO",
      countryCode: country.code,
      actor: cleanEmail,
      detail: `Ticket ${newTicket.id} [cola=${newTicket.role_type}/${ticketCategory}/${newTicket.priority}] enviado ("${newTicket.subject}") para ${country.name}.`,
    });

    setSubject("");
    setReferenceCode("");
    setMessageBody("");
    setTicketAiNote("");
    setEmailSentNotice(
      isAccountRecovery
        ? `Ticket ${newTicket.id} escalado a Admin (${DEFAULT_ADMIN_EMAIL}) para recuperación de cuenta/contraseña.`
        : `Ticket ${newTicket.id} registrado y enviado a ${SUPPORT_EMAIL}.`
    );
  }

  async function handleCopyTicketId(id) {
    try {
      await navigator.clipboard?.writeText(id);
      setCopiedTicketId(id);
      setTimeout(() => setCopiedTicketId(""), 1800);
    } catch {
      // Sin permiso de portapapeles
    }
  }

  function handleExportLogsCsv() {
    const escapeCsv = (val) => `"${String(val ?? "").replace(/"/g, '""')}"`;
    const header = ["timestamp", "countryCode", "type", "actor", "detail"]
      .map(escapeCsv)
      .join(",");
    const rows = filteredLogs.map((entry) =>
      [entry.timestamp, entry.countryCode, entry.type, entry.actor, entry.detail]
        .map(escapeCsv)
        .join(",")
    );
    const csv = "\uFEFF" + [header, ...rows].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `bitacora-subastalatam-${country.code.toLowerCase()}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function handleExportLogsJson() {
    const payload = {
      exportedAtUtc: new Date().toISOString(),
      countryCode: country.code,
      filters: {
        country: logCountryFilter,
        type: logTypeFilter,
        search: logSearch || null,
      },
      total: filteredLogs.length,
      logs: filteredLogs,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `bitacora-subastalatam-${country.code.toLowerCase()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  const mailtoHref = `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(
    subject
      ? `[SubastaLatam ${country.code}] ${subject}`
      : `[SubastaLatam ${country.code}] Soporte`
  )}&body=${encodeURIComponent(
    `${messageBody || ""}\n\nRol: ${userRole}\nReferencia: ${referenceCode || "N/D"}\nPaís: ${country.name} (${country.code})`
  )}`;

  return (
    <section className="sl-stack">
      <div
        className="sl-panel"
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 16,
        }}
      >
        <div>
          <p className="sl-card-cat">
            Centro de Ayuda y Auditoría · {country.flag} {country.name} ({country.currency}) · Cola: {userRole}
          </p>
          <h1 className="sl-section-title" style={{ fontSize: 20 }}>
            Soporte (Chat y Correo Electrónico) y Revisión de Bitácoras
          </h1>
          <p className="sl-section-sub">
            Chatea con soporte asistido por IA, registra tickets por rol o
            contraseñas y audita el historial completo de SubastaLatam.
          </p>
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          <button
            type="button"
            onClick={() => setActiveTab("chat")}
            className={`sl-btn ${activeTab === "chat" ? "sl-btn-primary" : "sl-btn-light"}`}
          >
            <MessageSquare size={15} />
            Chat de Apoyo
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("email")}
            className={`sl-btn ${activeTab === "email" ? "sl-btn-primary" : "sl-btn-light"}`}
          >
            <Mail size={15} />
            Soporte por Correo ({safeTickets.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("logs")}
            className={`sl-btn ${activeTab === "logs" ? "sl-btn-dark" : "sl-btn-light"}`}
          >
            <ScrollText size={15} />
            Bitácoras ({safeLogs.length})
          </button>
        </div>
      </div>

      {/* PESTAÑA 1: CHAT DE APOYO */}
      {activeTab === "chat" && (
        <div className="sl-panel sl-stack" style={{ gap: 14 }}>
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
              borderBottom: "1px solid var(--line)",
              paddingBottom: 12,
            }}
          >
            <h2 style={{ margin: 0, fontSize: 15, fontWeight: 800 }}>
              Chat en línea con Soporte · {country.flag} {country.name}
            </h2>
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                fontSize: 12,
                fontWeight: 700,
                color: "var(--accent)",
              }}
            >
              <Sparkles size={14} />
              {aiLoading ? "Analizando consulta con IA..." : "Atención disponible"}
            </span>
          </div>

          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {QUICK_PROMPTS.map((prompt) => (
              <button
                key={prompt}
                type="button"
                disabled={aiLoading}
                onClick={() => submitChatText(prompt)}
                className="sl-cat-btn"
              >
                {prompt}
              </button>
            ))}
          </div>

          <div
            className="sl-stack"
            style={{
              gap: 10,
              maxHeight: 380,
              overflowY: "auto",
              paddingRight: 4,
            }}
          >
            {chatMessages.map((msg) => {
              const isUser = msg.role === "user";
              return (
                <div
                  key={msg.id}
                  style={{
                    alignSelf: isUser ? "flex-end" : "flex-start",
                    maxWidth: "86%",
                    padding: "11px 14px",
                    borderRadius: 14,
                    background: isUser ? "#eff6ff" : "var(--surface-soft)",
                    border: isUser ? "1px solid #bfdbfe" : "1px solid var(--line)",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 12,
                      fontSize: 11,
                      marginBottom: 4,
                    }}
                  >
                    <strong style={{ color: isUser ? "var(--brand)" : "var(--ink)" }}>
                      {msg.sender}
                    </strong>
                    <span style={{ color: "var(--muted)" }}>{msg.time}</span>
                  </div>

                  {(msg.category || msg.priority) && (
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 6 }}>
                      {msg.category && (
                        <span
                          style={{
                            ...getEventBadgeStyle(msg.category),
                            fontSize: 10.5,
                            fontWeight: 700,
                            padding: "2px 7px",
                            borderRadius: 999,
                          }}
                        >
                          {msg.category}
                        </span>
                      )}
                      {msg.priority && (
                        <span
                          style={{
                            ...getPriorityStyle(msg.priority),
                            fontSize: 10.5,
                            fontWeight: 700,
                            padding: "2px 7px",
                            borderRadius: 999,
                          }}
                        >
                          Prioridad {msg.priority}
                        </span>
                      )}
                    </div>
                  )}

                  <p style={{ margin: 0, fontSize: 12.5, color: "#334155", lineHeight: 1.5 }}>
                    {msg.text}
                  </p>
                </div>
              );
            })}
            <div ref={chatEndRef} />
          </div>

          <form
            onSubmit={handleSendChat}
            style={{ display: "flex", gap: 8, paddingTop: 4 }}
          >
            <input
              type="text"
              value={chatText}
              onChange={(e) => setChatText(e.target.value)}
              placeholder="Escribe tu consulta al chat de soporte..."
              className="sl-input"
              style={{ flex: 1 }}
            />
            <button type="submit" disabled={aiLoading} className="sl-btn sl-btn-primary">
              <Send size={14} />
              {aiLoading ? "Enviando..." : "Enviar"}
            </button>
          </form>
        </div>
      )}

      {/* PESTAÑA 2: SOPORTE POR CORREO ELECTRÓNICO */}
      {activeTab === "email" && (
        <div className="sl-grid-2" style={{ gap: 20 }}>
          <form onSubmit={handleSendEmailTicket} className="sl-panel sl-stack" style={{ gap: 12 }}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "flex-start",
                gap: 8,
                flexWrap: "wrap",
              }}
            >
              <div>
                <h2 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>
                  Enviar solicitud de soporte por correo
                </h2>
                <p className="sl-card-desc" style={{ margin: "4px 0 0" }}>
                  Canal: <strong>{SUPPORT_EMAIL}</strong> · Escalamiento:{" "}
                  <strong>{DEFAULT_ADMIN_EMAIL}</strong>
                </p>
              </div>
              <button
                type="button"
                disabled={aiLoading}
                onClick={handleAiTriageTicket}
                className="sl-btn sl-btn-light"
              >
                <Sparkles size={13} />
                {aiLoading ? "Clasificando..." : "Clasificar con IA"}
              </button>
            </div>

            <div className="sl-alert sl-alert-info" style={{ fontSize: 12 }}>
              <KeyRound size={15} />
              <span>
                <strong>Contraseña o bloqueo de cuenta:</strong> elige{" "}
                <strong>Contraseña / Acceso / Cuenta</strong> para escalar el
                ticket directamente a Administración.
              </span>
            </div>

            {emailSentNotice && (
              <div className="sl-alert sl-alert-ok">
                <CheckCircle2 size={16} />
                <span>{emailSentNotice}</span>
              </div>
            )}

            {emailError && (
              <div className="sl-alert sl-alert-danger">
                <AlertCircle size={16} />
                <span>{emailError}</span>
              </div>
            )}

            {ticketAiNote && (
              <div className="sl-alert sl-alert-info">
                <Sparkles size={15} />
                <span>{ticketAiNote}</span>
              </div>
            )}

            <div>
              <label className="sl-card-meta" style={{ fontWeight: 700, marginBottom: 5 }}>
                Tu correo electrónico *
              </label>
              <input
                type="email"
                required
                value={emailFrom}
                onChange={(e) => setEmailFrom(e.target.value)}
                placeholder="usuario@empresa.com"
                className="sl-input"
              />
            </div>

            <div className="sl-grid-2" style={{ gap: 10 }}>
              <div>
                <label className="sl-card-meta" style={{ fontWeight: 700, marginBottom: 5 }}>
                  Asunto *
                </label>
                <input
                  type="text"
                  required
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="Ej. Pago PayPal o envío de lote"
                  className="sl-input"
                />
              </div>

              <div>
                <label className="sl-card-meta" style={{ fontWeight: 700, marginBottom: 5 }}>
                  Código de lote / orden / captura
                </label>
                <input
                  type="text"
                  value={referenceCode}
                  onChange={(e) => setReferenceCode(e.target.value)}
                  placeholder="Ej. pub-1 o LIVE-..."
                  className="sl-input"
                />
              </div>
            </div>

            <div className="sl-grid-2" style={{ gap: 10 }}>
              <div>
                <label className="sl-card-meta" style={{ fontWeight: 700, marginBottom: 5 }}>
                  Categoría
                </label>
                <select
                  value={ticketCategory}
                  onChange={(e) => setTicketCategory(e.target.value)}
                  className="sl-select"
                >
                  <option value="GENERAL">General</option>
                  <option value="ACCOUNT_RECOVERY">Contraseña / Acceso / Cuenta</option>
                  <option value="PAGOS_PAYPAL">Pagos PayPal / Cobros</option>
                  <option value="LOGISTICA_DESPACHO">Logística / Courier</option>
                  <option value="VALIDACION_ACCESO">Validación antifraude / Cuenta</option>
                  <option value="DISPUTA_LIVE">Disputa / Prueba SHA-256</option>
                </select>
              </div>

              <div>
                <label className="sl-card-meta" style={{ fontWeight: 700, marginBottom: 5 }}>
                  Prioridad
                </label>
                <select
                  value={ticketPriority}
                  onChange={(e) => setTicketPriority(e.target.value)}
                  className="sl-select"
                >
                  <option value="BAJA">Baja</option>
                  <option value="MEDIA">Media</option>
                  <option value="ALTA">Alta</option>
                </select>
              </div>
            </div>

            <div>
              <label className="sl-card-meta" style={{ fontWeight: 700, marginBottom: 5 }}>
                Detalle del caso *
              </label>
              <textarea
                rows={4}
                required
                value={messageBody}
                onChange={(e) => setMessageBody(e.target.value)}
                placeholder="Describe lo sucedido con detalle (lote, monto, guía o captura)..."
                className="sl-textarea"
              />
            </div>

            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button type="submit" className="sl-btn sl-btn-primary" style={{ flex: 1 }}>
                <Mail size={14} />
                Registrar y enviar ticket
              </button>
              <a
                href={mailtoHref}
                className="sl-btn sl-btn-light"
                style={{ textDecoration: "none" }}
              >
                <ExternalLink size={14} />
                Abrir app de correo
              </a>
            </div>
          </form>

          <div className="sl-panel sl-stack" style={{ gap: 12, height: "fit-content" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
              <h2 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>
                Tickets registrados ({filteredTickets.length})
              </h2>
              {isAdmin && (
                <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                  {ROLE_QUEUES.map((q) => {
                    const Icon = q.icon;
                    return (
                      <button
                        key={q.id}
                        type="button"
                        onClick={() => setActiveQueue(q.id)}
                        className={`sl-btn ${activeQueue === q.id ? "sl-btn-primary" : "sl-btn-light"}`}
                        style={{ minHeight: 28, padding: "3px 8px", fontSize: 11 }}
                      >
                        <Icon size={12} /> {q.label}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {filteredTickets.length === 0 ? (
              <p className="sl-card-desc" style={{ textAlign: "center", padding: "20px 0" }}>
                No hay tickets de correo registrados en esta cola.
              </p>
            ) : (
              <div className="sl-stack" style={{ gap: 10 }}>
                {filteredTickets.map((t) => (
                  <div
                    key={t.id}
                    style={{
                      padding: 13,
                      borderRadius: 12,
                      background: "var(--surface-soft)",
                      border: "1px solid var(--line)",
                      fontSize: 12,
                      display: "flex",
                      flexDirection: "column",
                      gap: 5,
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: 8,
                        flexWrap: "wrap",
                      }}
                    >
                      <strong style={{ color: "var(--ink)" }}>
                        {t.id} · {t.subject}
                      </strong>
                      <div style={{ display: "inline-flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                        {t.role_type && (
                          <span className="sl-badge">{t.role_type}</span>
                        )}
                        {t.status === "ESCALATED_ADMIN" && (
                          <span
                            style={{
                              background: "#fef2f2",
                              color: "#b91c1c",
                              padding: "2px 8px",
                              borderRadius: 999,
                              fontSize: 10.5,
                              fontWeight: 700,
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 4,
                            }}
                          >
                            <ShieldAlert size={11} /> Escalado a Admin
                          </span>
                        )}
                        {t.priority && (
                          <span
                            style={{
                              ...getPriorityStyle(t.priority),
                              padding: "2px 8px",
                              borderRadius: 999,
                              fontSize: 10.5,
                              fontWeight: 700,
                            }}
                          >
                            {t.priority}
                          </span>
                        )}
                        <span
                          style={{
                            padding: "2px 8px",
                            borderRadius: 999,
                            background: "#fef3c7",
                            color: "#92400e",
                            fontSize: 10.5,
                            fontWeight: 800,
                          }}
                        >
                          {t.status}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleCopyTicketId(t.id)}
                          className="sl-btn sl-btn-light"
                          style={{ minHeight: 24, padding: "2px 7px", fontSize: 11 }}
                        >
                          {copiedTicketId === t.id ? (
                            <Check size={11} />
                          ) : (
                            <Copy size={11} />
                          )}
                          {copiedTicketId === t.id ? "Copiado" : "ID"}
                        </button>
                      </div>
                    </div>

                    <div style={{ color: "var(--muted)" }}>
                      De: <strong>{t.email}</strong> · {t.countryName} ({t.countryCode}) ·
                      Ref: <code>{t.referenceCode}</code>
                    </div>
                    <p style={{ margin: "2px 0 0", color: "#334155", lineHeight: 1.45 }}>
                      {t.message}
                    </p>
                    <span style={{ fontSize: 11, color: "#94a3b8" }}>{t.createdAt}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* PESTAÑA 3: REVISIÓN DE BITÁCORAS */}
      {activeTab === "logs" && (
        <div className="sl-panel sl-stack" style={{ gap: 14 }}>
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 12,
              borderBottom: "1px solid var(--line)",
              paddingBottom: 12,
            }}
          >
            <div>
              <h2
                style={{
                  margin: 0,
                  fontSize: 15,
                  fontWeight: 800,
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                }}
              >
                <Filter size={15} color="var(--muted)" />
                Bitácora de auditoría del sistema
              </h2>
              <p className="sl-card-meta" style={{ marginTop: 3 }}>
                Mostrando <strong>{filteredLogs.length}</strong> de{" "}
                <strong>{safeLogs.length}</strong> evento(s)
              </p>
            </div>

            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              <button
                type="button"
                onClick={handleExportLogsCsv}
                disabled={filteredLogs.length === 0}
                className="sl-btn sl-btn-light"
              >
                <Download size={14} />
                Exportar CSV
              </button>
              <button
                type="button"
                onClick={handleExportLogsJson}
                disabled={filteredLogs.length === 0}
                className="sl-btn sl-btn-light"
              >
                <FileJson size={14} />
                Exportar JSON
              </button>
            </div>
          </div>

          <div className="sl-grid-3" style={{ gap: 10 }}>
            <div className="sl-search-wrap">
              <Search size={15} className="sl-search-icon" />
              <input
                type="text"
                value={logSearch}
                onChange={(e) => setLogSearch(e.target.value)}
                placeholder="Buscar por actor, detalle, hash o lote..."
                className="sl-input"
                style={{ paddingLeft: 36 }}
              />
            </div>

            <select
              value={logCountryFilter}
              onChange={(e) => setLogCountryFilter(e.target.value)}
              aria-label="Filtrar bitácora por país"
              className="sl-select"
            >
              {logCountries.map((code) => (
                <option key={code} value={code}>
                  {code === "ALL" ? "Todos los países" : code}
                </option>
              ))}
            </select>

            <select
              value={logTypeFilter}
              onChange={(e) => setLogTypeFilter(e.target.value)}
              aria-label="Filtrar bitácora por tipo"
              className="sl-select"
            >
              {logTypes.map((type) => (
                <option key={type} value={type}>
                  {type === "ALL" ? "Todos los eventos" : type}
                </option>
              ))}
            </select>
          </div>

          {filteredLogs.length === 0 ? (
            <p className="sl-card-desc" style={{ textAlign: "center", padding: "20px 0" }}>
              No hay eventos en la bitácora que coincidan con el filtro.
            </p>
          ) : (
            <div className="sl-stack" style={{ gap: 8 }}>
              {filteredLogs.map((entry, idx) => (
                <div
                  key={entry.id || `log-${idx}`}
                  style={{
                    padding: "10px 12px",
                    borderRadius: 10,
                    background: "var(--surface-soft)",
                    border: "1px solid var(--line)",
                    fontSize: 12,
                    display: "flex",
                    flexDirection: "column",
                    gap: 4,
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                    <span
                      style={{
                        ...getEventBadgeStyle(entry.type),
                        padding: "2px 8px",
                        borderRadius: 999,
                        fontSize: 10.5,
                        fontWeight: 800,
                      }}
                    >
                      {entry.type || "EVENTO"}
                    </span>
                    <span style={{ color: "var(--muted)", fontSize: 11 }}>
                      {entry.countryCode || country?.code} · {entry.timestamp || ""}
                    </span>
                  </div>
                  <div style={{ color: "#334155" }}>{entry.detail}</div>
                  {entry.actor && (
                    <div style={{ color: "var(--muted)", fontSize: 11 }}>
                      Actor: <strong>{entry.actor}</strong>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
