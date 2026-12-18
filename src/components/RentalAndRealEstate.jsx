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
} from "lucide-react";
import { formatCountryMoney } from "../data/catalogData";

const SPECIAL_CATEGORIES = [
  "Todos",
  "Alquiler de Vehículos",
  "Casas de Playa",
  "Venta de Casas",
];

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
  country,
  listings,
  onPayPalReserve,
  onLogEvent,
  accessState = null,
}) {
  const [filterType, setFilterType] = useState("Todos");
  const [startDate, setStartDate] = useState("2026-12-20");
  const [endDate, setEndDate] = useState("2026-12-23");
  const [reservedId, setReservedId] = useState(null);

  const units = useMemo(() => {
    return (listings || []).filter((item) => {
      const isSpecial = SPECIAL_CATEGORIES.slice(1).includes(item.category);
      if (!isSpecial) return false;
      if (filterType === "Todos") return true;
      return item.category === filterType;
    });
  }, [listings, filterType]);

  const { days: nightsOrDays, invalidRange } = useMemo(
    () => calcDaysBetween(startDate, endDate),
    [startDate, endDate]
  );

  function handleReserve(item) {
    const isSale = item.category === "Venta de Casas";
    if (!isSale && invalidRange) return;

    const baseUsd = Number(item.basePriceUsd) || 0;
    const rentalSubtotalUsd = isSale ? baseUsd : baseUsd * nightsOrDays;
    const depositUsd = Number(item.depositUsd) || 0;
    const totalUsd = rentalSubtotalUsd + depositUsd;

    setReservedId(item.id);

    if (onLogEvent) {
      onLogEvent({
        type: "RESERVA_PAYPAL",
        countryCode: country.code,
        actor: country.paypalAccount,
        detail: `${isSale ? "Compra/reserva" : "Alquiler"} (${
          isSale ? "Venta" : `${nightsOrDays} día(s)/noche(s)`
        }) de "${item.title}" por ${formatCountryMoney(totalUsd, country)} vía PayPal.`,
      });
    }

    if (onPayPalReserve) {
      onPayPalReserve(item, totalUsd);
    }
  }

  function renderIcon(category) {
    if (category === "Alquiler de Vehículos") return <Car className="w-4 h-4" />;
    if (category === "Casas de Playa") return <Umbrella className="w-4 h-4" />;
    return <Home className="w-4 h-4" />;
  }

  return (
    <section className="space-y-6">
      <div className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 shadow-sm">
        <div className="space-y-1">
          <p className="text-xs font-bold uppercase tracking-wide text-blue-600">
            Alquiler y Bienes Raíces · {country.flag} {country.name} ({country.currency})
          </p>
          <h2 className="text-xl font-extrabold text-slate-900">
            Alquiler de Vehículos, Casas de Playa y Venta de Casas
          </h2>
          <p className="text-xs text-slate-600">
            Calcula estadías o días en {country.currency} y reserva con pago protegido mediante PayPal.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 bg-slate-50 p-3 rounded-xl border border-slate-200">
          <div className="flex items-center gap-1.5 text-xs">
            <Calendar className="w-4 h-4 text-slate-500" />
            <label className="font-semibold text-slate-700">Desde:</label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="px-2 py-1 rounded border border-slate-300 bg-white text-xs"
            />
          </div>
          <div className="flex items-center gap-1.5 text-xs">
            <label className="font-semibold text-slate-700">Hasta:</label>
            <input
              type="date"
              min={startDate || undefined}
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="px-2 py-1 rounded border border-slate-300 bg-white text-xs"
            />
          </div>
          <span className="px-2.5 py-1 rounded-full bg-blue-100 text-blue-800 text-xs font-bold">
            {nightsOrDays} {nightsOrDays === 1 ? "día/noche" : "días/noches"}
          </span>
        </div>
      </div>

      {invalidRange && (
        <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-amber-700 shrink-0" />
          <span>
            Selecciona una fecha &ldquo;Hasta&rdquo; posterior a &ldquo;Desde&rdquo; para calcular el alquiler exacto.
          </span>
        </div>
      )}

      {accessState && !accessState.can_buy && (
        <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-700 text-xs">
          Puedes cotizar fechas aquí; para confirmar el pago en Checkout tu registro requiere aprobación del administrador.
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {SPECIAL_CATEGORIES.map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setFilterType(cat)}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold transition ${
              filterType === cat
                ? "bg-slate-900 text-white"
                : "bg-white text-slate-700 border border-slate-200 hover:bg-slate-100"
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      {units.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-500">
          No hay unidades disponibles para el filtro <strong>{filterType}</strong>.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {units.map((unit) => {
            const isSale = unit.category === "Venta de Casas";
            const baseUsd = Number(unit.basePriceUsd) || 0;
            const subtotalUsd = isSale ? baseUsd : baseUsd * nightsOrDays;
            const depositUsd = Number(unit.depositUsd) || 0;
            const totalUsd = subtotalUsd + depositUsd;
            const isReserved = reservedId === unit.id;
            const isReserveDisabled = !isSale && invalidRange;

            return (
              <article
                key={unit.id}
                className="bg-white rounded-2xl border border-slate-200 overflow-hidden flex flex-col justify-between shadow-sm hover:shadow-md transition"
              >
                <div>
                  <div className="relative aspect-[16/10] bg-slate-100 overflow-hidden">
                    <img
                      src={unit.image}
                      alt={unit.title}
                      className="w-full h-full object-cover transition-transform duration-300 hover:scale-105"
                    />
                    <span className="absolute top-3 left-3 inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-900/85 text-white text-xs font-bold">
                      {renderIcon(unit.category)}
                      {unit.category}
                    </span>
                  </div>

                  <div className="p-4 space-y-2">
                    <div className="flex items-center gap-1.5 text-xs text-slate-500">
                      <MapPin className="w-3.5 h-3.5 text-blue-600" />
                      <span>
                        {unit.locationText || "Ubicación disponible"} · {country.name}
                      </span>
                    </div>
                    <h3 className="font-bold text-base text-slate-900">
                      {unit.title}
                    </h3>
                    <p className="text-xs text-slate-600">{unit.materialOrSpec}</p>
                  </div>
                </div>

                <div className="p-4 pt-3 border-t border-slate-100 space-y-3 bg-slate-50/50">
                  <div className="space-y-1 text-xs">
                    <div className="flex justify-between">
                      <span className="text-slate-500">
                        {isSale
                          ? "Precio de venta"
                          : `Tarifa (${nightsOrDays} × ${formatCountryMoney(
                              baseUsd,
                              country
                            )})`}
                      </span>
                      <span className="font-bold text-slate-900">
                        {formatCountryMoney(subtotalUsd, country)}
                      </span>
                    </div>
                    {!isSale && depositUsd > 0 && (
                      <div className="flex justify-between">
                        <span className="text-slate-500">Depósito reembolsable</span>
                        <span className="font-semibold text-slate-700">
                          {formatCountryMoney(depositUsd, country)}
                        </span>
                      </div>
                    )}
                    <div className="flex justify-between text-sm font-extrabold pt-1 border-t border-slate-200">
                      <span>Total estimado</span>
                      <span className="text-blue-700">
                        {formatCountryMoney(totalUsd, country)}
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={isReserveDisabled}
                    onClick={() => handleReserve(unit)}
                    className="w-full py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-bold text-xs flex items-center justify-center gap-2 transition"
                  >
                    <Wallet className="w-4 h-4" />
                    {isSale
                      ? "Continuar con PayPal"
                      : "Reservar y pagar con PayPal"}
                  </button>

                  {isReserved && (
                    <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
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
