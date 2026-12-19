### Mejoras y correcciones aplicadas a `src/components/RentalAndRealEstate.jsx`

1. **Bug corregido en `Venta de Casas` (`depositUsd` oculto pero sumado):** antes se ocultaba la fila de depósito en `Venta de Casas`, pero igual se sumaba silenciosamente al precio total. Ahora:
   - En **Venta de Casas**, muestra el precio total del inmueble y separa claramente la **Reserva con Enganche / Arras en PayPal** (con aviso de formalización notarial y plazo de gracia de `48h` desde `legalClausesByCountry.js`).
   - En **Alquileres**, calcula `tarifa × días/noches + depósito reembolsable` de forma transparente.
2. **Fechas dinámicas y ajuste automático:** reemplaza las fechas fijas `"2026-12-20"` por fechas dinámicas relativas a hoy (`+1` a `+4` días), bloquea fechas pasadas y ajusta automáticamente `Hasta` si el usuario mueve `Desde` hacia adelante.
3. **Respeto a moderación Admin (`status === "PAUSADO"`):** si el administrador pausa una unidad desde el panel Admin, el botón de reserva se deshabilita y se muestra su estado.
4. **Integración con `legalClausesByCountry.js` y sistema `sl-*`:** muestra impuesto local (`IVA`/`ITBMS`/`Sales Tax`), comisión con tope de categoría (`VEHICLE` / `REAL_ESTATE`), regla de arras y usa las clases `.sl-panel`, `.sl-card`, `.sl-grid-3`, `.sl-btn` y `.sl-alert-*` para total consistencia visual con `App.jsx`.
5. **Contadores en filtros y ordenamiento por precio:** cada pestaña muestra cuántas unidades tiene disponibles y permite ordenar por menor/mayor precio.

---

### `src/components/RentalAndRealEstate.jsx` actualizado

```jsx
import React, { useMemo, useState } from "react";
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
} from "lucide-react";
import { formatCountryMoney, getCategoryFeeId } from "../data/catalogData";
import { buildTransactionClauses, getLegalConfig } from "../data/legalClausesByCountry";

const SPECIAL_CATEGORIES = [
  "Todos",
  "Alquiler de Vehículos",
  "Casas de Playa",
  "Venta de Casas",
];

function formatDateInputOffset(daysFromToday) {
  const d = new Date();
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
  const [sortBy, setSortBy] = useState("DEFAULT"); // DEFAULT | PRICE_ASC | PRICE_DESC
  const [startDate, setStartDate] = useState(() => formatDateInputOffset(1));
  const [endDate, setEndDate] = useState(() => formatDateInputOffset(4));
  const [reservedId, setReservedId] = useState(null);

  const legalCfg = useMemo(() => getLegalConfig(country.code), [country.code]);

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
    const filtered =
      filterType === "Todos"
        ? specialUnits
        : specialUnits.filter((item) => item.category === filterType);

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
  }, [specialUnits, filterType, sortBy]);

  const { days: nightsOrDays, invalidRange } = useMemo(
    () => calcDaysBetween(startDate, endDate),
    [startDate, endDate]
  );

  function handleStartDateChange(nextStart) {
    setStartDate(nextStart);
    if (nextStart && endDate && nextStart >= endDate) {
      const next = new Date(`${nextStart}T00:00:00`);
      if (!Number.isNaN(next.getTime())) {
        next.setDate(next.getDate() + 1);
        const yyyy = next.getFullYear();
        const mm = String(next.getMonth() + 1).padStart(2, "0");
        const dd = String(next.getDate()).padStart(2, "0");
        setEndDate(`${yyyy}-${mm}-${dd}`);
      }
    }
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
            flexWrap: "wrap",
            alignItems: "center",
            gap: 10,
            background: "var(--surface-soft)",
            padding: "10px 12px",
            borderRadius: 14,
            border: "1px solid var(--line)",
            fontSize: 12,
          }}
        >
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

      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 10,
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

        <select
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value)}
          aria-label="Ordenar propiedades y alquileres"
          className="sl-select"
          style={{ width: "auto", minWidth: 190 }}
        >
          <option value="DEFAULT">Ordenar: Destacados</option>
          <option value="PRICE_ASC">Precio: Menor a mayor</option>
          <option value="PRICE_DESC">Precio: Mayor a menor</option>
        </select>
      </div>

      {units.length === 0 ? (
        <div
          className="sl-panel"
          style={{ textAlign: "center", padding: 32, color: "var(--muted)", fontSize: 13 }}
        >
          No hay unidades disponibles para el filtro <strong>{filterType}</strong>.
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
            const isReserved = reservedId === unit.id;
            const isReserveDisabled = isPaused || (!isSale && invalidRange);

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
                      <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                        <span style={{ color: "var(--muted)" }}>
                          Enganche / arras en app
                        </span>
                        <strong style={{ color: "var(--brand)" }}>
                          {formatCountryMoney(depositUsd, country)}
                        </strong>
                      </div>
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
                      <span>{isSale && depositUsd > 0 ? "A pagar hoy (Arras)" : "Total estimado"}</span>
                      <span style={{ color: "var(--brand)" }}>
                        {formatCountryMoney(payableUsd, country)}
                      </span>
                    </div>

                    <p style={{ margin: "2px 0 0", fontSize: 11, color: "var(--muted)" }}>
                      Regla de arras ante incumplimiento tras {legalCfg.graceHoursForBalance}h:{" "}
                      {split.platformFeePercent}% plataforma · {split.sellerCompensationPercent}%
                      vendedor · {split.disputeReservePercent}% disputa.
                    </p>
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
                    <div className="sl-alert sl-alert-ok" style={{ padding: "8px 10px", fontSize: 11.5 }}>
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
