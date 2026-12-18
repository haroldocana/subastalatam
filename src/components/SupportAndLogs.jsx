import React, { useEffect, useMemo, useState } from "react";
import {
  MessageSquare,
  Mail,
  ScrollText,
  Send,
  CheckCircle2,
  Filter,
  Sparkles,
  Download,
} from "lucide-react";

const API_URL = import.meta.env.VITE_API_URL || "";
const DEFAULT_ADMIN_EMAIL = "haroldocana@comptech.lat";

export default function SupportAndLogs({
  country,
  logs = [],
  onLogEvent,
  tickets = [],
  onCreateTicket,
  currentUser = null,
}) {
  const [activeTab, setActiveTab] = useState("chat"); // "chat" | "email" | "logs"
  const [chatText, setChatText] = useState("");
  const [chatMessages, setChatMessages] = useState([
    {
      sender: "Soporte SubastaLatam",
      text: "Hola, bienvenido al soporte de SubastaLatam. ¿En qué podemos ayudarte con tus pujas, pagos PayPal, alquileres o envíos?",
      time: "Ahora",
    },
  ]);
  const [aiLoading, setAiLoading] = useState(false);

  const [emailFrom, setEmailFrom] = useState(currentUser?.email || "");
  const [subject, setSubject] = useState("");
  const [referenceCode, setReferenceCode] = useState("");
  const [messageBody, setMessageBody] = useState("");
  const [emailSentNotice, setEmailSentNotice] = useState("");

  const [logCountryFilter, setLogCountryFilter] = useState("ALL");
  const [logTypeFilter, setLogTypeFilter] = useState("ALL");

  useEffect(() => {
    if (currentUser?.email && !emailFrom) {
      setEmailFrom(currentUser.email);
    }
  }, [currentUser?.email, emailFrom]);

  const safeLogs = Array.isArray(logs) ? logs : [];
  const safeTickets = Array.isArray(tickets) ? tickets : [];

  const filteredLogs = useMemo(() => {
    return safeLogs.filter((entry) => {
      const matchCountry =
        logCountryFilter === "ALL" || entry.countryCode === logCountryFilter;
      const matchType = logTypeFilter === "ALL" || entry.type === logTypeFilter;
      return matchCountry && matchType;
    });
  }, [safeLogs, logCountryFilter, logTypeFilter]);

  const logTypes = useMemo(() => {
    const set = new Set(safeLogs.map((l) => l.type).filter(Boolean));
    return ["ALL", ...Array.from(set)];
  }, [safeLogs]);

  async function requestSupportAi(promptText) {
    if (!API_URL) return null;
    setAiLoading(true);
    try {
      const headers = { "Content-Type": "application/json" };
      if (currentUser?.id) headers["x-user-id"] = String(currentUser.id);
      if (currentUser?.email) headers["x-user-email"] = currentUser.email;

      const res = await fetch(`${API_URL}/api/ai/assist`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          task: "SUPPORT_TRIAGE",
          payload: {
            countryCode: country.code,
            currencyCode: country.currency,
            subject: subject || "Consulta de soporte",
            message: promptText,
            referenceCode,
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

  async function handleSendChat(e) {
    e.preventDefault();
    if (!chatText.trim()) return;
    const userMsg = chatText.trim();
    const actorLabel = currentUser?.email || `usuario_${country.code.toLowerCase()}`;

    setChatMessages((prev) => [
      ...prev,
      { sender: `Tú (${country.code})`, text: userMsg, time: "Justo ahora" },
    ]);
    setChatText("");

    const aiResult = await requestSupportAi(userMsg);
    const replyText =
      aiResult?.reply ||
      aiResult?.summary ||
      `Recibimos tu consulta en ${country.name} (${country.currency}). Si requieres seguimiento formal, también puedes enviarla por correo en la pestaña "Soporte por Correo".`;

    setChatMessages((prev) => [
      ...prev,
      {
        sender: aiResult ? "Soporte IA SubastaLatam" : "Agente de Soporte",
        text: replyText,
        time: "Justo ahora",
      },
    ]);

    if (onLogEvent) {
      onLogEvent({
        type: "SOPORTE_CHAT",
        countryCode: country.code,
        actor: actorLabel,
        detail: `Mensaje en chat de soporte: "${userMsg}"`,
      });
    }
  }

  function handleSendEmailTicket(e) {
    e.preventDefault();
    setEmailSentNotice("");
    if (!emailFrom.trim() || !subject.trim() || !messageBody.trim()) return;

    const newTicket = {
      id: `TCK-${Math.floor(100000 + Math.random() * 900000)}`,
      email: emailFrom.trim(),
      countryCode: country.code,
      countryName: country.name,
      subject: subject.trim(),
      referenceCode: referenceCode.trim() || "Sin referencia",
      message: messageBody.trim(),
      status: "Abierto",
      createdAt: new Date().toLocaleString("es-419"),
    };

    onCreateTicket?.(newTicket);

    if (onLogEvent) {
      onLogEvent({
        type: "SOPORTE_CORREO",
        countryCode: country.code,
        actor: emailFrom.trim(),
        detail: `Ticket ${newTicket.id} enviado por correo ("${newTicket.subject}") para ${country.name}.`,
      });
    }

    setSubject("");
    setReferenceCode("");
    setMessageBody("");
    setEmailSentNotice(
      `Ticket ${newTicket.id} registrado y enviado a soporte por correo electrónico.`
    );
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
    const csv = [header, ...rows].join("\n");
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

  return (
    <section className="space-y-6">
      <div className="bg-white rounded-2xl border border-slate-200 p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-wide text-blue-600">
            Centro de Ayuda y Auditoría · {country.flag} {country.name}
          </p>
          <h2 className="text-xl font-extrabold text-slate-900">
            Soporte (Chat y Correo Electrónico) y Revisión de Bitácoras
          </h2>
          <p className="text-xs text-slate-600">
            Chatea con soporte, envía solicitudes por correo o audita el historial de eventos de SubastaLatam.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setActiveTab("chat")}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition ${
              activeTab === "chat"
                ? "bg-blue-600 text-white"
                : "bg-slate-100 text-slate-700 hover:bg-slate-200"
            }`}
          >
            <MessageSquare className="w-4 h-4" />
            Chat de Apoyo
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("email")}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition ${
              activeTab === "email"
                ? "bg-blue-600 text-white"
                : "bg-slate-100 text-slate-700 hover:bg-slate-200"
            }`}
          >
            <Mail className="w-4 h-4" />
            Soporte por Correo ({safeTickets.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("logs")}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition ${
              activeTab === "logs"
                ? "bg-slate-900 text-white"
                : "bg-slate-100 text-slate-700 hover:bg-slate-200"
            }`}
          >
            <ScrollText className="w-4 h-4" />
            Bitácoras ({safeLogs.length})
          </button>
        </div>
      </div>

      {/* PESTAÑA 1: CHAT DE APOYO */}
      {activeTab === "chat" && (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h3 className="font-bold text-sm text-slate-900">
              Chat en línea con Soporte · {country.name}
            </h3>
            <span className="text-xs text-emerald-700 font-semibold inline-flex items-center gap-1">
              <Sparkles className="w-3.5 h-3.5" />
              {aiLoading ? "Analizando con IA..." : "Atención disponible"}
            </span>
          </div>

          <div className="space-y-3 max-h-96 overflow-y-auto pr-1">
            {chatMessages.map((msg, i) => (
              <div
                key={i}
                className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 space-y-1"
              >
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-bold text-slate-900">{msg.sender}</span>
                  <span className="text-slate-400">{msg.time}</span>
                </div>
                <p className="text-xs text-slate-700">{msg.text}</p>
              </div>
            ))}
          </div>

          <form onSubmit={handleSendChat} className="flex gap-2 pt-2">
            <input
              type="text"
              value={chatText}
              onChange={(e) => setChatText(e.target.value)}
              placeholder="Escribe tu consulta al chat de soporte..."
              className="flex-1 px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <button
              type="submit"
              disabled={aiLoading}
              className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-1.5"
            >
              <Send className="w-3.5 h-3.5" />
              {aiLoading ? "Enviando..." : "Enviar"}
            </button>
          </form>
        </div>
      )}

      {/* PESTAÑA 2: SOPORTE POR CORREO ELECTRÓNICO */}
      {activeTab === "email" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleSendEmailTicket}
            className="lg:col-span-6 bg-white rounded-2xl border border-slate-200 p-6 space-y-4"
          >
            <h3 className="font-bold text-base text-slate-900">
              Enviar solicitud de soporte por correo electrónico
            </h3>
            <p className="text-xs text-slate-500">
              Canal de atención:{" "}
              <strong className="text-slate-800">soporte@subastalatam.com</strong> ·
              Escalamiento admin:{" "}
              <strong className="text-slate-800">{DEFAULT_ADMIN_EMAIL}</strong>
            </p>

            {emailSentNotice && (
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-medium flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{emailSentNotice}</span>
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Tu correo electrónico *
              </label>
              <input
                type="email"
                required
                value={emailFrom}
                onChange={(e) => setEmailFrom(e.target.value)}
                placeholder="usuario@empresa.com"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Asunto *
                </label>
                <input
                  type="text"
                  required
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="Ej. Pago PayPal o envío de lote"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Código de lote / orden / reserva
                </label>
                <input
                  type="text"
                  value={referenceCode}
                  onChange={(e) => setReferenceCode(e.target.value)}
                  placeholder="Ej. pub-1 o TCK-1029"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Detalle del caso *
              </label>
              <textarea
                rows={4}
                required
                value={messageBody}
                onChange={(e) => setMessageBody(e.target.value)}
                placeholder="Describe lo sucedido con detalle..."
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
              />
            </div>

            <button
              type="submit"
              className="w-full py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs"
            >
              Registrar y enviar ticket por correo
            </button>
          </form>

          <div className="lg:col-span-6 bg-white rounded-2xl border border-slate-200 p-6 space-y-3 h-fit">
            <h3 className="font-bold text-base text-slate-900">
              Tickets registrados ({safeTickets.length})
            </h3>
            {safeTickets.length === 0 ? (
              <p className="text-xs text-slate-500 py-6 text-center">
                No hay tickets de correo registrados todavía.
              </p>
            ) : (
              <div className="space-y-3">
                {safeTickets.map((t) => (
                  <div
                    key={t.id}
                    className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1 text-xs"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-900">
                        {t.id} · {t.subject}
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-bold text-[11px]">
                        {t.status}
                      </span>
                    </div>
                    <p className="text-slate-600">
                      De: {t.email} · {t.countryName} ({t.countryCode}) · Ref:{" "}
                      {t.referenceCode}
                    </p>
                    <p className="text-slate-700 pt-1">{t.message}</p>
                    <p className="text-[11px] text-slate-400">{t.createdAt}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* PESTAÑA 3: REVISIÓN DE BITÁCORAS */}
      {activeTab === "logs" && (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div className="flex items-center gap-2">
              <Filter className="w-4 h-4 text-slate-500" />
              <h3 className="font-bold text-sm text-slate-900">
                Bitácora de auditoría del sistema
              </h3>
            </div>

            <div className="flex flex-wrap gap-2">
              <select
                value={logCountryFilter}
                onChange={(e) => setLogCountryFilter(e.target.value)}
                className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs bg-white"
              >
                <option value="ALL">Todos los países</option>
                {country?.code && (
                  <option value={country.code}>
                    Solo {country.name} ({country.code})
                  </option>
                )}
              </select>

              <select
                value={logTypeFilter}
                onChange={(e) => setLogTypeFilter(e.target.value)}
                className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs bg-white"
              >
                {logTypes.map((tp) => (
                  <option key={tp} value={tp}>
                    {tp === "ALL" ? "Todos los eventos" : tp}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={handleExportLogsCsv}
                disabled={filteredLogs.length === 0}
                className="px-3 py-1.5 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 disabled:opacity-50 text-xs font-bold text-slate-800 inline-flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                Exportar CSV
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2.5 pr-4">Fecha / Hora</th>
                  <th className="py-2.5 pr-4">País</th>
                  <th className="py-2.5 pr-4">Evento</th>
                  <th className="py-2.5 pr-4">Actor</th>
                  <th className="py-2.5">Detalle</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredLogs.map((entry) => (
                  <tr key={entry.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 pr-4 whitespace-nowrap text-slate-500">
                      {entry.timestamp}
                    </td>
                    <td className="py-2.5 pr-4 font-bold text-slate-800">
                      {entry.countryCode}
                    </td>
                    <td className="py-2.5 pr-4">
                      <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-800 font-bold text-[11px]">
                        {entry.type}
                      </span>
                    </td>
                    <td className="py-2.5 pr-4 font-medium text-slate-700">
                      {entry.actor}
                    </td>
                    <td className="py-2.5 text-slate-600">{entry.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
