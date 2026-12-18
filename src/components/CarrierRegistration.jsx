import React, { useEffect, useMemo, useState } from "react";
import {
  Truck,
  ShieldCheck,
  CheckCircle2,
  FileCheck2,
  MapPin,
  Clock,
  Lock,
} from "lucide-react";
import { formatCountryMoney } from "../data/catalogData";

const DEFAULT_ADMIN_EMAIL = "haroldocana@comptech.lat";

export default function CarrierRegistration({
  country,
  carriers,
  selectedCarrierId,
  onSelectCarrier,
  onRegisterCarrier,
  onLogEvent,
  apiUrl = "",
  currentUser = null,
  accessState = null,
}) {
  const [companyName, setCompanyName] = useState("");
  const [contactEmail, setContactEmail] = useState(currentUser?.email || "");
  const [serviceType, setServiceType] = useState(
    "Courier nacional y entrega puerta a puerta"
  );
  const [docNumber, setDocNumber] = useState("");
  const [coverage, setCoverage] = useState("");
  const [eta, setEta] = useState("24 a 48 horas");
  const [baseRateLocal, setBaseRateLocal] = useState("");
  const [acceptedReqs, setAcceptedReqs] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [successMsg, setSuccessMsg] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (currentUser?.email && !contactEmail) {
      setContactEmail(currentUser.email);
    }
  }, [currentUser?.email, contactEmail]);

  const countryCarriers = useMemo(
    () => carriers.filter((c) => c.countryCode === country.code),
    [carriers, country.code]
  );

  const canTransport = Boolean(accessState?.can_transport);

  async function handleSubmit(e) {
    e.preventDefault();
    setErrorMsg("");
    setSuccessMsg("");

    const parsedRate = parseFloat(baseRateLocal);
    const emailToUse = (contactEmail || currentUser?.email || "").trim().toLowerCase();

    if (!companyName.trim() || !docNumber.trim() || !coverage.trim()) {
      setErrorMsg(
        "Completa el nombre del transportista, el documento fiscal/identificación y la cobertura."
      );
      return;
    }
    if (!Number.isFinite(parsedRate) || parsedRate <= 0) {
      setErrorMsg(
        `Ingresa una tarifa base válida mayor a 0 en ${country.currency}.`
      );
      return;
    }
    if (!acceptedReqs) {
      setErrorMsg(
        `Debes confirmar que cumples con los requisitos de courier para ${country.name}.`
      );
      return;
    }

    const safeRate =
      Number.isFinite(Number(country.rate)) && Number(country.rate) > 0
        ? Number(country.rate)
        : 1;
    const rateUsd = parsedRate / safeRate;

    const newCarrier = {
      id: `car-${Date.now()}`,
      companyName: companyName.trim(),
      countryCode: country.code,
      serviceType: serviceType.trim(),
      coverage: coverage.trim(),
      eta: eta.trim() || "24 a 72 horas",
      baseRateUsd: rateUsd,
      docNumber: docNumber.trim(),
      status: "Pendiente de revisión",
    };

    setIsSubmitting(true);
    try {
      if (apiUrl && emailToUse) {
        const res = await fetch(`${apiUrl}/api/onboarding/apply`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            email: emailToUse,
            fullNameOrBusiness: companyName.trim(),
            roleType: "LOGISTICS_PROVIDER",
            countryCode: country.code,
            taxOrNationalId: docNumber.trim(),
            addressLine: coverage.trim(),
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          setErrorMsg(
            data.error || "No se pudo registrar el expediente de logística en el servidor."
          );
          return;
        }
      }

      onRegisterCarrier(newCarrier);
      onSelectCarrier(newCarrier.id);

      if (onLogEvent) {
        onLogEvent({
          type: "REGISTRO_COURIER",
          countryCode: country.code,
          actor: emailToUse || companyName.trim(),
          detail: `Registro de transportista "${newCarrier.companyName}" (${newCarrier.docNumber}) en ${country.name} con tarifa base ${formatCountryMoney(rateUsd, country)}.`,
        });
      }

      setCompanyName("");
      setDocNumber("");
      setCoverage("");
      setBaseRateLocal("");
      setAcceptedReqs(false);
      setSuccessMsg(
        `Transportista registrado para ${country.name}. Quedó bloqueado para operar hasta suscripción activa y aprobación de ${DEFAULT_ADMIN_EMAIL}.`
      );
    } catch (err) {
      setErrorMsg(`Error al enviar el registro: ${err.message}`);
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <section className="space-y-6">
      {/* ENCABEZADO DEL MÓDULO DE TRANSPORTE */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <p className="text-xs font-bold uppercase tracking-wide text-blue-600">
            Transporte y Couriers · {country.flag} {country.name} ({country.currency})
          </p>
          <h2 className="text-xl font-extrabold text-slate-900">
            Registro de Transportistas y Entrega de Paquetes por País
          </h2>
          <p className="text-xs text-slate-600">
            Inscribe couriers o repartidores locales con los requisitos oficiales de{" "}
            {country.name}. Ninguna empresa puede transportar sin validación y aprobación de{" "}
            <strong>{DEFAULT_ADMIN_EMAIL}</strong>.
          </p>
        </div>
        <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-blue-50 text-blue-800 text-xs font-bold border border-blue-200">
          <Truck className="w-4 h-4" />
          {countryCarriers.length} transportista(s) en {country.name}
        </div>
      </div>

      {accessState && !canTransport && (
        <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-950 text-xs flex items-start gap-2.5">
          <Lock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <div>
            <strong>Transporte bloqueado:</strong> tu cuenta aún no tiene permiso activo de
            logística (<code>can_transport</code>). Completa tu registro por país, suscripción
            de logística y espera la aprobación del administrador.
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* COLUMNA IZQUIERDA: REQUISITOS POR PAÍS + FORMULARIO DE REGISTRO */}
        <div className="lg:col-span-7 space-y-6">
          {/* REQUISITOS DEL PAÍS */}
          <div className="bg-amber-50/70 border border-amber-200 rounded-2xl p-5 space-y-3">
            <div className="flex items-center gap-2 text-amber-950 font-bold text-sm">
              <FileCheck2 className="w-4 h-4 text-amber-700" />
              Requisitos obligatorios para courier en {country.name} ({country.taxIdLabel})
            </div>
            <ul className="space-y-1.5 text-xs text-amber-900 list-disc pl-5">
              {(country.carrierRequirements || []).map((req, idx) => (
                <li key={idx}>{req}</li>
              ))}
            </ul>
          </div>

          {/* FORMULARIO DE REGISTRO */}
          <form
            onSubmit={handleSubmit}
            className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4"
          >
            <h3 className="font-extrabold text-base text-slate-900">
              Registrar nuevo transportista / courier ({country.name})
            </h3>

            {errorMsg && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium">
                {errorMsg}
              </div>
            )}

            {successMsg && (
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-medium flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{successMsg}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Nombre de empresa o transportista *
                </label>
                <input
                  type="text"
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  placeholder="Ej. Envíos Rápidos del Sur"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Correo de contacto / operación
                </label>
                <input
                  type="email"
                  value={contactEmail}
                  onChange={(e) => setContactEmail(e.target.value)}
                  placeholder="logistica@empresa.com"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {country.taxIdLabel} / Registro *
                </label>
                <input
                  type="text"
                  value={docNumber}
                  onChange={(e) => setDocNumber(e.target.value)}
                  placeholder={`Ej. ${country.taxIdLabel}-123456`}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Tipo de servicio de transporte
                </label>
                <select
                  value={serviceType}
                  onChange={(e) => setServiceType(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="Courier nacional y entrega puerta a puerta">
                    Courier nacional y entrega puerta a puerta
                  </option>
                  <option value="Mensajería urbana exprés">
                    Mensajería urbana exprés
                  </option>
                  <option value="Carga pesada y vehículos">
                    Carga pesada y vehículos
                  </option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Tiempo estimado de entrega
                </label>
                <input
                  type="text"
                  value={eta}
                  onChange={(e) => setEta(e.target.value)}
                  placeholder="Ej. 24 a 48 horas"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Cobertura geográfica en {country.name} *
                </label>
                <input
                  type="text"
                  value={coverage}
                  onChange={(e) => setCoverage(e.target.value)}
                  placeholder="Ej. Capital, zonas costeras y ciudades clave"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Tarifa base ({country.currency}) *
                </label>
                <input
                  type="number"
                  step="any"
                  value={baseRateLocal}
                  onChange={(e) => setBaseRateLocal(e.target.value)}
                  placeholder={`Monto en ${country.symbol}`}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
            </div>

            <label className="flex items-start gap-2.5 text-xs text-slate-700 pt-1 cursor-pointer">
              <input
                type="checkbox"
                checked={acceptedReqs}
                onChange={(e) => setAcceptedReqs(e.target.checked)}
                className="mt-0.5 rounded border-slate-300"
              />
              <span>
                Declaro que la información y documentación cumplen con las normativas
                y requisitos de transporte vigentes en <strong>{country.name}</strong>.
              </span>
            </label>

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full py-3 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white font-bold text-xs transition"
            >
              {isSubmitting ? "Enviando expediente..." : "Enviar registro de transportista"}
            </button>
          </form>
        </div>

        {/* COLUMNA DERECHA: COURIERS REGISTRADOS EN EL PAÍS */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-5 space-y-4 h-fit">
          <h3 className="font-extrabold text-base text-slate-900">
            Transportistas en {country.flag} {country.name}
          </h3>

          {countryCarriers.length === 0 ? (
            <p className="text-xs text-slate-500 py-6 text-center">
              Aún no hay couriers registrados para {country.name}. Puedes registrar el
              primero en el formulario.
            </p>
          ) : (
            <div className="space-y-3">
              {countryCarriers.map((car) => {
                const isSelected = selectedCarrierId === car.id;
                return (
                  <div
                    key={car.id}
                    className={`p-4 rounded-xl border transition space-y-2 ${
                      isSelected
                        ? "border-blue-600 bg-blue-50/40"
                        : "border-slate-200 bg-slate-50/50"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-bold text-sm text-slate-900">
                          {car.companyName}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {car.serviceType} · {car.docNumber}
                        </p>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                          car.status === "Aprobado"
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-amber-100 text-amber-800"
                        }`}
                      >
                        {car.status}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600">
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="w-3.5 h-3.5 text-slate-400" />
                        {car.coverage}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5 text-slate-400" />
                        {car.eta}
                      </span>
                    </div>

                    <div className="flex items-center justify-between pt-2 border-t border-slate-200/70">
                      <span className="text-xs font-extrabold text-slate-900">
                        Tarifa: {formatCountryMoney(car.baseRateUsd, country)}
                      </span>
                      <button
                        type="button"
                        onClick={() => onSelectCarrier(car.id)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                          isSelected
                            ? "bg-blue-600 text-white"
                            : "bg-slate-900 hover:bg-slate-800 text-white"
                        }`}
                      >
                        {isSelected ? "Seleccionado" : "Usar courier"}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-600 flex items-start gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            <span>
              Los transportistas en estado <strong>Pendiente de revisión</strong>{" "}
              pueden ser aprobados u observados desde el módulo de Administración.
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
