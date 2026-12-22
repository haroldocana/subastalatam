import React, { useEffect, useMemo, useState } from "react";
import {
  Car,
  Umbrella,
  Home,
  Calendar,
  MapPin,
  Wallet,
  CheckCircle2,
  AlertCircle,
  ShieldCheck,
  Lock,
  Search,
  ChevronDown,
  ChevronUp,
  Scale,
  Video,
  FileCheck2,
  X,
  ExternalLink,
  Download,
  Clock,
} from "lucide-react";
import { formatCountryMoney } from "../data/catalogData";
import { buildTransactionClauses, getLegalConfig } from "../data/legalClausesByCountry";

const SPECIAL_CATEGORIES = [
  "Todos",
  "Alquiler de Vehículos",
  "Venta de Vehículos",
  "Casas de Playa",
  "Venta de Casas",
];

const STAY_PRESETS = [
  { label: "3 días", days: 3 },
  { label: "7 días", days: 7 },
  { label: "15 días", days: 15 },
];

function formatDateInputOffset(daysFromToday, baseDateStr = null) {
  const d = baseDateStr ? new Date(`${baseDateStr}T00:00:00`) : new Date();
  if (Number.isNaN(d.getTime())) return "";
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + daysFromToday);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function calcDaysBetween(startStr, endStr) {
  if (!startStr || !endStr) return { days: 1, invalidRange: false };
  const start = new Date(`${startStr}T00:00:00`);
  const end = new Date(`${endStr}T00:00:00`);
  const diffMs = end.getTime() - start.getTime();
  if (Number.isNaN(diffMs) || diffMs <= 0) {
    return { days: 1, invalidRange: true };
  }
  return {
    days: Math.max(1, Math.round(diffMs / (1000 * 60 * 60 * 24))),
    invalidRange: false,
  };
}

const SELLER_CALENDAR_URL_KEY = "subastalatam_seller_calendar_url_v1";

function pad2(n) {
  return String(n).padStart(2, "0");
}

function buildCalendarDateParts(dateStr, timeStr = "10:00", durationMinutes = 45) {
  const [y, m, d] = String(dateStr || "").split("-").map(Number);
  const [hh, mm] = String(timeStr || "10:00").split(":").map(Number);
  if (!y || !m || !d) return null;

  const start = new Date(y, m - 1, d, Number.isFinite(hh) ? hh : 10, Number.isFinite(mm) ? mm : 0, 0);
  if (Number.isNaN(start.getTime())) return null;
  const end = new Date(start.getTime() + Math.max(15, Number(durationMinutes) || 45) * 60 * 1000);

  const fmtCompact = (dt) =>
    `${dt.getFullYear()}${pad2(dt.getMonth() + 1)}${pad2(dt.getDate())}T${pad2(dt.getHours())}${pad2(dt.getMinutes())}00`;

  const fmtIsoLocal = (dt) =>
    `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}T${pad2(dt.getHours())}:${pad2(dt.getMinutes())}:00`;

  return {
    startCompact: fmtCompact(start),
    endCompact: fmtCompact(end),
    startIso: fmtIsoLocal(start),
    endIso: fmtIsoLocal(end),
  };
}

function buildCalendarEventUrls({
  title,
  date,
  time = "10:00",
  durationMinutes = 45,
  location = "",
  description = "",
}) {
  const parts = buildCalendarDateParts(date, time, durationMinutes);
  if (!parts) return null;

  const googleParams = new URLSearchParams({
    action: "TEMPLATE",
    text: title,
    dates: `${parts.startCompact}/${parts.endCompact}`,
    details: description,
    location,
  });

  const outlookParams = new URLSearchParams({
    path: "/calendar/action/compose",
    rru: "addevent",
    subject: title,
    startdt: parts.startIso,
    enddt: parts.endIso,
    body: description,
    location,
  });

  return {
    googleUrl: `https://calendar.google.com/calendar/render?${googleParams.toString()}`,
    outlookLiveUrl: `https://outlook.live.com/calendar/0/deeplink/compose?${outlookParams.toString()}`,
    outlookOfficeUrl: `https://outlook.office.com/calendar/0/deeplink/compose?${outlookParams.toString()}`,
    parts,
  };
}

