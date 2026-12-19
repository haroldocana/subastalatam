### Nuevas mejoras aplicadas a `RentalAndRealEstate.jsx`

1. **Buscador y atajos de duración:** búsqueda instantánea por título, zona o especificaciones, filtro **Solo disponibles** (oculta pausados) y botones rápidos de estadía (**3 días**, **7 días**, **15 días**).
2. **Saldo a escriturar en `Venta de Casas`:** muestra el **Precio de venta**, el **Enganche/Arras hoy vía PayPal**, el **Saldo restante a escriturar en notaría** y el plazo de gracia (`48h`).
3. **Desglose fiscal y legal expandible por unidad:** botón **Ver desglose fiscal y legal** en cada tarjeta con comisión con tope (`VEHICLE` / `REAL_ESTATE`), impuesto local (`IVA`/`ITBMS`/`Sales Tax`) y cláusulas aplicables de `legalClausesByCountry.js`.
4. **Limpieza automática de estado:** reinicia el aviso de reserva al cambiar país o fechas para evitar mostrar cotizaciones desactualizadas.

---

### `src/components/RentalAndRealEstate.jsx` actualizado

```jsx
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
} from "lucide-react";
import { formatCountryMoney, getCategoryFeeId } from "../data/catalogData";
import { buildTransactionClauses, getLegalConfig } from "../data/legalClausesByCountry";

const SPECIAL_CATEGORIES = [
  "Todos",
  "Alquiler de Vehículos",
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

  const legalCfg = useMemo(() => getLegalConfig(country.code), [country.code]);

  useEffect(() => {
    setReservedId(null);
  }, [country.code, startDate, endDate]);

  const specialUnits = useMemo(() => {
    const allowed = SPECIAL_CATEGORIES.slice(1);
    return (listings || []).filter((item) => allowed.includes(item.category));
  }, [listings]);

  const countsByCategory = useMemo(() => {
    const counts = { Todos: specialUnits.length };
    for (const cat of SPECIAL_CATEGORIES.slice(1)) {
      counts[cat] = specialUnits.filter((u) => u.category === cat).length;
    }
    return counts;
  }, [specialUnits]);

  const units = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = specialUnits.filter((item) => {
      const matchCat = filterType === "Todos" || item.category === filterType;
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
    const isSale = item.category === "Venta de Casas";
    const isPaused = item.status === "PAUSADO";
    if (isPaused || (!isSale && invalidRange)) return;

    const baseUsd = Number(item.basePriceUsd) || 0;
    const depositUsd = Number(item.depositUsd) || 0;

    // En Venta de Casas con enganche definido, el pago inicial en app corresponde a las arras/enganche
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

  function renderIcon(category) {
    if (category === "Alquiler de Vehículos") return <Car size={14} />;
    if (category === "Casas de Playa") return <Umbrella size={14} />;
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
              Alquiler de Vehículos, Casas de Playa y Venta de Casas
            </h1>
            <p className="sl-section-sub">
              Cotiza estadías, depósitos reembolsables o enganches en{" "}
              <strong>{country.currency}</strong> con protección PayPal y reglas locales (
              {legalCfg.taxLabel} {legalCfg.taxRatePercent}%).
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
              placeholder="Buscar por zona, piscina, SUV, habitaciones..."
              className="sl-input"
              style={{ paddingLeft: 36 }}
            />
          </div>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            aria-label="Ordenar propiedades y alquileres"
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
            Puedes cotizar fechas y enganches aquí; para confirmar el pago en Checkout tu
            registro requiere aprobación del administrador.
          </span>
        </div>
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
            const isSale = unit.category === "Venta de Casas";
            const isPaused = unit.status === "PAUSADO";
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
            const isReserveDisabled = isPaused || (!isSale && invalidRange);
            const isExpanded = Boolean(expandedDetails[unit.id]);

            const feeCategoryId = getCategoryFeeId(unit.category, unit.mode, unit.status);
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
                        {renderIcon(unit.category)}
                        {unit.category}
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
                          ? `Notaría local · Gracia ${legalCfg.graceHoursForBalance}h`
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
                            Saldo a escriturar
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
                        Desglose fiscal y cláusulas ({country.code})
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
                          <strong>Comisión ref.:</strong>{" "}
                          {formatCountryMoney(fb.platformCommissionUsd, country)} (
                          {fb.platformCommissionPercent}% · tope ${fb.capFeeUsd} USD)
                        </div>
                        <div>
                          <strong>{fb.taxLabel} estimado:</strong> {fb.taxRatePercent}% (
                          {formatCountryMoney(fb.estimatedTaxUsd, country)})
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
                    disabled={isReserveDisabled}
                    onClick={() => handleReserve(unit)}
                    className="sl-btn sl-btn-primary"
                    style={{ width: "100%" }}
                  >
                    <Wallet size={14} />
                    {isPaused
                      ? "Unidad pausada por Admin"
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
```
