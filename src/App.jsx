import React, { useMemo, useState } from "react";
import {
  Search,
  Radio,
  Heart,
  ArrowLeft,
  Wallet,
  PlusCircle,
  UserPlus,
  Truck,
  Headphones,
  LayoutDashboard,
  Globe,
  ShieldCheck,
  CheckCircle2,
  Building2,
  Sparkles,
  Clock,
  Tag,
} from "lucide-react";
import {
  COUNTRIES,
  CATEGORIES,
  INITIAL_LISTINGS,
  INITIAL_CARRIERS,
  PLATFORM_POLICIES,
  formatCountryMoney,
} from "./data/catalogData";
import RentalAndRealEstate from "./components/RentalAndRealEstate";
import CarrierRegistration from "./components/CarrierRegistration";
import SupportAndLogs from "./components/SupportAndLogs";

export default function App() {
  const [countryCode, setCountryCode] = useState("GT");
  const [view, setView] = useState("marketplace");

  const [listings, setListings] = useState(INITIAL_LISTINGS);
  const [carriers, setCarriers] = useState(INITIAL_CARRIERS);
  const [selectedCarrierId, setSelectedCarrierId] = useState(INITIAL_CARRIERS[0].id);
  const [selectedItemId, setSelectedItemId] = useState(INITIAL_LISTINGS[0].id);

  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("Todos");
  const [watchlist, setWatchlist] = useState(["pub-1"]);

  // Estado de subasta en vivo
  const [maxBidInput, setMaxBidInput] = useState("");
  const [activeBidByItem, setActiveBidByItem] = useState({});
  const [captionsEnabled, setCaptionsEnabled] = useState(true);
  const [liveModal, setLiveModal] = useState(null);
  const [liveChatInput, setLiveChatInput] = useState("");
  const [liveChatMessages, setLiveChatMessages] = useState([
    { user: "andrea_latam", text: "¡Excelente lote y pago directo con PayPal!" },
    { user: "diego_r", text: "¿Disponible para envío con courier en el país?" },
  ]);

  // Registro y autenticación Workspace / Microsoft
  const [currentUser, setCurrentUser] = useState(null);
  const [regName, setRegName] = useState("");
  const [regEmail, setRegEmail] = useState("");
  const [regRole, setRegRole] = useState("Comprador y Vendedor");
  const [regPaypal, setRegPaypal] = useState("");
  const [regAddress, setRegAddress] = useState("");
  const [authMessage, setAuthMessage] = useState("");

  // Alta de publicación con validación
  const [newTitle, setNewTitle] = useState("");
  const [newCategory, setNewCategory] = useState("Ropa y Moda");
  const [newMode, setNewMode] = useState("Subasta / Live");
  const [newCondition, setNewCondition] = useState("Nuevo con etiquetas");
  const [newBrand, setNewBrand] = useState("");
  const [newSpec, setNewSpec] = useState("");
  const [newPriceLocal, setNewPriceLocal] = useState("");
  const [newShippingLocal, setNewShippingLocal] = useState("0");
  const [newPaypalAccount, setNewPaypalAccount] = useState("");
  const [publishError, setPublishError] = useState("");
  const [publishSuccess, setPublishSuccess] = useState("");

  // Checkout, políticas y pago PayPal
  const [checkoutAmountUsd, setCheckoutAmountUsd] = useState(null);
  const [acceptedPolicies, setAcceptedPolicies] = useState(false);
  const [checkoutError, setCheckoutError] = useState("");
  const [paymentSuccess, setPaymentSuccess] = useState(false);

  // Soporte y bitácoras
  const [tickets, setTickets] = useState([
    {
      id: "TCK-849201",
      email: "comprador@ejemplo.com",
      countryCode: "GT",
      countryName: "Guatemala",
      subject: "Consulta sobre envío courier y PayPal",
      referenceCode: "pub-2",
      message: "¿Cuál es el tiempo estimado de entrega con courier aprobado?",
      status: "Abierto",
      createdAt: "16/12/2026 09:30",
    },
  ]);

  const [logs, setLogs] = useState([
    {
      id: "log-1",
      timestamp: "16/12/2026 08:00",
      countryCode: "GT",
      type: "SISTEMA",
      actor: "SubastaLatam",
      detail: "Plataforma inicializada con cobertura regional y pagos PayPal.",
    },
    {
      id: "log-2",
      timestamp: "16/12/2026 08:15",
      countryCode: "MX",
      type: "REGISTRO_COURIER",
      actor: "Express Cargo & Envíos MX",
      detail: "Courier verificado para entregas en México.",
    },
  ]);

  const country = COUNTRIES[countryCode] || COUNTRIES.GT;

  function addLog({ type, countryCode: logCountry = country.code, actor, detail }) {
    const entry = {
      id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toLocaleString("es-419"),
      countryCode: logCountry,
      type,
      actor: actor || "Visitante",
      detail,
    };
    setLogs((prev) => [entry, ...prev]);
  }

  const selectedItem = useMemo(
    () => listings.find((item) => item.id === selectedItemId) || listings[0],
    [listings, selectedItemId]
  );

  const countryCarriers = useMemo(
    () => carriers.filter((c) => c.countryCode === country.code),
    [carriers, country.code]
  );

  const activeCarrier = useMemo(
    () =>
      countryCarriers.find((c) => c.id === selectedCarrierId) ||
      countryCarriers[0] || {
        id: "default-car",
        companyName: `Courier Estándar ${country.name}`,
        baseRateUsd: 10,
        eta: "24 a 72 horas",
      },
    [countryCarriers, selectedCarrierId, country.name]
  );

  const filteredListings = useMemo(() => {
    return listings.filter((item) => {
      const matchCat =
        selectedCategory === "Todos" || item.category === selectedCategory;
      const q = searchQuery.trim().toLowerCase();
      const matchSearch =
        !q ||
        item.title.toLowerCase().includes(q) ||
        item.brand.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q);
      return matchCat && matchSearch;
    });
  }, [listings, selectedCategory, searchQuery]);

  const currentBidUsd = activeBidByItem[selectedItem.id] || selectedItem.basePriceUsd;

  function toggleWatchlist(id) {
    setWatchlist((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  function handlePlaceBid(e) {
    e.preventDefault();
    const localVal = parseFloat(maxBidInput);
    if (!Number.isFinite(localVal) || localVal <= 0) return;
    const usdVal = localVal / country.rate;
    if (usdVal <= currentBidUsd) return;

    setActiveBidByItem((prev) => ({ ...prev, [selectedItem.id]: usdVal }));
    setMaxBidInput("");
    addLog({
      type: "PUJA",
      actor: currentUser?.email || `comprador_${country.code.toLowerCase()}`,
      detail: `Puja de ${formatCountryMoney(usdVal, country)} en "${selectedItem.title}".`,
    });
  }

  function handleSendLiveChat(e) {
    e.preventDefault();
    if (!liveChatInput.trim()) return;
    setLiveChatMessages((prev) => [
      ...prev,
      {
        user: currentUser?.name || `usuario_${country.code.toLowerCase()}`,
        text: liveChatInput.trim(),
      },
    ]);
    setLiveChatInput("");
  }

  function handleProviderLogin(providerName) {
    const email =
      providerName === "Google Workspace"
        ? `equipo@${country.code.toLowerCase()}.subastalatam.org`
        : `operador@${country.code.toLowerCase()}.onmicrosoft.com`;

    const userObj = {
      name: `Usuario ${providerName}`,
      email,
      provider: providerName,
      role: "Comprador y Vendedor",
      countryCode: country.code,
      paypalAccount: country.paypalAccount,
    };
    setCurrentUser(userObj);
    setAuthMessage(`Sesión iniciada mediante ${providerName} (${email}).`);
    addLog({
      type: "LOGIN_SSO",
      actor: email,
      detail: `Autenticación con ${providerName} en ${country.name}.`,
    });
  }

  function handleRegisterSubmit(e) {
    e.preventDefault();
    setAuthMessage("");
    if (!regName.trim() || !regEmail.trim() || !regPaypal.trim()) {
      setAuthMessage(
        "Completa nombre, correo electrónico y cuenta/correo de PayPal para registrarte."
      );
      return;
    }

    const registered = {
      name: regName.trim(),
      email: regEmail.trim(),
      provider: "Registro SubastaLatam",
      role: regRole,
      countryCode: country.code,
      paypalAccount: regPaypal.trim(),
      address: regAddress.trim() || country.shippingAddress,
    };

    setCurrentUser(registered);
    setAuthMessage(
      `Registro completado para ${registered.name} en ${country.name} (${country.currency}) con PayPal.`
    );
    addLog({
      type: "REGISTRO_USUARIO",
      actor: registered.email,
      detail: `Nuevo usuario (${registered.role}) registrado en ${country.name} con PayPal ${registered.paypalAccount}.`,
    });

    setRegName("");
    setRegEmail("");
    setRegPaypal("");
    setRegAddress("");
  }

  function handlePublishListing(e) {
    e.preventDefault();
    setPublishError("");
    setPublishSuccess("");

    const parsedPrice = parseFloat(newPriceLocal);
    const parsedShipping = parseFloat(newShippingLocal || "0");
    const paypalToUse = (newPaypalAccount || currentUser?.paypalAccount || "").trim();

    if (!newTitle.trim() || !newBrand.trim()) {
      setPublishError("Ingresa el título y la marca o responsable de la publicación.");
      return;
    }
    if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
      setPublishError(
        `Ingresa un precio o tarifa válida mayor a 0 en ${country.currency}.`
      );
      return;
    }
    if (!Number.isFinite(parsedShipping) || parsedShipping < 0) {
      setPublishError(`El costo de envío no puede ser negativo en ${country.currency}.`);
      return;
    }
    if (!paypalToUse || !paypalToUse.includes("@")) {
      setPublishError(
        "Ingresa un correo/cuenta de PayPal válido para recibir o gestionar pagos."
      );
      return;
    }

    const createdItem = {
      id: `pub-${Date.now()}`,
      title: newTitle.trim(),
      category: newCategory,
      mode: newMode,
      condition: newCondition,
      brand: newBrand.trim(),
      materialOrSpec: newSpec.trim() || `Publicado para ${country.name} (${country.currency})`,
      locationText: `Cobertura ${country.name}`,
      basePriceUsd: parsedPrice / country.rate,
      shippingUsd: parsedShipping / country.rate,
      depositUsd:
        newCategory === "Alquiler de Vehículos" || newCategory === "Casas de Playa"
          ? 120
          : 0,
      bidsCount: 0,
      timeLeft: newMode.includes("Subasta") ? "04:00" : "Disponible",
      status: newMode.includes("Live") ? "LIVE" : "DISPONIBLE",
      paypalAccount: paypalToUse,
      image:
        "https://images.unsplash.com/photo-1556742049-0cfed4f6a45d?auto=format&fit=crop&w=900&q=80",
    };

    setListings((prev) => [createdItem, ...prev]);
    setSelectedItemId(createdItem.id);
    setPublishSuccess(
      `Publicación "${createdItem.title}" validada y agregada para ${country.name} (${country.currency}).`
    );

    addLog({
      type: "ALTA_PUBLICACION",
      actor: currentUser?.email || paypalToUse,
      detail: `Alta de "${createdItem.title}" en categoría "${createdItem.category}" (${country.currency}) vía PayPal ${paypalToUse}.`,
    });

    setNewTitle("");
    setNewBrand("");
    setNewSpec("");
    setNewPriceLocal("");
    setNewShippingLocal("0");
    setNewPaypalAccount("");
  }

  function openCheckoutForItem(item, customUsdTotal = null) {
    setSelectedItemId(item.id);
    const fallbackTotal =
      (activeBidByItem[item.id] || item.basePriceUsd) +
      (item.shippingUsd || activeCarrier.baseRateUsd || 0);
    setCheckoutAmountUsd(customUsdTotal !== null ? customUsdTotal : fallbackTotal);
    setAcceptedPolicies(false);
    setCheckoutError("");
    setPaymentSuccess(false);
    setView("checkout");
  }

  function handleConfirmPayPalPayment(e) {
    e.preventDefault();
    setCheckoutError("");
    if (!acceptedPolicies) {
      setCheckoutError(
        "Debes aceptar las políticas de compra, subasta, envío y protección de SubastaLatam antes de pagar con PayPal."
      );
      return;
    }

    const totalUsd =
      checkoutAmountUsd !== null
        ? checkoutAmountUsd
        : currentBidUsd + (activeCarrier.baseRateUsd || 0);

    setPaymentSuccess(true);
    addLog({
      type: "PAGO_PAYPAL",
      actor: currentUser?.email || country.paypalAccount,
      detail: `Pago confirmado vía PayPal por ${formatCountryMoney(totalUsd, country)} en ${country.name} (${selectedItem.title}).`,
    });
  }

  function handleToggleListingStatus(id) {
    setListings((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        const nextStatus = item.status === "PAUSADO" ? "DISPONIBLE" : "PAUSADO";
        addLog({
          type: "ADMIN_LOTE",
          actor: "Administrador",
          detail: `Cambio de estado de "${item.title}" a ${nextStatus}.`,
        });
        return { ...item, status: nextStatus };
      })
    );
  }

  function handleToggleCarrierStatus(id) {
    setCarriers((prev) =>
      prev.map((car) => {
        if (car.id !== id) return car;
        const nextStatus = car.status === "Aprobado" ? "Observado" : "Aprobado";
        addLog({
          type: "ADMIN_COURIER",
          actor: "Administrador",
          detail: `Transportista "${car.companyName}" marcado como ${nextStatus}.`,
        });
        return { ...car, status: nextStatus };
      })
    );
  }

  const subtotalUsd = currentBidUsd;
  const shippingUsd =
    selectedItem.category === "Alquiler de Vehículos" ||
    selectedItem.category === "Casas de Playa" ||
    selectedItem.category === "Venta de Casas"
      ? 0
      : activeCarrier.baseRateUsd || selectedItem.shippingUsd || 0;
  const computedTotalUsd =
    checkoutAmountUsd !== null ? checkoutAmountUsd : subtotalUsd + shippingUsd;

  const navItems = [
    { id: "marketplace", label: "Marketplace", icon: null },
    { id: "live", label: "Live", icon: Radio, badge: "EN VIVO" },
    { id: "rentals", label: "Alquiler y Casas", icon: Building2 },
    { id: "publish", label: "Publicar", icon: PlusCircle },
    { id: "carriers", label: "Transporte", icon: Truck },
    { id: "support", label: "Soporte y Bitácoras", icon: Headphones },
    { id: "admin", label: "Admin", icon: LayoutDashboard },
  ];

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-100 via-slate-50 to-white text-slate-900 flex flex-col">
      {/* ENCABEZADO DE DOS NIVELES ESTILO MARKETPLACE MODERNO */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200 shadow-sm">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          <button
            onClick={() => setView("marketplace")}
            className="flex items-center gap-2.5 text-left group"
          >
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-blue-600 to-emerald-600 flex items-center justify-center text-white font-black shadow-sm">
              SL
            </div>
            <div>
              <span className="text-xl sm:text-2xl font-black tracking-tight text-slate-900">
                Subasta<span className="text-blue-600">Latam</span>
              </span>
              <span className="ml-2 hidden sm:inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200">
                <Globe className="w-3 h-3" />
                {country.currency}
              </span>
            </div>
          </button>

          <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
            <label className="flex items-center gap-2 text-xs font-semibold bg-slate-100 hover:bg-slate-200/70 px-3 py-2 rounded-xl border border-slate-200 transition">
              <span className="text-base leading-none">{country.flag}</span>
              <select
                value={countryCode}
                onChange={(e) => {
                  setCountryCode(e.target.value);
                  setCheckoutAmountUsd(null);
                  setPaymentSuccess(false);
                }}
                aria-label="Seleccionar país de Latinoamérica, Centroamérica, México o el Caribe"
                className="bg-transparent font-bold text-slate-800 focus:outline-none cursor-pointer"
              >
                {Object.values(COUNTRIES).map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.name} ({c.currency})
                  </option>
                ))}
              </select>
            </label>

            <button
              onClick={() => {
                setAuthMessage("");
                setView("auth");
              }}
              className="px-3.5 py-2 rounded-xl border border-slate-300 hover:bg-slate-50 text-xs font-bold text-slate-800 inline-flex items-center gap-1.5 transition"
            >
              <UserPlus className="w-3.5 h-3.5 text-slate-600" />
              <span>{currentUser ? currentUser.name.split(" ")[0] : "Registro / SSO"}</span>
            </button>

            <button
              onClick={() => openCheckoutForItem(selectedItem, null)}
              className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm transition"
            >
              <Wallet className="w-3.5 h-3.5" />
              <span>PayPal</span>
            </button>
          </div>
        </div>

        {/* BARRA DE NAVEGACIÓN SECUNDARIA */}
        <div className="border-t border-slate-100 bg-slate-50/80">
          <nav className="max-w-7xl mx-auto px-4 sm:px-6 py-2 flex items-center gap-1.5 sm:gap-2 overflow-x-auto">
            {navItems.map((tab) => {
              const Icon = tab.icon;
              const isActive = view === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => {
                    if (tab.id === "publish") {
                      setPublishError("");
                      setPublishSuccess("");
                    }
                    setView(tab.id);
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap inline-flex items-center gap-1.5 transition ${
                    isActive
                      ? tab.id === "live"
                        ? "bg-rose-600 text-white shadow-sm"
                        : "bg-slate-900 text-white shadow-sm"
                      : tab.id === "live"
                      ? "bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200"
                      : "text-slate-700 hover:bg-white hover:shadow-xs"
                  }`}
                >
                  {Icon && <Icon className="w-3.5 h-3.5 shrink-0" />}
                  <span>{tab.label}</span>
                  {tab.badge && !isActive && (
                    <span className="px-1.5 py-0.2 rounded bg-rose-600 text-white text-[10px] font-extrabold">
                      LIVE
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      {/* VISTA 1: INICIO MARKETPLACE */}
      {view === "marketplace" && (
        <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-8">
          {/* HERO PRINCIPAL */}
          <section className="rounded-3xl bg-gradient-to-br from-slate-900 via-blue-950 to-emerald-950 text-white p-6 sm:p-10 shadow-xl border border-slate-800/60">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
              <div className="lg:col-span-8 space-y-4">
                <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/10 border border-white/15 text-emerald-200 text-xs font-bold">
                  <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
                  <span>
                    {country.region} · {country.flag} {country.name} · Cobros en{" "}
                    {country.currency} con PayPal
                  </span>
                </div>

                <h1 className="text-3xl sm:text-5xl font-black tracking-tight leading-tight">
                  Subastas en Vivo, Vehículos, Moda, Alquileres y Casas en{" "}
                  <span className="text-emerald-400">{country.name}</span>
                </h1>

                <p className="text-slate-300 text-sm sm:text-base max-w-2xl leading-relaxed">
                  Compra, puja en tiempo real, alquila vehículos o casas de playa y
                  gestiona envíos con couriers locales en{" "}
                  <strong className="text-white">
                    {country.symbol} ({country.currency})
                  </strong>{" "}
                  con respaldo y pagos mediante PayPal.
                </p>

                <div className="flex flex-wrap items-center gap-3 pt-2">
                  <button
                    onClick={() => setView("live")}
                    className="px-6 py-3.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-extrabold text-sm inline-flex items-center gap-2 shadow-lg shadow-rose-950/40 transition"
                  >
                    <Radio className="w-4 h-4 animate-pulse" />
                    Entrar a Live ({country.code})
                  </button>
                  <button
                    onClick={() => setView("rentals")}
                    className="px-5 py-3.5 rounded-xl bg-white text-slate-900 hover:bg-slate-100 font-bold text-sm inline-flex items-center gap-2 transition"
                  >
                    <Building2 className="w-4 h-4 text-blue-600" />
                    Alquiler y Casas
                  </button>
                  <button
                    onClick={() => {
                      setPublishError("");
                      setPublishSuccess("");
                      setView("publish");
                    }}
                    className="px-5 py-3.5 rounded-xl bg-white/10 hover:bg-white/20 text-white font-semibold text-sm border border-white/15 transition"
                  >
                    Publicar lote
                  </button>
                </div>
              </div>

              <div className="lg:col-span-4 grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-1 gap-3">
                <div className="rounded-2xl bg-white/10 border border-white/10 p-4 backdrop-blur-xs">
                  <p className="text-xs text-slate-300">Moneda local activa</p>
                  <p className="text-xl font-black text-white mt-0.5">
                    {country.symbol} · {country.currency}
                  </p>
                  <p className="text-[11px] text-emerald-300 mt-1">
                    Conversión automática por país
                  </p>
                </div>
                <div className="rounded-2xl bg-white/10 border border-white/10 p-4 backdrop-blur-xs">
                  <p className="text-xs text-slate-300">Método de pago</p>
                  <p className="text-xl font-black text-blue-300 mt-0.5">PayPal</p>
                  <p className="text-[11px] text-slate-300 mt-1">
                    Protección al comprador y políticas
                  </p>
                </div>
                <div className="rounded-2xl bg-white/10 border border-white/10 p-4 backdrop-blur-xs">
                  <p className="text-xs text-slate-300">Logística regional</p>
                  <p className="text-xl font-black text-amber-300 mt-0.5">
                    Couriers {country.code}
                  </p>
                  <p className="text-[11px] text-slate-300 mt-1">
                    Requisitos verificados por país
                  </p>
                </div>
              </div>
            </div>
          </section>

          {/* BUSCADOR Y FILTROS DE CATEGORÍA */}
          <section className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200/90 shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={`Buscar vehículos, ropa, servicios, casas o subastas en ${country.name} (${country.currency})...`}
                  className="w-full pl-11 pr-4 py-3 rounded-xl border border-slate-300 text-sm bg-slate-50/50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 transition"
                />
              </div>
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  className="px-4 py-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-bold text-slate-700"
                >
                  Limpiar
                </button>
              )}
            </div>

            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              {CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  onClick={() => setSelectedCategory(cat)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition ${
                    selectedCategory === cat
                      ? "bg-blue-600 text-white shadow-xs"
                      : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </section>

          {/* CATÁLOGO DE PUBLICACIONES */}
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900">
                  Publicaciones en {country.flag} {country.name}
                </h2>
                <p className="text-xs text-slate-500">
                  Mostrando {filteredListings.length} resultado(s) · Precios en{" "}
                  <strong>{country.currency}</strong>
                </p>
              </div>
            </div>

            {filteredListings.length === 0 ? (
              <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-3">
                <p className="font-bold text-slate-800">
                  No encontramos publicaciones con ese filtro.
                </p>
                <button
                  onClick={() => {
                    setSearchQuery("");
                    setSelectedCategory("Todos");
                  }}
                  className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-bold"
                >
                  Ver todas las publicaciones
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {filteredListings.map((item) => {
                  const bidUsd = activeBidByItem[item.id] || item.basePriceUsd;
                  const isWatched = watchlist.includes(item.id);
                  return (
                    <article
                      key={item.id}
                      className="bg-white rounded-2xl border border-slate-200/90 overflow-hidden flex flex-col justify-between shadow-xs hover:shadow-lg hover:-translate-y-0.5 transition duration-200"
                    >
                      <div>
                        <div className="relative h-52 bg-slate-100 overflow-hidden">
                          <img
                            src={item.image}
                            alt={item.title}
                            className="w-full h-full object-cover"
                          />
                          <div className="absolute top-3 left-3 flex items-center gap-1.5">
                            <span className="px-2.5 py-1 rounded-lg bg-slate-900/85 text-white text-[11px] font-bold backdrop-blur-xs">
                              {item.mode}
                            </span>
                            <span
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold ${
                                item.status === "LIVE"
                                  ? "bg-rose-600 text-white"
                                  : "bg-emerald-600 text-white"
                              }`}
                            >
                              {item.status}
                            </span>
                          </div>

                          <button
                            onClick={() => toggleWatchlist(item.id)}
                            aria-label="Guardar en seguimiento"
                            className="absolute top-3 right-3 p-2 rounded-full bg-white/95 hover:bg-white text-slate-700 shadow-sm transition"
                          >
                            <Heart
                              className={`w-4 h-4 ${
                                isWatched ? "fill-rose-500 text-rose-500" : ""
                              }`}
                            />
                          </button>
                        </div>

                        <div className="p-5 space-y-2">
                          <div className="flex items-center justify-between gap-2 text-[11px] font-bold text-blue-600 uppercase tracking-wide">
                            <span className="inline-flex items-center gap-1">
                              <Tag className="w-3 h-3" />
                              {item.category}
                            </span>
                            <span className="text-slate-400">{country.code}</span>
                          </div>

                          <h3 className="font-extrabold text-base text-slate-900 leading-snug line-clamp-2">
                            {item.title}
                          </h3>

                          <p className="text-xs text-slate-600 line-clamp-2">
                            {item.materialOrSpec}
                          </p>

                          <div className="flex items-center gap-2 text-[11px] text-slate-500 pt-1">
                            <Clock className="w-3.5 h-3.5 text-slate-400" />
                            <span>{item.timeLeft}</span>
                            <span>·</span>
                            <span>{item.brand}</span>
                          </div>
                        </div>
                      </div>

                      <div className="px-5 pb-5 pt-3 border-t border-slate-100 bg-slate-50/60 space-y-3.5">
                        <div>
                          <p className="text-[11px] font-medium text-slate-500">
                            {item.unitLabel
                              ? `Tarifa por ${item.unitLabel}`
                              : "Precio / Puja actual"}
                          </p>
                          <p className="text-lg font-black text-slate-900">
                            {formatCountryMoney(bidUsd, country)}
                          </p>
                        </div>

                        <div className="grid grid-cols-3 gap-2">
                          <button
                            onClick={() => {
                              setSelectedItemId(item.id);
                              setView("item");
                            }}
                            className="py-2 px-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition"
                          >
                            Ver lote
                          </button>
                          <button
                            onClick={() => {
                              setSelectedItemId(item.id);
                              setView("live");
                            }}
                            className="py-2 px-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition"
                          >
                            Live
                          </button>
                          <button
                            onClick={() => openCheckoutForItem(item, null)}
                            className="py-2 px-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition"
                          >
                            PayPal
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </main>
      )}

      {/* VISTA 2: DETALLE DE PUBLICACIÓN / LOTE */}
      {view === "item" && (
        <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-6 space-y-6">
          <button
            onClick={() => setView("marketplace")}
            className="inline-flex items-center gap-2 text-sm font-bold text-slate-700 hover:text-slate-900"
          >
            <ArrowLeft className="w-4 h-4" />
            Volver al Marketplace
          </button>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-8 bg-white p-6 sm:p-8 rounded-3xl border border-slate-200 shadow-xs">
            <div className="rounded-2xl overflow-hidden bg-slate-100 h-80 md:h-[420px]">
              <img
                src={selectedItem.image}
                alt={selectedItem.title}
                className="w-full h-full object-cover"
              />
            </div>

            <div className="space-y-5 flex flex-col justify-between">
              <div className="space-y-4">
                <span className="inline-block px-3 py-1 rounded-full bg-blue-50 text-blue-700 text-xs font-bold border border-blue-200">
                  {selectedItem.category} · {selectedItem.mode} · {country.name}
                </span>
                <h1 className="text-2xl sm:text-3xl font-black text-slate-900 leading-tight">
                  {selectedItem.title}
                </h1>
                <p className="text-sm text-slate-600">{selectedItem.materialOrSpec}</p>

                <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200">
                  <p className="text-xs text-slate-500">
                    Valor actual en {country.currency}
                  </p>
                  <p className="text-2xl font-black text-slate-900">
                    {formatCountryMoney(currentBidUsd, country)}
                  </p>
                </div>

                <dl className="grid grid-cols-2 gap-3 text-xs border-y border-slate-100 py-4">
                  <div>
                    <dt className="text-slate-500">Condición</dt>
                    <dd className="font-bold text-slate-900 mt-0.5">
                      {selectedItem.condition}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Marca / Responsable</dt>
                    <dd className="font-bold text-slate-900 mt-0.5">
                      {selectedItem.brand}
                    </dd>
                  </div>
                </dl>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  onClick={() => setView("live")}
                  className="py-3.5 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs transition"
                >
                  Entrar a SubastaLatam Live
                </button>
                <button
                  onClick={() => openCheckoutForItem(selectedItem, null)}
                  className="py-3.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs transition"
                >
                  Pagar con PayPal en {country.currency}
                </button>
              </div>
            </div>
          </div>
        </main>
      )}

      {/* VISTA 3: SUBASTALATAM LIVE */}
      {view === "live" && (
        <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
          <aside className="lg:col-span-3 bg-white rounded-2xl border border-slate-200 p-5 space-y-4 h-fit shadow-xs">
            <p className="text-xs font-extrabold text-rose-600 uppercase">
              SubastaLatam Live · {country.flag} {country.name}
            </p>
            <h2 className="text-lg font-extrabold text-slate-900">
              @{country.hostName}
            </h2>
            <p className="text-xs text-slate-600">{country.eventTitle}</p>
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1">
              <p className="font-bold text-slate-800">Moneda: {country.currency}</p>
              <p className="text-slate-600 break-all">
                PayPal: {country.paypalAccount}
              </p>
            </div>
            <button
              onClick={() => setView("marketplace")}
              className="w-full py-2.5 rounded-xl border border-slate-300 hover:bg-slate-50 text-xs font-bold text-slate-800"
            >
              Volver al Marketplace
            </button>
          </aside>

          <section className="lg:col-span-5 bg-slate-950 text-white rounded-3xl overflow-hidden flex flex-col justify-between relative min-h-[540px] shadow-md">
            <img
              src={selectedItem.image}
              alt={selectedItem.title}
              className="w-full h-64 object-cover opacity-85"
            />
            <div className="p-5 space-y-3.5 flex-1 flex flex-col justify-between bg-slate-950">
              <div className="space-y-2">
                <div className="flex justify-between items-center text-xs">
                  <span className="px-2.5 py-1 rounded-lg bg-rose-600 font-bold">
                    {selectedItem.timeLeft}
                  </span>
                  <span className="font-extrabold text-sm text-emerald-400">
                    {formatCountryMoney(currentBidUsd, country)}
                  </span>
                </div>
                <h1 className="text-sm font-bold leading-snug">
                  {selectedItem.title}
                </h1>
                {captionsEnabled && (
                  <p className="text-xs bg-white/10 rounded-xl p-2.5 text-amber-200">
                    Subtítulos: Subasta activa en {country.currency} con pago PayPal.
                  </p>
                )}
              </div>

              <form onSubmit={handlePlaceBid} className="flex gap-2">
                <input
                  type="number"
                  step="any"
                  value={maxBidInput}
                  onChange={(e) => setMaxBidInput(e.target.value)}
                  placeholder={`Puja máxima en ${country.currency}`}
                  className="flex-1 px-3.5 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-white text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
                <button
                  type="submit"
                  className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-xs transition"
                >
                  Pujar
                </button>
              </form>

              <div className="grid grid-cols-4 gap-2 pt-2 border-t border-white/10 text-xs font-semibold">
                <button
                  onClick={() => setLiveModal("items")}
                  className="py-2 rounded-xl bg-white/10 hover:bg-white/15"
                >
                  Lotes
                </button>
                <button
                  onClick={() => setLiveModal("wallet")}
                  className="py-2 rounded-xl bg-white/10 hover:bg-white/15"
                >
                  PayPal
                </button>
                <button
                  onClick={() => setCaptionsEnabled((v) => !v)}
                  className={`py-2 rounded-xl ${
                    captionsEnabled ? "bg-blue-600" : "bg-white/10"
                  }`}
                >
                  Subs
                </button>
                <button
                  onClick={() => setLiveModal("more")}
                  className="py-2 rounded-xl bg-white/10 hover:bg-white/15"
                >
                  Más
                </button>
              </div>
            </div>

            {liveModal && (
              <div className="absolute inset-0 bg-slate-950/95 p-5 flex flex-col justify-between z-20">
                <div className="space-y-3 overflow-y-auto">
                  <h3 className="font-bold text-sm border-b border-white/10 pb-2">
                    {liveModal === "items" && `Lotes en ${country.name}`}
                    {liveModal === "wallet" && `PayPal · ${country.currency}`}
                    {liveModal === "more" && "Opciones de sala"}
                  </h3>
                  {liveModal === "items" &&
                    listings.map((it) => (
                      <button
                        key={it.id}
                        onClick={() => {
                          setSelectedItemId(it.id);
                          setLiveModal(null);
                        }}
                        className="w-full text-left p-2.5 rounded-xl bg-white/5 hover:bg-white/10 text-xs font-semibold"
                      >
                        {it.title} —{" "}
                        {formatCountryMoney(
                          activeBidByItem[it.id] || it.basePriceUsd,
                          country
                        )}
                      </button>
                    ))}
                  {liveModal === "wallet" && (
                    <div className="space-y-3 text-xs">
                      <p>Cuenta PayPal: {country.paypalAccount}</p>
                      <button
                        onClick={() => {
                          setLiveModal(null);
                          openCheckoutForItem(selectedItem, null);
                        }}
                        className="w-full py-2.5 rounded-xl bg-blue-600 font-bold"
                      >
                        Ir a Checkout PayPal
                      </button>
                    </div>
                  )}
                  {liveModal === "more" && (
                    <p className="text-xs text-slate-300">
                      Transmisión local configurada para {country.name} ({country.currency}).
                    </p>
                  )}
                </div>
                <button
                  onClick={() => setLiveModal(null)}
                  className="w-full py-2 rounded-xl border border-white/15 text-xs font-bold mt-3"
                >
                  Cerrar
                </button>
              </div>
            )}
          </section>

          <aside className="lg:col-span-4 bg-white rounded-2xl border border-slate-200 p-5 flex flex-col justify-between shadow-xs">
            <div className="space-y-3">
              <h2 className="font-bold text-sm border-b border-slate-100 pb-2.5">
                Chat en vivo ({country.name})
              </h2>
              <div className="space-y-2 max-h-80 overflow-y-auto">
                {liveChatMessages.map((m, idx) => (
                  <div
                    key={idx}
                    className="p-2.5 rounded-xl bg-slate-50 border border-slate-100 text-xs"
                  >
                    <span className="font-bold text-slate-900">{m.user}: </span>
                    <span className="text-slate-700">{m.text}</span>
                  </div>
                ))}
              </div>
            </div>

            <form
              onSubmit={handleSendLiveChat}
              className="flex gap-2 pt-3 border-t border-slate-100"
            >
              <input
                type="text"
                value={liveChatInput}
                onChange={(e) => setLiveChatInput(e.target.value)}
                placeholder="Escribe un mensaje..."
                className="flex-1 px-3 py-2 rounded-xl border border-slate-300 text-xs"
              />
              <button
                type="submit"
                className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold"
              >
                Enviar
              </button>
            </form>
          </aside>
        </main>
      )}

      {/* VISTA 4: ALQUILER DE VEHÍCULOS, CASAS DE PLAYA Y VENTA DE CASAS */}
      {view === "rentals" && (
        <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6">
          <RentalAndRealEstate
            country={country}
            listings={listings}
            onPayPalReserve={(unit, totalUsd) => openCheckoutForItem(unit, totalUsd)}
            onLogEvent={addLog}
          />
        </main>
      )}

      {/* VISTA 5: ALTA DE PRODUCTO / SERVICIO / ALQUILER CON VALIDACIÓN */}
      {view === "publish" && (
        <main className="flex-1 max-w-3xl w-full mx-auto px-4 sm:px-6 py-6">
          <form
            onSubmit={handlePublishListing}
            className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-8 space-y-4 shadow-xs"
          >
            <div>
              <p className="text-xs font-bold uppercase text-emerald-600">
                Alta y Validación · {country.flag} {country.name} ({country.currency})
              </p>
              <h1 className="text-xl sm:text-2xl font-black text-slate-900">
                Agregar publicación (Subasta, Live, Venta, Alquiler o Servicio)
              </h1>
            </div>

            {publishError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium">
                {publishError}
              </div>
            )}

            {publishSuccess && (
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-medium flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{publishSuccess}</span>
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Título de la publicación *
              </label>
              <input
                type="text"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Ej. Camioneta 4x4, Vestido de diseñador, Casa de playa o Servicio"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Categoría
                </label>
                <select
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-xs bg-white"
                >
                  {CATEGORIES.filter((c) => c !== "Todos").map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Modalidad
                </label>
                <select
                  value={newMode}
                  onChange={(e) => setNewMode(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-xs bg-white"
                >
                  <option value="Subasta / Live">Subasta / Live</option>
                  <option value="Venta directa">Venta directa</option>
                  <option value="Alquiler">Alquiler</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Condición
                </label>
                <input
                  type="text"
                  value={newCondition}
                  onChange={(e) => setNewCondition(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Marca o vendedor *
                </label>
                <input
                  type="text"
                  value={newBrand}
                  onChange={(e) => setNewBrand(e.target.value)}
                  placeholder="Ej. Marca o nombre de tienda"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Especificaciones / detalles
                </label>
                <input
                  type="text"
                  value={newSpec}
                  onChange={(e) => setNewSpec(e.target.value)}
                  placeholder="Ej. Talla, año, habitaciones, cobertura..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Precio / tarifa ({country.currency}) *
                </label>
                <input
                  type="number"
                  step="any"
                  value={newPriceLocal}
                  onChange={(e) => setNewPriceLocal(e.target.value)}
                  placeholder={`Monto en ${country.symbol}`}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-xs"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Envío base ({country.currency})
                </label>
                <input
                  type="number"
                  step="any"
                  value={newShippingLocal}
                  onChange={(e) => setNewShippingLocal(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-xs"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Correo PayPal *
                </label>
                <input
                  type="email"
                  value={newPaypalAccount}
                  onChange={(e) => setNewPaypalAccount(e.target.value)}
                  placeholder={country.paypalAccount}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-xs"
                />
              </div>
            </div>

            <button
              type="submit"
              className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs transition"
            >
              Validar y publicar en {country.name}
            </button>
          </form>
        </main>
      )}

      {/* VISTA 6: REGISTRO + LOGIN GOOGLE WORKSPACE Y MICROSOFT */}
      {view === "auth" && (
        <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 py-6 grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4 h-fit shadow-xs">
            <h1 className="text-lg font-extrabold text-slate-900">
              Acceso corporativo y de cuenta
            </h1>
            <p className="text-xs text-slate-600">
              Conecta tu identidad para operar en {country.name} ({country.currency}).
            </p>

            {authMessage && (
              <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 text-blue-900 text-xs font-medium">
                {authMessage}
              </div>
            )}

            <button
              type="button"
              onClick={() => handleProviderLogin("Google Workspace")}
              className="w-full py-2.5 px-4 rounded-xl border border-slate-300 hover:bg-slate-50 text-xs font-bold text-slate-900 transition"
            >
              Continuar con Google Workspace
            </button>

            <button
              type="button"
              onClick={() => handleProviderLogin("Microsoft")}
              className="w-full py-2.5 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-xs font-bold text-white transition"
            >
              Continuar con Microsoft
            </button>

            {currentUser && (
              <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 space-y-1">
                <p className="font-bold">Sesión activa: {currentUser.name}</p>
                <p>Correo: {currentUser.email}</p>
                <p>PayPal: {currentUser.paypalAccount}</p>
              </div>
            )}
          </div>

          <form
            onSubmit={handleRegisterSubmit}
            className="bg-white rounded-2xl border border-slate-200 p-6 space-y-3 shadow-xs"
          >
            <h2 className="text-lg font-extrabold text-slate-900">
              Formulario de registro ({country.name})
            </h2>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Nombre completo *
              </label>
              <input
                type="text"
                value={regName}
                onChange={(e) => setRegName(e.target.value)}
                placeholder="Tu nombre o razón social"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Correo electrónico (Workspace, Microsoft o personal) *
              </label>
              <input
                type="email"
                value={regEmail}
                onChange={(e) => setRegEmail(e.target.value)}
                placeholder="nombre@dominio.com"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Perfil en SubastaLatam
              </label>
              <select
                value={regRole}
                onChange={(e) => setRegRole(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
              >
                <option value="Comprador y Vendedor">Comprador y Vendedor</option>
                <option value="Comprador">Comprador</option>
                <option value="Vendedor / Anfitrión">Vendedor / Anfitrión</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Cuenta / correo PayPal ({country.currency}) *
              </label>
              <input
                type="email"
                value={regPaypal}
                onChange={(e) => setRegPaypal(e.target.value)}
                placeholder="tu-cuenta@paypal.com"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Dirección de entrega en {country.name}
              </label>
              <input
                type="text"
                value={regAddress}
                onChange={(e) => setRegAddress(e.target.value)}
                placeholder={country.shippingAddress}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
              />
            </div>

            <button
              type="submit"
              className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs transition"
            >
              Completar registro
            </button>
          </form>
        </main>
      )}

      {/* VISTA 7: TRANSPORTE DE PAQUETES Y REGISTRO DE COURIERS */}
      {view === "carriers" && (
        <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6">
          <CarrierRegistration
            country={country}
            carriers={carriers}
            selectedCarrierId={selectedCarrierId}
            onSelectCarrier={setSelectedCarrierId}
            onRegisterCarrier={(newCar) => setCarriers((prev) => [newCar, ...prev])}
            onLogEvent={addLog}
          />
        </main>
      )}

      {/* VISTA 8: SOPORTE (CHAT Y CORREO) Y REVISIÓN DE BITÁCORAS */}
      {view === "support" && (
        <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6">
          <SupportAndLogs
            country={country}
            logs={logs}
            onLogEvent={addLog}
            tickets={tickets}
            onCreateTicket={(newTck) => setTickets((prev) => [newTck, ...prev])}
          />
        </main>
      )}

      {/* VISTA 9: MÓDULO DE ADMINISTRACIÓN */}
      {view === "admin" && (
        <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 space-y-6">
          <div className="bg-white rounded-2xl border border-slate-200 p-6 flex flex-wrap items-center justify-between gap-4 shadow-xs">
            <div>
              <p className="text-xs font-bold uppercase text-blue-600">
                Control y Moderación · {country.flag} {country.name}
              </p>
              <h1 className="text-xl font-extrabold text-slate-900">
                Módulo de Administración de SubastaLatam
              </h1>
            </div>
            <div className="flex flex-wrap gap-2.5 text-xs font-bold">
              <span className="px-3.5 py-1.5 rounded-xl bg-slate-100">
                Publicaciones: {listings.length}
              </span>
              <span className="px-3.5 py-1.5 rounded-xl bg-slate-100">
                Couriers: {carriers.length}
              </span>
              <span className="px-3.5 py-1.5 rounded-xl bg-slate-100">
                Eventos en bitácora: {logs.length}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3 shadow-xs">
              <h2 className="font-bold text-sm text-slate-900">
                Moderación de lotes, alquileres y servicios
              </h2>
              {listings.map((item) => (
                <div
                  key={item.id}
                  className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-3 text-xs"
                >
                  <div>
                    <p className="font-bold text-slate-900 line-clamp-1">
                      {item.title}
                    </p>
                    <p className="text-slate-500">
                      {item.category} · {formatCountryMoney(item.basePriceUsd, country)} ·{" "}
                      <strong>{item.status}</strong>
                    </p>
                  </div>
                  <button
                    onClick={() => handleToggleListingStatus(item.id)}
                    className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-bold shrink-0"
                  >
                    {item.status === "PAUSADO" ? "Activar" : "Pausar"}
                  </button>
                </div>
              ))}
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3 shadow-xs">
              <h2 className="font-bold text-sm text-slate-900">
                Verificación de transportistas / couriers
              </h2>
              {carriers.map((car) => (
                <div
                  key={car.id}
                  className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-3 text-xs"
                >
                  <div>
                    <p className="font-bold text-slate-900">
                      {car.companyName} ({car.countryCode})
                    </p>
                    <p className="text-slate-500">
                      {car.docNumber} · Estado: <strong>{car.status}</strong>
                    </p>
                  </div>
                  <button
                    onClick={() => handleToggleCarrierStatus(car.id)}
                    className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold shrink-0"
                  >
                    {car.status === "Aprobado" ? "Observar" : "Aprobar"}
                  </button>
                </div>
              ))}
            </div>
          </div>
        </main>
      )}

      {/* VISTA 10: CHECKOUT PAYPAL Y POLÍTICAS ESTILO EBAY */}
      {view === "checkout" && (
        <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 py-6 space-y-6">
          <button
            onClick={() => setView("marketplace")}
            className="inline-flex items-center gap-2 text-sm font-bold text-slate-700 hover:text-slate-900"
          >
            <ArrowLeft className="w-4 h-4" />
            Volver al Marketplace de {country.name}
          </button>

          <form
            onSubmit={handleConfirmPayPalPayment}
            className="grid grid-cols-1 lg:grid-cols-12 gap-6"
          >
            <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 p-6 space-y-5 shadow-xs">
              <h1 className="text-xl font-black text-slate-900">
                Formato de Pago con PayPal · {country.flag} {country.name} (
                {country.currency})
              </h1>

              <div className="p-4 rounded-xl border-2 border-blue-600 bg-blue-50/40 space-y-1 text-xs">
                <p className="font-bold text-sm text-blue-950">PayPal</p>
                <p className="text-slate-700">
                  Cuenta asociada:{" "}
                  <strong>{currentUser?.paypalAccount || country.paypalAccount}</strong>
                </p>
                <p className="text-slate-600">
                  Destino de entrega: {currentUser?.address || country.shippingAddress}
                </p>
              </div>

              {countryCarriers.length > 0 && (
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Transportista / Courier en {country.name}
                  </label>
                  <select
                    value={activeCarrier.id}
                    onChange={(e) => setSelectedCarrierId(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-xs bg-white"
                  >
                    {countryCarriers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.companyName} ({c.eta}) —{" "}
                        {formatCountryMoney(c.baseRateUsd, country)}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="space-y-2.5 pt-2 border-t border-slate-100">
                <h2 className="font-bold text-sm text-slate-900 flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-emerald-600" />
                  Políticas de SubastaLatam
                </h2>
                {PLATFORM_POLICIES.map((pol) => (
                  <div
                    key={pol.id}
                    className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-0.5"
                  >
                    <p className="font-bold text-slate-900">{pol.title}</p>
                    <p className="text-slate-600">{pol.summary}</p>
                  </div>
                ))}

                <label className="flex items-start gap-2.5 pt-2 text-xs text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={acceptedPolicies}
                    onChange={(e) => setAcceptedPolicies(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300"
                  />
                  <span>
                    Acepto la Garantía de Compra, las reglas de subasta/alquiler y las
                    políticas de envío y devolución de SubastaLatam.
                  </span>
                </label>
              </div>
            </div>

            <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-6 space-y-4 h-fit shadow-xs">
              <h2 className="font-bold text-base text-slate-900">
                Resumen de pago ({country.currency})
              </h2>
              <p className="text-xs font-semibold text-slate-700">
                {selectedItem.title}
              </p>

              <div className="space-y-2 text-xs border-t border-slate-100 pt-3">
                <div className="flex justify-between">
                  <span className="text-slate-500">Monto base / reserva</span>
                  <span className="font-bold">
                    {formatCountryMoney(subtotalUsd, country)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Courier / envío</span>
                  <span className="font-bold">
                    {formatCountryMoney(shippingUsd, country)}
                  </span>
                </div>
                <div className="flex justify-between text-sm font-extrabold border-t border-slate-200 pt-2">
                  <span>Total en {country.currency}</span>
                  <span className="text-blue-700">
                    {formatCountryMoney(computedTotalUsd, country)}
                  </span>
                </div>
              </div>

              {checkoutError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs">
                  {checkoutError}
                </div>
              )}

              {paymentSuccess ? (
                <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-bold">Pago procesado con PayPal</p>
                    <p>
                      Orden registrada para {country.name} en {country.currency}.
                    </p>
                  </div>
                </div>
              ) : (
                <button
                  type="submit"
                  className="w-full py-3 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs transition"
                >
                  Confirmar y pagar con PayPal
                </button>
              )}
            </div>
          </form>
        </main>
      )}

      {/* PIE DE PÁGINA REGIONAL */}
      <footer className="bg-slate-900 text-slate-300 border-t border-slate-800 mt-10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs">
          <div>
            <p className="font-black text-white text-sm">
              Subasta<span className="text-emerald-400">Latam</span>
            </p>
            <p className="text-slate-400 mt-0.5">
              México, Centroamérica, el Caribe y Sudamérica · Pagos con PayPal en
              moneda local.
            </p>
          </div>
          <div className="flex flex-wrap gap-3 font-semibold">
            <button
              onClick={() => setView("carriers")}
              className="hover:text-white transition"
            >
              Registro de Couriers
            </button>
            <button
              onClick={() => setView("support")}
              className="hover:text-white transition"
            >
              Soporte y Bitácoras
            </button>
            <button
              onClick={() => setView("admin")}
              className="hover:text-white transition"
            >
              Administración
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