function escapeIcsText(value) {
  return String(value || "")
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

function downloadIcsAppointment({
  title,
  date,
  time = "10:00",
  durationMinutes = 45,
  location = "",
  description = "",
  filename = "cita-subastalatam.ics",
}) {
  const parts = buildCalendarDateParts(date, time, durationMinutes);
  if (!parts) return;

  const uid = `sl-cita-${Date.now()}@subastalatam.com`;
  const nowStamp = `${new Date().toISOString().replace(/[-:]/g, "").split(".")[0]}Z`;

  const icsLines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//SubastaLatam//Agenda Citas Casas y Vehiculos//ES",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${uid}`,
    `DTSTAMP:${nowStamp}`,
    `DTSTART:${parts.startCompact}`,
    `DTEND:${parts.endCompact}`,
    `SUMMARY:${escapeIcsText(title)}`,
    `LOCATION:${escapeIcsText(location)}`,
    `DESCRIPTION:${escapeIcsText(description)}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");

  const blob = new Blob([icsLines], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function classifySpecialUnit(item) {
  const cat = String(item?.category || "").toLowerCase();
  const mode = String(item?.mode || "").toLowerCase();
  const isRental =
    mode.includes("alquiler") ||
    cat.includes("alquiler") ||
    cat.includes("playa");

  if (/veh[ií]culo|auto|moto/.test(cat)) {
    return {
      bucket: isRental ? "Alquiler de Vehículos" : "Venta de Vehículos",
      feeCategoryId: isRental ? "VEHICLE_RENTAL" : "VEHICLE_SALE",
      isSale: !isRental,
      isVehicle: true,
    };
  }

  if (/casa|inmueble|propiedad|bienes ra[ií]ces|terreno|playa/.test(cat)) {
    return {
      bucket: isRental ? "Casas de Playa" : "Venta de Casas",
      feeCategoryId: isRental ? "REAL_ESTATE_RENTAL" : "REAL_ESTATE_SALE",
      isSale: !isRental,
      isVehicle: false,
    };
  }

  return null;
}

export default function RentalAndRealEstate({
  country = {
    code: "GT",
    name: "Guatemala",
    currency: "GTQ",
    symbol: "Q",
    rate: 7.8,
    flag: "🇬🇹",
    paypalAccount: "pagos.gt@subastalatam.com",
  },
  listings = [],
  onPayPalReserve,
  onLogEvent,
  accessState = null,
}) {
  const todayIso = useMemo(() => formatDateInputOffset(0), []);
  const [filterType, setFilterType] = useState("Todos");
  const [searchQuery, setSearchQuery] = useState("");
  const [onlyAvailable, setOnlyAvailable] = useState(false);
  const [sortBy, setSortBy] = useState("DEFAULT"); // DEFAULT | PRICE_ASC | PRICE_DESC
  const [startDate, setStartDate] = useState(() => formatDateInputOffset(1));
  const [endDate, setEndDate] = useState(() => formatDateInputOffset(4));
  const [reservedId, setReservedId] = useState(null);
  const [expandedDetails, setExpandedDetails] = useState({});

  // Confirmación de licencia vigente para Alquiler de Vehículos
  const [licenseConfirmedByUnit, setLicenseConfirmedByUnit] = useState({});

  // Agenda de citas para Casas y Vehículos (Google Calendar, Microsoft Outlook/365, .ics o agenda externa)
  const [visitUnit, setVisitUnit] = useState(null);
  const [visitDate, setVisitDate] = useState(() => formatDateInputOffset(2));
  const [visitTime, setVisitTime] = useState("10:00");
  const [visitDuration, setVisitDuration] = useState(45);
  const [visitMode, setVisitMode] = useState("PRESENCIAL"); // PRESENCIAL | VIDEO_TOUR
  const [visitContact, setVisitContact] = useState("");
  const [visitNotes, setVisitNotes] = useState("");
  const [scheduledVisits, setScheduledVisits] = useState({});
  const [showSellerCalConfig, setShowSellerCalConfig] = useState(false);
  const [sellerBookingUrl, setSellerBookingUrl] = useState(() => {
    try {
      return localStorage.getItem(SELLER_CALENDAR_URL_KEY) || "";
    } catch {
      return "";
    }
  });

  const legalCfg = useMemo(() => getLegalConfig(country.code), [country.code]);

  useEffect(() => {
    setReservedId(null);
  }, [country.code, startDate, endDate]);

  const specialUnits = useMemo(() => {
    return (listings || [])
      .map((item) => {
        const meta = classifySpecialUnit(item);
        return meta ? { ...item, _specialMeta: meta } : null;
      })
      .filter(Boolean);
  }, [listings]);

  const countsByCategory = useMemo(() => {
    const counts = { Todos: specialUnits.length };
    for (const cat of SPECIAL_CATEGORIES.slice(1)) {
      counts[cat] = specialUnits.filter((u) => u._specialMeta.bucket === cat).length;
    }
    return counts;
  }, [specialUnits]);

  const units = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = specialUnits.filter((item) => {
      const matchCat =
        filterType === "Todos" || item._specialMeta.bucket === filterType;
      const matchStatus = !onlyAvailable || item.status !== "PAUSADO";
      const matchSearch =
        !q ||
        String(item.title || "").toLowerCase().includes(q) ||
        String(item.locationText || "").toLowerCase().includes(q) ||
        String(item.materialOrSpec || "").toLowerCase().includes(q) ||
        String(item.brand || "").toLowerCase().includes(q);
      return matchCat && matchStatus && matchSearch;
    });

    if (sortBy === "PRICE_ASC") {
      return [...filtered].sort(
        (a, b) => (Number(a.basePriceUsd) || 0) - (Number(b.basePriceUsd) || 0)
      );
    }
    if (sortBy === "PRICE_DESC") {
      return [...filtered].sort(
        (a, b) => (Number(b.basePriceUsd) || 0) - (Number(a.basePriceUsd) || 0)
      );
    }
    return filtered;
  }, [specialUnits, filterType, onlyAvailable, searchQuery, sortBy]);

  const { days: nightsOrDays, invalidRange } = useMemo(
    () => calcDaysBetween(startDate, endDate),
    [startDate, endDate]
  );

  function handleStartDateChange(nextStart) {
    setStartDate(nextStart);
    if (nextStart && endDate && nextStart >= endDate) {
      const bumped = formatDateInputOffset(1, nextStart);
      if (bumped) setEndDate(bumped);
    }
  }

  function applyStayPreset(days) {
    const base = startDate || formatDateInputOffset(1);
    if (!startDate) setStartDate(base);
    const nextEnd = formatDateInputOffset(days, base);
    if (nextEnd) setEndDate(nextEnd);
  }

  function toggleDetails(id) {
    setExpandedDetails((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  function handleReserve(item) {
    const { isSale, isVehicle } = item._specialMeta;
    const isPaused = item.status === "PAUSADO";
    const needsLicenseCheck = isVehicle && !isSale;
    if (
      isPaused ||
      (!isSale && invalidRange) ||
      (needsLicenseCheck && !licenseConfirmedByUnit[item.id])
    ) {
      return;
    }

    const baseUsd = Number(item.basePriceUsd) || 0;
    const depositUsd = Number(item.depositUsd) || 0;

    // En ventas de casas/vehículos con enganche definido, el pago inicial en app corresponde a las arras/enganche
    const payableUsd = isSale
      ? depositUsd > 0
        ? depositUsd
        : baseUsd
      : baseUsd * nightsOrDays + depositUsd;

    setReservedId(item.id);

    onLogEvent?.({
      type: "RESERVA_PAYPAL",
      countryCode: country.code,
      actor: country.paypalAccount,
      detail: `${
        isSale
          ? depositUsd > 0
            ? "Reserva con enganche/arras (Venta)"
            : "Compra/reserva (Venta)"
          : `Alquiler (${startDate} → ${endDate}, ${nightsOrDays} día(s)/noche(s))`
      } de "${item.title}" por ${formatCountryMoney(payableUsd, country)} vía PayPal.`,
    });

    onPayPalReserve?.(item, payableUsd);
  }

  function handleSaveSellerBookingUrl(nextUrl) {
    const clean = String(nextUrl || "").trim();
    setSellerBookingUrl(clean);
    try {
      if (clean) {
        localStorage.setItem(SELLER_CALENDAR_URL_KEY, clean);
      } else {
        localStorage.removeItem(SELLER_CALENDAR_URL_KEY);
      }
    } catch {
      // Sin acceso a localStorage
    }
  }

  function handleSubmitVisit(e) {
    e.preventDefault();
    if (!visitUnit || !visitDate || !visitContact.trim()) return;

    const eventTitle = `Cita SubastaLatam (${visitMode === "VIDEO_TOUR" ? "Video Tour" : "Presencial"}): ${visitUnit.title}`;
    const eventLocation =
      visitMode === "VIDEO_TOUR"
        ? "Videollamada / SubastaLatam Live"
        : `${visitUnit.locationText || "Ubicación por confirmar"} (${country.name})`;
    const eventDescription = [
      `Unidad: ${visitUnit.title}`,
      `Categoría: ${visitUnit._specialMeta?.bucket || visitUnit.category}`,
      `Modalidad: ${visitMode === "VIDEO_TOUR" ? "Tour en vivo por videollamada" : "Visita presencial verificada"}`,
      `Contacto interesado: ${visitContact.trim()}`,
      visitNotes.trim() ? `Notas: ${visitNotes.trim()}` : "",
      `Plataforma: SubastaLatam (${country.name})`,
    ]
      .filter(Boolean)
      .join("\n");

    const calUrls = buildCalendarEventUrls({
      title: eventTitle,
      date: visitDate,
      time: visitTime,
      durationMinutes: visitDuration,
      location: eventLocation,
      description: eventDescription,
    });

    const record = {
      date: visitDate,
      time: visitTime,
      durationMinutes: Number(visitDuration) || 45,
      mode: visitMode,
      contact: visitContact.trim(),
      notes: visitNotes.trim(),
      eventTitle,
      eventLocation,
      eventDescription,
      googleUrl: calUrls?.googleUrl || "",
      outlookLiveUrl: calUrls?.outlookLiveUrl || "",
      outlookOfficeUrl: calUrls?.outlookOfficeUrl || "",
    };

    setScheduledVisits((prev) => ({ ...prev, [visitUnit.id]: record }));

    onLogEvent?.({
      type: "VISITA_AGENDADA",
      countryCode: country.code,
      actor: visitContact.trim(),
      detail: `Cita ${visitMode === "VIDEO_TOUR" ? "por Tour en Video" : "Presencial"} (${visitDuration} min) agendada para "${visitUnit.title}" el ${visitDate} a las ${visitTime}.`,
    });

    setVisitUnit(null);
    setVisitContact("");
    setVisitNotes("");
  }

  function renderIcon(bucket) {
    if (bucket === "Alquiler de Vehículos" || bucket === "Venta de Vehículos") {
      return <Car size={14} />;
    }
    if (bucket === "Casas de Playa") return <Umbrella size={14} />;
    return <Home size={14} />;
  }

  return (
    <section className="sl-stack">
      <div className="sl-panel sl-stack" style={{ gap: 14 }}>
        <div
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
              Alquiler y Bienes Raíces · {country.flag} {country.name} ({country.currency})
            </p>
            <h1 className="sl-section-title" style={{ fontSize: 20 }}>
              Vehículos, Casas de Playa y Venta de Propiedades
            </h1>
            <p className="sl-section-sub">
              Comisiones ajustadas al mercado de <strong>{country.name}</strong> +{" "}
              <strong>
                {legalCfg.taxLabel} ({legalCfg.taxRatePercent}%)
              </strong>{" "}
              sobre el servicio de intermediación, con custodia PayPal y agenda de visitas.
            </p>
          </div>

          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 8,
              background: "var(--surface-soft)",
              padding: "10px 12px",
              borderRadius: 14,
              border: "1px solid var(--line)",
              fontSize: 12,
            }}
          >
            <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
              <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontWeight: 700 }}>
                <Calendar size={14} color="var(--muted)" />
                <span>Desde:</span>
                <input
                  type="date"
                  min={todayIso}
                  value={startDate}
                  onChange={(e) => handleStartDateChange(e.target.value)}
                  className="sl-input"
                  style={{ width: "auto", padding: "6px 9px", fontSize: 12 }}
                />
              </label>

              <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontWeight: 700 }}>
                <span>Hasta:</span>
                <input
                  type="date"
                  min={startDate || todayIso}
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="sl-input"
                  style={{ width: "auto", padding: "6px 9px", fontSize: 12 }}
                />
              </label>

              <span className="sl-currency-pill">
                {nightsOrDays} {nightsOrDays === 1 ? "día/noche" : "días/noches"}
              </span>
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
              <span style={{ fontSize: 11, color: "var(--muted)", fontWeight: 700 }}>
                Atajos:
              </span>
              {STAY_PRESETS.map((preset) => (
                <button
                  key={preset.days}
                  type="button"
                  onClick={() => applyStayPreset(preset.days)}
                  className={`sl-cat-btn ${nightsOrDays === preset.days ? "is-active" : ""}`}
                  style={{ padding: "3px 10px", fontSize: 11 }}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="sl-grid-3" style={{ gap: 10, alignItems: "center" }}>
          <div className="sl-search-wrap">
            <Search size={15} className="sl-search-icon" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar por zona, piscina, SUV, año, habitaciones..."
              className="sl-input"
              style={{ paddingLeft: 36 }}
            />
          </div>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            aria-label="Ordenar propiedades y vehículos"
            className="sl-select"
          >
            <option value="DEFAULT">Ordenar: Destacados</option>
            <option value="PRICE_ASC">Precio: Menor a mayor</option>
            <option value="PRICE_DESC">Precio: Mayor a menor</option>
          </select>

          <label
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 8,
              fontSize: 12,
              fontWeight: 700,
              cursor: "pointer",
              padding: "8px 12px",
              borderRadius: 12,
              background: "var(--surface-soft)",
              border: "1px solid var(--line)",
            }}
          >
            <input
              type="checkbox"
              checked={onlyAvailable}
              onChange={(e) => setOnlyAvailable(e.target.checked)}
            />
            <span>Ocultar unidades pausadas</span>
          </label>
        </div>

        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 8,
          }}
        >
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            {SPECIAL_CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setFilterType(cat)}
                className={`sl-cat-btn ${filterType === cat ? "is-active" : ""}`}
              >
                {cat} ({countsByCategory[cat] ?? 0})
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setShowSellerCalConfig((v) => !v)}
            className="sl-btn sl-btn-light"
            style={{ fontSize: 11.5, padding: "6px 11px" }}
          >
            <Calendar size={13} />
            {sellerBookingUrl
              ? "Agenda externa conectada"
              : "Conectar agenda vendedor (Google / Microsoft / Calendly)"}
          </button>
        </div>

        {showSellerCalConfig && (
          <div
            className="sl-panel sl-stack"
            style={{
              gap: 8,
              padding: 12,
              background: "#f8fafc",
              borderColor: "#cbd5e1",
              fontSize: 12,
            }}
          >
            <strong>Enlace de agenda personal del vendedor (opcional)</strong>
            <p className="sl-card-desc" style={{ margin: 0 }}>
              Pega tu enlace de <strong>Google Calendar Appointment Schedule</strong>,{" "}
              <strong>Microsoft Bookings</strong>, <strong>Calendly</strong> o{" "}
              <strong>Cal.com</strong> para que los compradores vean tu disponibilidad en
              tiempo real. Además, cada cita creada aquí genera botones directos para
              Google Calendar, Microsoft Outlook y archivo universal <code>.ics</code>.
            </p>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <input
                type="url"
                value={sellerBookingUrl}
                onChange={(e) => handleSaveSellerBookingUrl(e.target.value)}
                placeholder="https://calendar.app.google/... o https://outlook.office365.com/book/... o https://calendly.com/..."
                className="sl-input"
                style={{ flex: 1, minWidth: 240 }}
              />
              {sellerBookingUrl && (
                <button
                  type="button"
                  onClick={() => handleSaveSellerBookingUrl("")}
                  className="sl-btn sl-btn-light"
                >
                  Quitar
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {invalidRange && (
        <div className="sl-alert sl-alert-warn">
          <AlertCircle size={16} />
          <span>
            Selecciona una fecha &ldquo;Hasta&rdquo; posterior a &ldquo;Desde&rdquo; para
            calcular el alquiler exacto.
          </span>
        </div>
      )}

      {accessState && !accessState.can_buy && (
        <div className="sl-alert sl-alert-info">
          <Lock size={15} />
          <span>
            Puedes cotizar fechas, agendar visitas y revisar comisiones aquí; para confirmar
            el pago en Checkout tu registro requiere aprobación del administrador.
          </span>
        </div>
      )}

      {/* Modal para crear cita y sincronizar con Google Calendar, Microsoft Outlook o .ics */}
      {visitUnit && (
        <form
          onSubmit={handleSubmitVisit}
          className="sl-panel sl-stack"
          style={{
            gap: 12,
            borderColor: "var(--brand)",
            background: "#eff6ff",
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
            <div>
              <strong style={{ fontSize: 14, color: "#1e3a8a" }}>
                Crear cita de inspección / visita: {visitUnit.title}
              </strong>
              <div style={{ fontSize: 11.5, color: "#3b82f6" }}>
                Al confirmar podrás agregarla con 1 clic a Google Calendar, Microsoft
                Outlook/365 o Apple Calendar (.ics).
              </div>
            </div>
            <button
              type="button"
              onClick={() => setVisitUnit(null)}
              className="sl-btn sl-btn-light"
              style={{ padding: "4px 8px" }}
            >
              <X size={14} />
            </button>
          </div>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
              gap: 10,
            }}
          >
            <div>
              <label className="sl-card-meta" style={{ display: "block", fontWeight: 700 }}>
                Fecha deseada *
              </label>
              <input
                type="date"
                min={todayIso}
                value={visitDate}
                onChange={(e) => setVisitDate(e.target.value)}
                className="sl-input"
                required
              />
            </div>
            <div>
              <label className="sl-card-meta" style={{ display: "block", fontWeight: 700 }}>
                Hora *
              </label>
              <input
                type="time"
                value={visitTime}
                onChange={(e) => setVisitTime(e.target.value)}
                className="sl-input"
                required
              />
            </div>
            <div>
              <label className="sl-card-meta" style={{ display: "block", fontWeight: 700 }}>
                Duración
              </label>
              <select
                value={visitDuration}
                onChange={(e) => setVisitDuration(Number(e.target.value))}
                className="sl-select"
              >
                <option value={30}>30 minutos</option>
                <option value={45}>45 minutos</option>
                <option value={60}>60 minutos</option>
              </select>
            </div>
            <div>
              <label className="sl-card-meta" style={{ display: "block", fontWeight: 700 }}>
                Modalidad
              </label>
              <select
                value={visitMode}
                onChange={(e) => setVisitMode(e.target.value)}
                className="sl-select"
              >
                <option value="PRESENCIAL">Visita presencial verificada</option>
                <option value="VIDEO_TOUR">Tour en vivo por videollamada</option>
              </select>
            </div>
          </div>

          <div className="sl-grid-2" style={{ gap: 8 }}>
            <input
              type="text"
              value={visitContact}
              onChange={(e) => setVisitContact(e.target.value)}
              placeholder="Teléfono / WhatsApp o correo del comprador *"
              className="sl-input"
              required
            />
            <input
              type="text"
              value={visitNotes}
              onChange={(e) => setVisitNotes(e.target.value)}
              placeholder="Notas (ej. punto de encuentro, revisar papeles o motor)"
              className="sl-input"
            />
          </div>

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <button type="submit" className="sl-btn sl-btn-primary">
              <Calendar size={14} /> Confirmar cita y generar calendario
            </button>
            {sellerBookingUrl && (
              <a
                href={sellerBookingUrl}
                target="_blank"
                rel="noreferrer"
                className="sl-btn sl-btn-light"
              >
                <ExternalLink size={13} /> Ver disponibilidad externa del vendedor
              </a>
            )}
          </div>
        </form>
      )}

      {units.length === 0 ? (
        <div
          className="sl-panel"
          style={{ textAlign: "center", padding: 32, color: "var(--muted)", fontSize: 13 }}
        >
          No hay unidades disponibles para los filtros actuales.
          {(searchQuery || filterType !== "Todos" || onlyAvailable) && (
            <div style={{ marginTop: 12 }}>
              <button
                type="button"
                onClick={() => {
                  setFilterType("Todos");
                  setSearchQuery("");
                  setOnlyAvailable(false);
                }}
                className="sl-btn sl-btn-light"
              >
                Limpiar filtros
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="sl-grid-3">
          {units.map((unit) => {
            const { bucket, feeCategoryId, isSale, isVehicle } = unit._specialMeta;
            const isPaused = unit.status === "PAUSADO";
            const needsLicenseCheck = isVehicle && !isSale;
            const baseUsd = Number(unit.basePriceUsd) || 0;
            const depositUsd = Number(unit.depositUsd) || 0;
            const rentalSubtotalUsd = isSale ? baseUsd : baseUsd * nightsOrDays;
            const payableUsd = isSale
              ? depositUsd > 0
                ? depositUsd
                : baseUsd
              : rentalSubtotalUsd + depositUsd;
            const remainingSaleBalanceUsd =
              isSale && depositUsd > 0 ? Math.max(0, baseUsd - depositUsd) : 0;
            const isReserved = reservedId === unit.id;
            const isReserveDisabled =
              isPaused ||
              (!isSale && invalidRange) ||
              (needsLicenseCheck && !licenseConfirmedByUnit[unit.id]);
            const isExpanded = Boolean(expandedDetails[unit.id]);
            const scheduledVisit = scheduledVisits[unit.id];

            const clausePack = buildTransactionClauses({
              countryCode: country.code,
              role: "BUYER",
              operationType: "DEPOSIT_RESERVATION",
              planId: "CATALOG_FREE",
              categoryId: feeCategoryId,
              grossAmountUsd: payableUsd,
              shippingUsd: 0,
            });
            const fb = clausePack.financialBreakdownUsd;
            const split =
              clausePack.categoryFeeRule.depositSplit || legalCfg.realEstateDepositSplit;

            return (
              <article key={unit.id} className="sl-card">
                <div>
                  <div className="sl-card-media">
                    <img src={unit.image} alt={unit.title} />
                    <div className="sl-badges">
                      <span className="sl-badge">
                        {renderIcon(bucket)}
                        {bucket}
                      </span>
                      <span
                        className={`sl-badge ${
                          isPaused ? "sl-badge-live" : "sl-badge-ok"
                        }`}
                      >
                        {unit.status || "DISPONIBLE"}
                      </span>
                    </div>
                  </div>

                  <div className="sl-card-body">
                    <p
                      className="sl-card-cat"
                      style={{ display: "inline-flex", alignItems: "center", gap: 5 }}
                    >
                      <MapPin size={12} />
                      {unit.locationText || "Ubicación disponible"} · {country.name}
                    </p>
                    <h2 className="sl-card-title">{unit.title}</h2>
                    <p className="sl-card-desc">{unit.materialOrSpec}</p>
                    <div className="sl-card-meta">
                      <ShieldCheck size={13} color="var(--accent)" />
                      <span>
                        {isSale
                          ? isVehicle
                            ? `Traspaso vehicular verificado · Gracia ${legalCfg.graceHoursForBalance}h`
                            : `Escritura ante notario local · Gracia ${legalCfg.graceHoursForBalance}h`
                          : isVehicle
                          ? `Checklist entrega/devolución · Licencia vigente (${country.code})`
                          : `Garantía y retención hasta check-in (${country.code})`}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="sl-card-foot sl-stack" style={{ gap: 10 }}>
                  <div style={{ display: "flex", flexDirection: "column", gap: 5, fontSize: 12 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                      <span style={{ color: "var(--muted)" }}>
                        {isSale
                          ? "Precio de venta"
                          : `Tarifa (${nightsOrDays} × ${formatCountryMoney(
                              baseUsd,
                              country
                            )})`}
                      </span>
                      <strong>{formatCountryMoney(rentalSubtotalUsd, country)}</strong>
                    </div>

                    {!isSale && depositUsd > 0 && (
                      <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                        <span style={{ color: "var(--muted)" }}>Depósito reembolsable</span>
                        <strong>{formatCountryMoney(depositUsd, country)}</strong>
                      </div>
                    )}

                    {isSale && depositUsd > 0 && (
                      <>
                        <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                          <span style={{ color: "var(--muted)" }}>
                            Enganche / arras hoy (PayPal)
                          </span>
                          <strong style={{ color: "var(--brand)" }}>
                            {formatCountryMoney(depositUsd, country)}
                          </strong>
                        </div>
                        <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                          <span style={{ color: "var(--muted)" }}>
                            {isVehicle ? "Saldo contra traspaso" : "Saldo a escriturar"}
                          </span>
                          <strong>{formatCountryMoney(remainingSaleBalanceUsd, country)}</strong>
                        </div>
                      </>
                    )}

                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        gap: 8,
                        fontSize: 13.5,
                        fontWeight: 900,
                        paddingTop: 6,
                        borderTop: "1px solid var(--line)",
                      }}
                    >
                      <span>
                        {isSale && depositUsd > 0 ? "A pagar hoy (Arras)" : "Total estimado"}
                      </span>
                      <span style={{ color: "var(--brand)" }}>
                        {formatCountryMoney(payableUsd, country)}
                      </span>
                    </div>

                    {needsLicenseCheck && (
                      <label
                        style={{
                          display: "flex",
                          alignItems: "flex-start",
                          gap: 7,
                          fontSize: 11.5,
                          padding: "7px 9px",
                          borderRadius: 10,
                          background: "#f8fafc",
                          border: "1px solid var(--line)",
                          cursor: "pointer",
                          marginTop: 4,
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={Boolean(licenseConfirmedByUnit[unit.id])}
                          onChange={(e) =>
                            setLicenseConfirmedByUnit((prev) => ({
                              ...prev,
                              [unit.id]: e.target.checked,
                            }))
                          }
                          style={{ marginTop: 2 }}
                        />
                        <span>
                          <FileCheck2
                            size={12}
                            style={{ display: "inline", marginRight: 4 }}
                          />
                          Confirmo contar con licencia de conducir vigente y DPI/ID para el
                          checklist de entrega.
                        </span>
                      </label>
                    )}

                    <button
                      type="button"
                      onClick={() => toggleDetails(unit.id)}
                      className="sl-btn sl-btn-light"
                      style={{
                        minHeight: 28,
                        padding: "4px 10px",
                        fontSize: 11,
                        marginTop: 4,
                        justifyContent: "space-between",
                      }}
                    >
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                        <Scale size={12} />
                        Comisión de mercado ({fb.platformCommissionPercent}%) e impuestos (
                        {country.code})
                      </span>
                      {isExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                    </button>

                    {isExpanded && (
                      <div
                        style={{
                          padding: 10,
                          borderRadius: 10,
                          background: "#ffffff",
                          border: "1px solid var(--line)",
                          fontSize: 11,
                          color: "#475569",
                          display: "flex",
                          flexDirection: "column",
                          gap: 4,
                        }}
                      >
                        <div>
                          <strong>Comisión SubastaLatam ({country.name}):</strong>{" "}
                          {formatCountryMoney(fb.platformCommissionUsd, country)} (
                          {fb.platformCommissionPercent}% mercado local · tope ${fb.capFeeUsd} USD)
                        </div>
                        <div>
                          <strong>
                            {fb.taxLabel} de ley sobre comisión ({fb.taxRatePercent}%):
                          </strong>{" "}
                          {formatCountryMoney(
                            fb.estimatedTaxOnCommissionUsd ?? fb.estimatedTaxUsd,
                            country
                          )}
                        </div>
                        <div>
                          <strong>Arras tras {legalCfg.graceHoursForBalance}h:</strong>{" "}
                          {split.platformFeePercent}% plataforma ·{" "}
                          {split.sellerCompensationPercent}% vendedor ·{" "}
                          {split.disputeReservePercent}% disputa.
                        </div>
                        <div style={{ color: "var(--muted)" }}>{legalCfg.consumerNotice}</div>
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => setVisitUnit(unit)}
                    className="sl-btn sl-btn-light"
                    style={{ width: "100%", fontSize: 12 }}
                  >
                    <Video size={14} />
                    {scheduledVisit
                      ? `Cita agendada (${scheduledVisit.date} ${scheduledVisit.time})`
                      : "Agendar cita / inspección"}
                  </button>

                  {scheduledVisit && (
                    <div
                      style={{
                        padding: 8,
                        borderRadius: 10,
                        background: "#f0fdf4",
                        border: "1px solid #bbf7d0",
                        fontSize: 11,
                        display: "flex",
                        flexDirection: "column",
                        gap: 6,
                      }}
                    >
                      <div style={{ color: "#166534", fontWeight: 700 }}>
                        <Clock size={12} style={{ display: "inline", marginRight: 4 }} />
                        Agregar cita ({scheduledVisit.durationMinutes} min) a tu calendario:
                      </div>
                      <div style={{ display: "flex", gap: 5, flexWrap: "wrap" }}>
                        {scheduledVisit.googleUrl && (
                          <a
                            href={scheduledVisit.googleUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="sl-btn sl-btn-light"
                            style={{ padding: "4px 8px", fontSize: 11 }}
                          >
                            <ExternalLink size={11} /> Google
                          </a>
                        )}
                        {scheduledVisit.outlookLiveUrl && (
                          <a
                            href={scheduledVisit.outlookLiveUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="sl-btn sl-btn-light"
                            style={{ padding: "4px 8px", fontSize: 11 }}
                          >
                            <ExternalLink size={11} /> Outlook
                          </a>
                        )}
                        {scheduledVisit.outlookOfficeUrl && (
                          <a
                            href={scheduledVisit.outlookOfficeUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="sl-btn sl-btn-light"
                            style={{ padding: "4px 8px", fontSize: 11 }}
                          >
                            <ExternalLink size={11} /> Microsoft 365
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            downloadIcsAppointment({
                              title: scheduledVisit.eventTitle,
                              date: scheduledVisit.date,
                              time: scheduledVisit.time,
                              durationMinutes: scheduledVisit.durationMinutes,
                              location: scheduledVisit.eventLocation,
                              description: scheduledVisit.eventDescription,
                              filename: `cita-${unit.id}.ics`,
                            })
                          }
                          className="sl-btn sl-btn-light"
                          style={{ padding: "4px 8px", fontSize: 11 }}
                        >
                          <Download size={11} /> .ics (Apple / Otros)
                        </button>
                      </div>
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={isReserveDisabled}
                    onClick={() => handleReserve(unit)}
                    className="sl-btn sl-btn-primary"
                    style={{ width: "100%" }}
                  >
                    <Wallet size={14} />
                    {isPaused
                      ? "Unidad pausada por Admin"
                      : needsLicenseCheck && !licenseConfirmedByUnit[unit.id]
                      ? "Confirma licencia vigente para reservar"
                      : isSale && depositUsd > 0
                      ? "Apartar con enganche vía PayPal"
                      : isSale
                      ? "Continuar con PayPal"
                      : "Reservar y pagar con PayPal"}
                  </button>

                  {isReserved && (
                    <div
                      className="sl-alert sl-alert-ok"
                      style={{ padding: "8px 10px", fontSize: 11.5 }}
                    >
                      <CheckCircle2 size={14} />
                      <span>Reserva cargada en Checkout PayPal ({country.currency}).</span>
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
