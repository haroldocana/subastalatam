import React, { useMemo, useState } from "react";
import {
  Share2,
  Copy,
  Check,
  Users,
  Upload,
  MessageCircle,
  ExternalLink,
  Smartphone,
  Sparkles,
} from "lucide-react";

function buildTrackedUrl(baseUrl, { referralCode = "", utmSource = "", utmCampaign = "live_invite" }) {
  try {
    const cleanBase =
      String(baseUrl || "").trim() ||
      (typeof window !== "undefined" ? window.location.origin : "https://subastalatam.onrender.com");
    const u = new URL(cleanBase);
    if (referralCode) u.searchParams.set("ref", String(referralCode).trim().toUpperCase());
    if (utmSource) u.searchParams.set("utm_source", utmSource);
    u.searchParams.set("utm_medium", "social_invite");
    if (utmCampaign) u.searchParams.set("utm_campaign", utmCampaign);
    return u.toString();
  } catch {
    return baseUrl || "https://subastalatam.onrender.com";
  }
}

function cleanPhoneForWhatsApp(raw) {
  return String(raw || "").replace(/[^0-9]/g, "");
}

export default function SocialInviteHub({
  shareUrl = "",
  referralCode = "",
  title = "Subasta En Vivo en SubastaLatam",
  countryName = "Guatemala",
  campaign = "subastalatam_live",
  dark = false,
  onNotify,
}) {
  const [copiedKey, setCopiedKey] = useState("");
  const [importedContacts, setImportedContacts] = useState([]);
  const [manualName, setManualName] = useState("");
  const [manualPhone, setManualPhone] = useState("");
  const [hasConsent, setHasConsent] = useState(true);
  const [pickerNotice, setPickerNotice] = useState("");

  const baseOrigin = useMemo(() => {
    if (shareUrl) {
      try {
        const u = new URL(shareUrl);
        return `${u.origin}${u.pathname}`;
      } catch {
        return shareUrl;
      }
    }
    return typeof window !== "undefined"
      ? `${window.location.origin}${window.location.pathname}`
      : "https://subastalatam.onrender.com/";
  }, [shareUrl]);

  const urls = useMemo(
    () => ({
      whatsapp: buildTrackedUrl(baseOrigin, {
        referralCode,
        utmSource: "whatsapp",
        utmCampaign: campaign,
      }),
      facebook: buildTrackedUrl(baseOrigin, {
        referralCode,
        utmSource: "facebook",
        utmCampaign: campaign,
      }),
      instagram: buildTrackedUrl(baseOrigin, {
        referralCode,
        utmSource: "instagram",
        utmCampaign: campaign,
      }),
      tiktok: buildTrackedUrl(baseOrigin, {
        referralCode,
        utmSource: "tiktok",
        utmCampaign: campaign,
      }),
    }),
    [baseOrigin, referralCode, campaign]
  );

  const inviteMessages = useMemo(
    () => ({
      whatsapp: `🔥 ¡Estamos EN VIVO en SubastaLatam (${countryName})! "${title}" — entra, puja o agenda cita con pago protegido Escrow 👇 ${urls.whatsapp} #AliadoSubastaLatam`,
      facebook: `🔥 "${title}" en SubastaLatam (${countryName}). Participa en vivo con garantía Escrow y verificación SHA-256 👇 ${urls.facebook}`,
      instagram: `✨ EN VIVO ahora: ${title} (${countryName}) 👇 Link: ${urls.instagram} #SubastaLatam #AliadoSubastaLatam`,
      tiktok: `🔥 Subasta / Open House EN VIVO (${countryName}): ${title} 👇 Entra aquí: ${urls.tiktok} #AliadoSubastaLatam`,
    }),
    [title, countryName, urls]
  );

  async function copyText(key, text, label) {
    try {
      await navigator.clipboard?.writeText(text);
      setCopiedKey(key);
      onNotify?.(`${label} copiado al portapapeles.`);
      setTimeout(() => setCopiedKey(""), 1800);
    } catch {
      setPickerNotice("No se pudo copiar automáticamente; selecciona el texto manualmente.");
    }
  }

  async function handleNativeShare(networkKey) {
    const text = inviteMessages[networkKey];
    const url = urls[networkKey];
    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        await navigator.share({ title, text, url });
        onNotify?.(`Invitación compartida vía ${networkKey.toUpperCase()}.`);
        return;
      } catch {
        // Usuario canceló o navegador no soportó
      }
    }
    copyText(networkKey, text, `Kit ${networkKey.toUpperCase()}`);
  }

  async function handlePickMobileContacts() {
    setPickerNotice("");
    if (
      typeof navigator === "undefined" ||
      !navigator.contacts ||
      typeof navigator.contacts.select !== "function"
    ) {
      setPickerNotice(
        "El selector directo de agenda funciona en Chrome/Edge móvil. En PC o iOS puedes agregar contactos abajo o importar un CSV."
      );
      return;
    }
    try {
      const picked = await navigator.contacts.select(["name", "tel"], {
        multiple: true,
      });
      const normalized = (picked || [])
        .map((c, idx) => ({
          id: `mob-${Date.now()}-${idx}`,
          name: (Array.isArray(c.name) ? c.name[0] : c.name) || "Contacto",
          phone: cleanPhoneForWhatsApp(Array.isArray(c.tel) ? c.tel[0] : c.tel),
        }))
        .filter((c) => c.phone.length >= 7);

      if (normalized.length === 0) {
        setPickerNotice("No se seleccionaron contactos con número de teléfono válido.");
        return;
      }
      setImportedContacts((prev) => [...normalized, ...prev].slice(0, 50));
      onNotify?.(`${normalized.length} contacto(s) cargado(s) desde tu agenda móvil.`);
    } catch {
      setPickerNotice("Selección de contactos cancelada.");
    }
  }

  function handleAddManualContact(e) {
    e.preventDefault();
    const phone = cleanPhoneForWhatsApp(manualPhone);
    if (phone.length < 7) {
      setPickerNotice("Ingresa un número válido con código de país (ej. 50255551234).");
      return;
    }
    setImportedContacts((prev) => [
      {
        id: `man-${Date.now()}`,
        name: manualName.trim() || "Cliente",
        phone,
      },
      ...prev.slice(0, 49),
    ]);
    setManualName("");
    setManualPhone("");
    setPickerNotice("");
  }

  function handleCsvUpload(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setPickerNotice("");
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result || "");
      const lines = text.split(/\r?\n/).filter((l) => l.trim());
      const parsed = [];
      for (let i = 0; i < lines.length; i++) {
        const cols = lines[i].split(/[;,]/).map((c) => c.trim().replace(/^"|"$/g, ""));
        if (cols.length < 2) continue;
        const phone = cleanPhoneForWhatsApp(cols[1]);
        if (phone.length >= 7) {
          parsed.push({
            id: `csv-${Date.now()}-${i}`,
            name: cols[0] || `Contacto ${i + 1}`,
            phone,
          });
        }
      }
      if (parsed.length === 0) {
        setPickerNotice("El CSV debe tener formato: nombre,telefono (con código de país).");
      } else {
        setImportedContacts((prev) => [...parsed, ...prev].slice(0, 50));
        onNotify?.(`${parsed.length} contacto(s) importado(s) desde CSV.`);
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  }

  const boxStyle = dark
    ? {
        background: "rgba(255,255,255,0.04)",
        border: "1px solid rgba(255,255,255,0.1)",
        borderRadius: 12,
        padding: 12,
        color: "#f8fafc",
        display: "grid",
        gap: 10,
      }
    : {
        background: "#ffffff",
        border: "1px solid var(--line)",
        borderRadius: 14,
        padding: 14,
        display: "grid",
        gap: 10,
      };

  const inputStyle = dark
    ? {
        width: "100%",
        minWidth: 0,
        boxSizing: "border-box",
        background: "#0f172a",
        color: "#f8fafc",
        border: "1px solid rgba(255,255,255,0.16)",
        borderRadius: 8,
        padding: "7px 9px",
        fontSize: 12,
      }
    : undefined;

  return (
    <div style={boxStyle}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <strong style={{ fontSize: 13, display: "inline-flex", alignItems: "center", gap: 6 }}>
          <Sparkles size={14} color={dark ? "#4ade80" : "#2563eb"} />
          Traer audiencia desde WhatsApp, Facebook, Instagram y TikTok
        </strong>
        {referralCode && (
          <span
            style={{
              fontSize: 11,
              fontWeight: 800,
              padding: "3px 8px",
              borderRadius: 999,
              background: dark ? "rgba(74,222,128,0.18)" : "#eff6ff",
              color: dark ? "#86efac" : "#1d4ed8",
            }}
          >
            Código activo: {referralCode}
          </span>
        )}
      </div>

      {/* Botones 1-clic por red social con atribución UTM + ?ref= */}
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        <a
          href={`https://wa.me/?text=${encodeURIComponent(inviteMessages.whatsapp)}`}
          target="_blank"
          rel="noreferrer"
          className="sl-btn sl-btn-primary"
          style={{ padding: "6px 10px", fontSize: 11.5, background: "#16a34a", color: "#fff" }}
        >
          <MessageCircle size={13} /> WhatsApp
        </a>

        <a
          href={`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(
            urls.facebook
          )}&quote=${encodeURIComponent(inviteMessages.facebook)}`}
          target="_blank"
          rel="noreferrer"
          className="sl-btn sl-btn-primary"
          style={{ padding: "6px 10px", fontSize: 11.5, background: "#1877f2", color: "#fff" }}
        >
          <ExternalLink size={13} /> Facebook
        </a>

        <button
          type="button"
          onClick={() => handleNativeShare("instagram")}
          className="sl-btn sl-btn-primary"
          style={{
            padding: "6px 10px",
            fontSize: 11.5,
            background: "linear-gradient(90deg, #db2777, #f59e0b)",
            color: "#fff",
            border: "none",
          }}
        >
          {copiedKey === "instagram" ? <Check size={13} /> : <Share2 size={13} />}
          {copiedKey === "instagram" ? "Kit IG copiado" : "Instagram Story / DM"}
        </button>

        <button
          type="button"
          onClick={() => copyText("tiktok", inviteMessages.tiktok, "Texto fijado TikTok")}
          className="sl-btn sl-btn-dark"
          style={{ padding: "6px 10px", fontSize: 11.5 }}
        >
          {copiedKey === "tiktok" ? <Check size={13} /> : <Copy size={13} />}
          {copiedKey === "tiktok" ? "Texto TikTok copiado" : "TikTok Bio / Fijado"}
        </button>
      </div>

      {/* Agenda propia / Contact Picker móvil / Importar CSV */}
      <div
        style={{
          borderTop: dark ? "1px solid rgba(255,255,255,0.08)" : "1px solid var(--line)",
          paddingTop: 8,
          display: "grid",
          gap: 8,
        }}
      >
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
          <button
            type="button"
            onClick={handlePickMobileContacts}
            className="sl-btn sl-btn-light"
            style={{ padding: "6px 10px", fontSize: 11.5 }}
          >
            <Smartphone size={13} /> Agenda del teléfono
          </button>

          <label
            className="sl-btn sl-btn-light"
            style={{ padding: "6px 10px", fontSize: 11.5, cursor: "pointer" }}
          >
            <Upload size={13} /> Importar CSV (nombre,teléfono)
            <input
              type="file"
              accept=".csv,text/csv"
              onChange={handleCsvUpload}
              style={{ display: "none" }}
            />
          </label>
        </div>

        <form onSubmit={handleAddManualContact} style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          <input
            type="text"
            value={manualName}
            onChange={(e) => setManualName(e.target.value)}
            placeholder="Nombre cliente"
            className={dark ? undefined : "sl-input"}
            style={dark ? { ...inputStyle, flex: "1 1 120px" } : { flex: "1 1 120px" }}
          />
          <input
            type="tel"
            value={manualPhone}
            onChange={(e) => setManualPhone(e.target.value)}
            placeholder="WhatsApp (ej. 50255551234)"
            className={dark ? undefined : "sl-input"}
            style={dark ? { ...inputStyle, flex: "1 1 150px" } : { flex: "1 1 150px" }}
          />
          <button
            type="submit"
            className="sl-btn sl-btn-light"
            style={{ padding: "6px 10px", fontSize: 11.5 }}
          >
            <Users size={13} /> Agregar
          </button>
        </form>

        <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11, opacity: 0.85 }}>
          <input
            type="checkbox"
            checked={hasConsent}
            onChange={(e) => setHasConsent(e.target.checked)}
          />
          <span>Confirmo que estos contactos autorizaron recibir invitaciones (cumplimiento ARCO).</span>
        </label>

        {pickerNotice && (
          <div style={{ fontSize: 11.5, color: dark ? "#fde68a" : "#92400e" }}>
            {pickerNotice}
          </div>
        )}

        {importedContacts.length > 0 && (
          <div style={{ display: "grid", gap: 5, maxHeight: 150, overflowY: "auto" }}>
            {importedContacts.map((c) => (
              <div
                key={c.id}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 8,
                  padding: "6px 8px",
                  borderRadius: 8,
                  background: dark ? "rgba(255,255,255,0.06)" : "var(--surface-soft)",
                  fontSize: 11.5,
                }}
              >
                <span>
                  <strong>{c.name}</strong> (+{c.phone})
                </span>
                <a
                  href={
                    hasConsent
                      ? `https://wa.me/${c.phone}?text=${encodeURIComponent(
                          `Hola ${c.name}, ${inviteMessages.whatsapp}`
                        )}`
                      : undefined
                  }
                  target="_blank"
                  rel="noreferrer"
                  className="sl-btn sl-btn-primary"
                  style={{
                    padding: "4px 8px",
                    fontSize: 11,
                    background: hasConsent ? "#16a34a" : "#94a3b8",
                    pointerEvents: hasConsent ? "auto" : "none",
                  }}
                >
                  <MessageCircle size={11} /> Invitar
                </a>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
