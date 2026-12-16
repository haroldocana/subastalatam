import React, { useMemo, useState } from "react";
import {
  Search,
  Radio,
  ShieldCheck,
  Heart,
  ChevronRight,
  X,
  CheckCircle2,
  AlertCircle,
  MessageSquare,
  SlidersHorizontal,
  ArrowLeft,
  Wallet,
  Subtitles,
  MoreHorizontal,
  Share2,
  Package,
  Globe,
} from "lucide-react";

const COUNTRIES = {
  GT: {
    code: "GT",
    name: "Guatemala",
    flag: "🇬🇹",
    currency: "GTQ",
    symbol: "Q",
    rate: 7.8,
    paypalAccount: "comprador.gt@paypal.com",
    shippingAddress: "12 Calle 1-25 Zona 10, Ciudad de Guatemala, Guatemala",
    hostName: "subastalatam_gt",
    eventTitle: "Noche de Lujo GT | Relojes, Tenis y Bolsos",
  },
  MX: {
    code: "MX",
    name: "México",
    flag: "🇲🇽",
    currency: "MXN",
    symbol: "MX$",
    rate: 18.0,
    paypalAccount: "comprador.mx@paypal.com",
    shippingAddress: "Av. Paseo de la Reforma 222, Juárez, CDMX, México",
    hostName: "subastalatam_mx",
    eventTitle: "Subasta En Vivo MX | Coleccionables y Moda",
  },
  CO: {
    code: "CO",
    name: "Colombia",
    flag: "🇨🇴",
    currency: "COP",
    symbol: "COP$",
    rate: 4000,
    paypalAccount: "comprador.co@paypal.com",
    shippingAddress: "Cra. 7 # 71-21, Bogotá, Colombia",
    hostName: "subastalatam_co",
    eventTitle: "Live Subastas CO | Diseñador y Accesorios",
  },
  AR: {
    code: "AR",
    name: "Argentina",
    flag: "🇦🇷",
    currency: "ARS",
    symbol: "ARS$",
    rate: 950,
    paypalAccount: "comprador.ar@paypal.com",
    shippingAddress: "Av. Santa Fe 1650, Palermo, Buenos Aires, Argentina",
    hostName: "subastalatam_ar",
    eventTitle: "Subasta En Vivo AR | Exclusivos y Relojería",
  },
  CL: {
    code: "CL",
    name: "Chile",
    flag: "🇨🇱",
    currency: "CLP",
    symbol: "CLP$",
    rate: 930,
    paypalAccount: "comprador.cl@paypal.com",
    shippingAddress: "Av. Apoquindo 4800, Las Condes, Santiago, Chile",
    hostName: "subastalatam_cl",
    eventTitle: "En Vivo CL | Tenis, Relojes y Estilo",
  },
  PE: {
    code: "PE",
    name: "Perú",
    flag: "🇵🇪",
    currency: "PEN",
    symbol: "S/",
    rate: 3.75,
    paypalAccount: "comprador.pe@paypal.com",
    shippingAddress: "Av. Javier Prado Este 4200, Santiago de Surco, Lima, Perú",
    hostName: "subastalatam_pe",
    eventTitle: "Subasta Live PE | Lujo y Edición Limitada",
  },
  BR: {
    code: "BR",
    name: "Brasil",
    flag: "🇧🇷",
    currency: "BRL",
    symbol: "R$",
    rate: 5.2,
    paypalAccount: "comprador.br@paypal.com",
    shippingAddress: "Av. Paulista 1578, Bela Vista, São Paulo, Brasil",
    hostName: "subastalatam_br",
    eventTitle: "Leilão Ao Vivo BR | Tênis, Relógios e Bolsas",
  },
};

const BASE_ITEMS = [
  {
    id: "lot-1",
    title: "Mochila Versace Jeans Couture Baroque Negra Nueva",
    category: "Bolsos y Mochilas",
    condition: "Nuevo con etiquetas",
    brand: "Versace Jeans Couture",
    material: "Lona y cuero sintético",
    basePriceUsd: 125,
    shippingUsd: 12,
    bidsCount: 14,
    timeLeft: "01:42",
    status: "LIVE",
    image:
      "https://images.unsplash.com/photo-1548036328-c9fa89d128fa?auto=format&fit=crop&w=900&q=80",
  },
  {
    id: "lot-2",
    title: "Bolso de Viaje Keepall 50 Monogram Clásico",
    category: "Viaje y Lujo",
    condition: "Pre-propiedad - Excelente",
    brand: "Atelier Latam",
    material: "Lona monograma y piel",
    basePriceUsd: 580,
    shippingUsd: 18,
    bidsCount: 27,
    timeLeft: "03:16",
    status: "LIVE",
    image:
      "https://images.unsplash.com/photo-1590874103328-eac38a683ce7?auto=format&fit=crop&w=900&q=80",
  },
  {
    id: "lot-3",
    title: "Reloj Cronógrafo Acero y Bisel Negro Edición Especial",
    category: "Relojes",
    condition: "Excelente estado",
    brand: "Chrono Latam",
    material: "Acero inoxidable",
    basePriceUsd: 950,
    shippingUsd: 22,
    bidsCount: 19,
    timeLeft: "05:10",
    status: "PRÓXIMO",
    image:
      "https://images.unsplash.com/photo-1523275335684-37898b6baf30?auto=format&fit=crop&w=900&q=80",
  },
  {
    id: "lot-4",
    title: "Tenis Urbanos Edición Limitada Cuero y Gamuza",
    category: "Tenis",
    condition: "Nuevo en caja",
    brand: "Street Lab",
    material: "Piel y gamuza",
    basePriceUsd: 210,
    shippingUsd: 14,
    bidsCount: 9,
    timeLeft: "02:55",
    status: "LIVE",
    image:
      "https://images.unsplash.com/photo-1542291026-7eec264c27ff?auto=format&fit=crop&w=900&q=80",
  },
];

const CATEGORIES = [
  "Todos",
  "Tenis",
  "Relojes",
  "Bolsos y Mochilas",
  "Viaje y Lujo",
];

function formatMoney(usdAmount, country) {
  const raw = usdAmount * country.rate;
  const noDecimals = ["COP", "ARS", "CLP"].includes(country.currency);
  const formatted = new Intl.NumberFormat("es-419", {
    minimumFractionDigits: noDecimals ? 0 : 2,
    maximumFractionDigits: noDecimals ? 0 : 2,
  }).format(raw);
  return `${country.symbol} ${formatted} ${country.currency}`;
}

export default function App() {
  const [countryCode, setCountryCode] = useState("GT");
  const [view, setView] = useState("marketplace"); // "marketplace" | "item" | "live" | "checkout"
  const [selectedItemId, setSelectedItemId] = useState("lot-1");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("Todos");
  const [watchlist, setWatchlist] = useState(["lot-1"]);
  const [maxBidInput, setMaxBidInput] = useState("");
  const [activeBidByItem, setActiveBidByItem] = useState({});
  const [captionsEnabled, setCaptionsEnabled] = useState(true);
  const [chatInput, setChatInput] = useState("");
  const [messages, setMessages] = useState([
    { user: "carlos_g", text: "¡Listo para pujar en moneda local con PayPal!" },
    { user: "valeria_m", text: "¿Incluye envío asegurado en el país?" },
  ]);
  const [activeModal, setActiveModal] = useState(null); // null | "items" | "wallet" | "more"
  const [orderCompleted, setOrderCompleted] = useState(false);

  const country = COUNTRIES[countryCode];

  const selectedItem = useMemo(
    () => BASE_ITEMS.find((item) => item.id === selectedItemId) || BASE_ITEMS[0],
    [selectedItemId]
  );

  const filteredItems = useMemo(() => {
    return BASE_ITEMS.filter((item) => {
      const matchesCat =
        selectedCategory === "Todos" || item.category === selectedCategory;
      const q = searchQuery.trim().toLowerCase();
      const matchesSearch =
        !q ||
        item.title.toLowerCase().includes(q) ||
        item.brand.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q);
      return matchesCat && matchesSearch;
    });
  }, [searchQuery, selectedCategory]);

  const currentBidUsd = activeBidByItem[selectedItem.id] || selectedItem.basePriceUsd;

  function toggleWatchlist(id) {
    setWatchlist((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  function handlePlaceBid(e) {
    e.preventDefault();
    const numericLocal = parseFloat(maxBidInput);
    if (!numericLocal || numericLocal <= 0) return;
    const usdEquivalent = numericLocal / country.rate;
    if (usdEquivalent <= currentBidUsd) return;
    setActiveBidByItem((prev) => ({
      ...prev,
      [selectedItem.id]: usdEquivalent,
    }));
    setMaxBidInput("");
  }

  function handleSendChat(e) {
    e.preventDefault();
    if (!chatInput.trim()) return;
    setMessages((prev) => [
      ...prev,
      { user: `comprador_${country.code.toLowerCase()}`, text: chatInput.trim() },
    ]);
    setChatInput("");
  }

  function openItem(id) {
    setSelectedItemId(id);
    setOrderCompleted(false);
    setView("item");
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* BARRA SUPERIOR GLOBAL DE SUBASTALATAM */}
      <header className="sticky top-0 z-30 bg-white border-b border-slate-200 shadow-sm">
        <div className="max-w-7xl mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-6">
            <button
              onClick={() => {
                setView("marketplace");
                setOrderCompleted(false);
              }}
              className="flex items-center gap-2 text-left"
            >
              <span className="text-2xl font-black tracking-tight text-blue-600">
                Subasta<span className="text-emerald-600">Latam</span>
              </span>
              <span className="hidden sm:inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                <Globe className="w-3.5 h-3.5" />
                {country.currency}
              </span>
            </button>

            <nav className="flex items-center gap-2 text-sm font-medium">
              <button
                onClick={() => setView("marketplace")}
                className={`px-3 py-1.5 rounded-lg transition ${
                  view === "marketplace"
                    ? "bg-slate-900 text-white"
                    : "text-slate-600 hover:bg-slate-100"
                }`}
              >
                Marketplace
              </button>
              <button
                onClick={() => setView("live")}
                className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition ${
                  view === "live"
                    ? "bg-rose-600 text-white"
                    : "bg-rose-50 text-rose-700 hover:bg-rose-100"
                }`}
              >
                <Radio className="w-4 h-4 animate-pulse" />
                SubastaLatam Live
              </button>
            </nav>
          </div>

          {/* SELECTOR DE PAÍS Y MONEDA LOCAL */}
          <div className="flex items-center gap-3">
            <label className="flex items-center gap-2 text-sm font-medium bg-slate-100 px-3 py-1.5 rounded-lg border border-slate-200">
              <span>{country.flag}</span>
              <select
                value={countryCode}
                onChange={(e) => setCountryCode(e.target.value)}
                className="bg-transparent font-semibold text-slate-800 focus:outline-none cursor-pointer"
                aria-label="Seleccionar país de Latinoamérica"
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
                setOrderCompleted(false);
                setView("checkout");
              }}
              className="hidden md:inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold transition"
            >
              <Wallet className="w-4 h-4" />
              Checkout PayPal
            </button>
          </div>
        </div>
      </header>

      {/* VISTA 1: INICIO EN PLATAFORMA WEB TIPO MARKETPLACE */}
      {view === "marketplace" && (
        <main className="flex-1 max-w-7xl w-full mx-auto px-4 py-6 space-y-6">
          {/* BANNER PRINCIPAL CON ACCESO DIRECTO A LIVE */}
          <section className="rounded-2xl bg-gradient-to-r from-slate-900 via-blue-950 to-slate-900 text-white p-6 md:p-8 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
            <div className="space-y-2 max-w-2xl">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-rose-500/20 border border-rose-400/30 text-rose-200 text-xs font-semibold">
                <Radio className="w-3.5 h-3.5 text-rose-400" />
                Transmisión activa en {country.name} · Pagos con PayPal en{" "}
                {country.currency}
              </div>
              <h1 className="text-2xl md:text-4xl font-extrabold leading-tight">
                Subastas en vivo y lotes verificados para {country.name}
              </h1>
              <p className="text-slate-300 text-sm md:text-base">
                Puja en tu moneda local ({country.symbol} · {country.currency}) y
                paga de forma segura mediante PayPal con protección al comprador.
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <button
                onClick={() => setView("live")}
                className="px-5 py-3 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-bold text-sm flex items-center gap-2 shadow-lg transition"
              >
                <Radio className="w-4 h-4" />
                Entrar a Live ({country.code})
              </button>
              <button
                onClick={() => openItem(BASE_ITEMS[0].id)}
                className="px-5 py-3 rounded-xl bg-white/10 hover:bg-white/20 text-white font-semibold text-sm transition"
              >
                Ver lote destacado
              </button>
            </div>
          </section>

          {/* BUSCADOR Y FILTROS DE CATEGORÍA */}
          <section className="bg-white p-4 rounded-xl border border-slate-200 flex flex-col md:flex-row gap-4 items-stretch md:items-center justify-between">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={`Buscar lotes en ${country.name} (${country.currency})...`}
                className="w-full pl-10 pr-4 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div className="flex items-center gap-2 overflow-x-auto pb-1 md:pb-0">
              <SlidersHorizontal className="w-4 h-4 text-slate-500 shrink-0" />
              {CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  onClick={() => setSelectedCategory(cat)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition ${
                    selectedCategory === cat
                      ? "bg-blue-600 text-white"
                      : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </section>

          {/* CUADRÍCULA DE SUBASTAS DEL PAÍS */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-slate-900">
                Subastas disponibles en {country.flag} {country.name} (
                {filteredItems.length})
              </h2>
              <span className="text-xs text-slate-500">
                Precios convertidos a {country.currency} · Checkout vía PayPal
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
              {filteredItems.map((item) => {
                const bidUsd = activeBidByItem[item.id] || item.basePriceUsd;
                const isWatched = watchlist.includes(item.id);
                return (
                  <article
                    key={item.id}
                    className="bg-white rounded-2xl border border-slate-200 overflow-hidden flex flex-col justify-between hover:shadow-md transition"
                  >
                    <div>
                      <div className="relative h-48 bg-slate-100">
                        <img
                          src={item.image}
                          alt={item.title}
                          className="w-full h-full object-cover"
                        />
                        <span
                          className={`absolute top-3 left-3 px-2.5 py-1 rounded-full text-[11px] font-bold ${
                            item.status === "LIVE"
                              ? "bg-rose-600 text-white"
                              : "bg-slate-900/80 text-white"
                          }`}
                        >
                          {item.status}
                        </span>
                        <button
                          onClick={() => toggleWatchlist(item.id)}
                          aria-label="Guardar en seguimiento"
                          className="absolute top-3 right-3 p-2 rounded-full bg-white/90 hover:bg-white text-slate-700 shadow-sm"
                        >
                          <Heart
                            className={`w-4 h-4 ${
                              isWatched ? "fill-rose-500 text-rose-500" : ""
                            }`}
                          />
                        </button>
                      </div>

                      <div className="p-4 space-y-2">
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-blue-600">
                          {item.category} · {country.code}
                        </p>
                        <h3 className="font-bold text-sm text-slate-900 line-clamp-2">
                          {item.title}
                        </h3>
                        <p className="text-xs text-slate-500">
                          {item.bidsCount} pujas · Cierra en {item.timeLeft}
                        </p>
                      </div>
                    </div>

                    <div className="px-4 pb-4 pt-2 border-t border-slate-100 space-y-3">
                      <div>
                        <p className="text-[11px] text-slate-500">Puja actual</p>
                        <p className="text-base font-extrabold text-slate-900">
                          {formatMoney(bidUsd, country)}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          Envío: {formatMoney(item.shippingUsd, country)}
                        </p>
                      </div>

                      <div className="flex gap-2">
                        <button
                          onClick={() => openItem(item.id)}
                          className="flex-1 py-2 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition"
                        >
                          Ver lote
                        </button>
                        <button
                          onClick={() => {
                            setSelectedItemId(item.id);
                            setView("live");
                          }}
                          className="py-2 px-3 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold transition"
                        >
                          Live
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        </main>
      )}

      {/* VISTA 2: DETALLE DE LOTE */}
      {view === "item" && (
        <main className="flex-1 max-w-6xl w-full mx-auto px-4 py-6 space-y-6">
          <button
            onClick={() => setView("marketplace")}
            className="inline-flex items-center gap-2 text-sm font-semibold text-slate-700 hover:text-slate-900"
          >
            <ArrowLeft className="w-4 h-4" />
            Volver al Marketplace de {country.name}
          </button>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-8 bg-white p-6 rounded-2xl border border-slate-200">
            <div className="rounded-xl overflow-hidden bg-slate-100 h-80 md:h-[420px]">
              <img
                src={selectedItem.image}
                alt={selectedItem.title}
                className="w-full h-full object-cover"
              />
            </div>

            <div className="space-y-5 flex flex-col justify-between">
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 text-emerald-700 text-xs font-bold">
                    <Radio className="w-3.5 h-3.5" />
                    Transmitiendo en {country.name} ({country.code})
                  </span>
                  <span className="text-xs font-medium text-slate-500">
                    Moneda: {country.currency}
                  </span>
                </div>

                <h1 className="text-2xl font-extrabold text-slate-900">
                  {selectedItem.title}
                </h1>

                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                  <p className="text-xs text-slate-500">Puja actual</p>
                  <p className="text-2xl font-black text-slate-900">
                    {formatMoney(currentBidUsd, country)}
                  </p>
                  <p className="text-xs text-slate-600">
                    Envío estimado a {country.name}:{" "}
                    <strong>{formatMoney(selectedItem.shippingUsd, country)}</strong>
                  </p>
                </div>

                <dl className="grid grid-cols-2 gap-3 text-sm border-y border-slate-100 py-4">
                  <div>
                    <dt className="text-slate-500 text-xs">Condición</dt>
                    <dd className="font-semibold">{selectedItem.condition}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500 text-xs">Marca</dt>
                    <dd className="font-semibold">{selectedItem.brand}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500 text-xs">Material</dt>
                    <dd className="font-semibold">{selectedItem.material}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500 text-xs">Método de pago</dt>
                    <dd className="font-semibold text-blue-700">PayPal</dd>
                  </div>
                </dl>

                <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-2.5">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
                  <div>
                    <p className="font-bold">Regla de pago en SubastaLatam</p>
                    <p>
                      Asegúrate de tener tu cuenta PayPal ({country.paypalAccount})
                      confirmada en {country.name} antes de enviar tu puja máxima.
                    </p>
                  </div>
                </div>
              </div>

              <div className="space-y-3 pt-2">
                <button
                  onClick={() => setView("live")}
                  className="w-full py-3.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-sm transition"
                >
                  Entrar a la transmisión en vivo
                </button>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    onClick={() => toggleWatchlist(selectedItem.id)}
                    className="py-2.5 px-3 rounded-xl border border-slate-300 hover:bg-slate-50 text-slate-800 font-semibold text-xs flex items-center justify-center gap-1.5"
                  >
                    <Heart
                      className={`w-4 h-4 ${
                        watchlist.includes(selectedItem.id)
                          ? "fill-rose-500 text-rose-500"
                          : ""
                      }`}
                    />
                    {watchlist.includes(selectedItem.id)
                      ? "En seguimiento"
                      : "Agregar a seguimiento"}
                  </button>
                  <button
                    onClick={() => {
                      setOrderCompleted(false);
                      setView("checkout");
                    }}
                    className="py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs flex items-center justify-center gap-1.5"
                  >
                    <Wallet className="w-4 h-4" />
                    Pagar con PayPal
                  </button>
                </div>
              </div>
            </div>
          </div>
        </main>
      )}

      {/* VISTA 3: SUBASTALATAM LIVE */}
      {view === "live" && (
        <main className="flex-1 max-w-7xl w-full mx-auto px-4 py-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* PANEL IZQUIERDO: ANFITRIÓN Y REPUTACIÓN EN EL PAÍS */}
          <aside className="lg:col-span-3 bg-white rounded-2xl border border-slate-200 p-5 space-y-4 h-fit">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs font-semibold text-rose-600 uppercase">
                  SubastaLatam Live · {country.flag} {country.name}
                </p>
                <h2 className="text-lg font-extrabold text-slate-900">
                  @{country.hostName}
                </h2>
              </div>
              <span className="px-2.5 py-1 rounded-full bg-rose-600 text-white text-xs font-bold">
                EN VIVO
              </span>
            </div>

            <p className="text-xs text-slate-600">{country.eventTitle}</p>

            <div className="grid grid-cols-3 gap-2 text-center bg-slate-50 p-3 rounded-xl border border-slate-100">
              <div>
                <p className="text-sm font-bold text-emerald-700">26.7k</p>
                <p className="text-[11px] text-slate-500">Positivas</p>
              </div>
              <div>
                <p className="text-sm font-bold text-slate-700">84</p>
                <p className="text-[11px] text-slate-500">Neutras</p>
              </div>
              <div>
                <p className="text-sm font-bold text-slate-700">44</p>
                <p className="text-[11px] text-slate-500">Negativas</p>
              </div>
            </div>

            <div className="space-y-2 text-xs text-slate-600">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>Cobro en {country.currency} mediante PayPal</span>
              </div>
              <div className="flex items-center gap-2">
                <Package className="w-4 h-4 text-blue-600 shrink-0" />
                <span>Envíos locales y rastreo en {country.name}</span>
              </div>
            </div>

            <button
              onClick={() => setView("marketplace")}
              className="w-full py-2.5 px-3 rounded-xl border border-slate-300 hover:bg-slate-50 text-xs font-bold text-slate-800"
            >
              Ver más subastas del país
            </button>
          </aside>

          {/* PANEL CENTRAL: TRANSMISIÓN Y PUJA EN VIVO */}
          <section className="lg:col-span-5 bg-slate-950 text-white rounded-2xl overflow-hidden flex flex-col justify-between min-h-[560px] relative">
            <img
              src={selectedItem.image}
              alt={selectedItem.title}
              className="w-full h-72 object-cover opacity-80"
            />

            <div className="p-4 space-y-4 bg-gradient-to-t from-slate-950 via-slate-950/95 to-slate-900/80 flex-1 flex flex-col justify-between">
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="px-2.5 py-1 rounded-md bg-rose-600 font-bold">
                    Tiempo restante: {selectedItem.timeLeft}
                  </span>
                  <span className="text-slate-300 font-semibold">
                    {country.flag} {country.currency}
                  </span>
                </div>

                <h1 className="text-base font-bold leading-snug">
                  {selectedItem.title}
                </h1>

                {captionsEnabled && (
                  <p className="text-xs bg-black/60 border border-white/10 rounded-lg px-3 py-2 text-amber-200">
                    Subtítulos en vivo: &ldquo;Pujas abiertas en {country.currency}
                    . Paga con PayPal al ganar.&rdquo;
                  </p>
                )}

                <div className="flex items-baseline justify-between pt-1">
                  <div>
                    <span className="text-[11px] text-slate-400 block">
                      Puja actual
                    </span>
                    <span className="text-xl font-black text-emerald-400">
                      {formatMoney(currentBidUsd, country)}
                    </span>
                  </div>
                  <span className="text-xs text-slate-300">
                    +{formatMoney(selectedItem.shippingUsd, country)} envío
                  </span>
                </div>
              </div>

              {/* FORMULARIO DE PUJA MÁXIMA EN MONEDA LOCAL */}
              <form onSubmit={handlePlaceBid} className="space-y-2">
                <label className="block text-xs text-slate-300">
                  Tu puja máxima ({country.symbol} en {country.currency})
                </label>
                <div className="flex gap-2">
                  <input
                    type="number"
                    step="any"
                    value={maxBidInput}
                    onChange={(e) => setMaxBidInput(e.target.value)}
                    placeholder={`Ej. ${Math.ceil(
                      currentBidUsd * country.rate * 1.1
                    )}`}
                    className="flex-1 px-3 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-white text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                  <button
                    type="submit"
                    className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-sm transition"
                  >
                    Pujar
                  </button>
                </div>
              </form>

              {/* ACCIONES RÁPIDAS INFERIORES */}
              <div className="grid grid-cols-4 gap-2 pt-2 border-t border-white/10 text-xs">
                <button
                  onClick={() => setActiveModal("items")}
                  className="py-2 rounded-lg bg-white/10 hover:bg-white/15 flex flex-col items-center gap-1"
                >
                  <Package className="w-4 h-4" />
                  <span>Lotes</span>
                </button>
                <button
                  onClick={() => setActiveModal("wallet")}
                  className="py-2 rounded-lg bg-white/10 hover:bg-white/15 flex flex-col items-center gap-1"
                >
                  <Wallet className="w-4 h-4" />
                  <span>PayPal</span>
                </button>
                <button
                  onClick={() => setCaptionsEnabled((v) => !v)}
                  className={`py-2 rounded-lg flex flex-col items-center gap-1 ${
                    captionsEnabled ? "bg-blue-600 text-white" : "bg-white/10"
                  }`}
                >
                  <Subtitles className="w-4 h-4" />
                  <span>Subs</span>
                </button>
                <button
                  onClick={() => setActiveModal("more")}
                  className="py-2 rounded-lg bg-white/10 hover:bg-white/15 flex flex-col items-center gap-1"
                >
                  <MoreHorizontal className="w-4 h-4" />
                  <span>Más</span>
                </button>
              </div>
            </div>

            {/* MODALES INTERNOS DEL LIVE */}
            {activeModal && (
              <div className="absolute inset-0 bg-slate-950/90 backdrop-blur-sm p-5 flex flex-col justify-between z-20">
                <div className="flex items-center justify-between border-b border-white/10 pb-3">
                  <h3 className="font-bold text-sm">
                    {activeModal === "items" && `Lotes en ${country.name}`}
                    {activeModal === "wallet" && `Preferencia PayPal · ${country.currency}`}
                    {activeModal === "more" && "Opciones de transmisión"}
                  </h3>
                  <button
                    onClick={() => setActiveModal(null)}
                    className="p-1 rounded-lg hover:bg-white/10"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {activeModal === "items" && (
                  <div className="space-y-2.5 overflow-y-auto my-3">
                    {BASE_ITEMS.map((it) => (
                      <button
                        key={it.id}
                        onClick={() => {
                          setSelectedItemId(it.id);
                          setActiveModal(null);
                        }}
                        className="w-full text-left p-3 rounded-xl bg-white/5 hover:bg-white/10 flex items-center justify-between gap-3"
                      >
                        <div>
                          <p className="text-xs font-bold line-clamp-1">{it.title}</p>
                          <p className="text-[11px] text-emerald-400">
                            {formatMoney(
                              activeBidByItem[it.id] || it.basePriceUsd,
                              country
                            )}
                          </p>
                        </div>
                        <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                      </button>
                    ))}
                  </div>
                )}

                {activeModal === "wallet" && (
                  <div className="space-y-3 my-3 text-xs">
                    <div className="p-3.5 rounded-xl bg-white/5 border border-white/10 space-y-1">
                      <p className="text-slate-400">Cuenta PayPal vinculada</p>
                      <p className="font-bold text-sm text-blue-300">
                        {country.paypalAccount}
                      </p>
                      <p className="text-slate-300 pt-1">
                        Envío a: {country.shippingAddress}
                      </p>
                    </div>
                    <button
                      onClick={() => {
                        setActiveModal(null);
                        setOrderCompleted(false);
                        setView("checkout");
                      }}
                      className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 font-bold"
                    >
                      Ir al Checkout con PayPal
                    </button>
                  </div>
                )}

                {activeModal === "more" && (
                  <div className="space-y-3 my-3 text-xs">
                    <p className="text-slate-300">
                      Sala configurada para <strong>{country.name}</strong> en{" "}
                      <strong>{country.currency}</strong>.
                    </p>
                    <button
                      onClick={() => setActiveModal(null)}
                      className="w-full py-2.5 rounded-xl bg-white/10 hover:bg-white/20 font-semibold flex items-center justify-center gap-2"
                    >
                      <Share2 className="w-4 h-4" />
                      Copiar enlace de la sala en vivo
                    </button>
                  </div>
                )}

                <button
                  onClick={() => setActiveModal(null)}
                  className="w-full py-2 rounded-xl border border-white/15 text-xs font-semibold"
                >
                  Cerrar
                </button>
              </div>
            )}
          </section>

          {/* PANEL DERECHO: CHAT EN VIVO */}
          <aside className="lg:col-span-4 bg-white rounded-2xl border border-slate-200 p-4 flex flex-col justify-between min-h-[420px]">
            <div className="space-y-3">
              <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
                <MessageSquare className="w-4 h-4 text-blue-600" />
                <h2 className="font-bold text-sm text-slate-900">
                  Chat en vivo ({country.name})
                </h2>
              </div>

              <div className="space-y-2.5 max-h-80 overflow-y-auto pr-1">
                {messages.map((m, idx) => (
                  <div
                    key={idx}
                    className="p-2.5 rounded-xl bg-slate-50 border border-slate-100 text-xs"
                  >
                    <span className="font-bold text-slate-800">{m.user}: </span>
                    <span className="text-slate-600">{m.text}</span>
                  </div>
                ))}
              </div>
            </div>

            <form onSubmit={handleSendChat} className="flex gap-2 pt-3 border-t border-slate-100">
              <input
                type="text"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder="Escribe un mensaje en la sala..."
                className="flex-1 px-3 py-2 rounded-xl border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <button
                type="submit"
                className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold"
              >
                Enviar
              </button>
            </form>
          </aside>
        </main>
      )}

      {/* VISTA 4: CHECKOUT CON PAYPAL EN MONEDA LOCAL */}
      {view === "checkout" && (
        <main className="flex-1 max-w-4xl w-full mx-auto px-4 py-6 space-y-6">
          <button
            onClick={() => setView("marketplace")}
            className="inline-flex items-center gap-2 text-sm font-semibold text-slate-700 hover:text-slate-900"
          >
            <ArrowLeft className="w-4 h-4" />
            Seguir explorando en {country.name}
          </button>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
            <div className="md:col-span-7 bg-white p-6 rounded-2xl border border-slate-200 space-y-5">
              <h1 className="text-xl font-extrabold text-slate-900">
                Checkout de SubastaLatam · {country.flag} {country.name}
              </h1>

              <div className="p-4 rounded-xl border-2 border-blue-600 bg-blue-50/40 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-sm text-blue-950">
                    PayPal ({country.currency})
                  </span>
                  <span className="text-xs font-semibold px-2 py-0.5 rounded bg-blue-100 text-blue-800">
                    Método principal
                  </span>
                </div>
                <p className="text-xs text-slate-700">{country.paypalAccount}</p>
              </div>

              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                <p className="text-xs font-semibold text-slate-500 uppercase">
                  Dirección de envío en {country.name}
                </p>
                <p className="text-sm font-medium text-slate-800">
                  {country.shippingAddress}
                </p>
              </div>
            </div>

            <div className="md:col-span-5 bg-white p-6 rounded-2xl border border-slate-200 space-y-4 h-fit">
              <h2 className="font-bold text-base text-slate-900">
                Resumen del pedido ({country.currency})
              </h2>

              <p className="text-xs text-slate-600 font-medium">
                {selectedItem.title}
              </p>

              <div className="space-y-2 text-sm border-t border-slate-100 pt-3">
                <div className="flex justify-between">
                  <span className="text-slate-500">Subtotal</span>
                  <span className="font-semibold">
                    {formatMoney(currentBidUsd, country)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Envío ({country.name})</span>
                  <span className="font-semibold">
                    {formatMoney(selectedItem.shippingUsd, country)}
                  </span>
                </div>
                <div className="flex justify-between text-base font-extrabold border-t border-slate-200 pt-2">
                  <span>Total a pagar</span>
                  <span className="text-blue-700">
                    {formatMoney(
                      currentBidUsd + selectedItem.shippingUsd,
                      country
                    )}
                  </span>
                </div>
              </div>

              {!orderCompleted ? (
                <button
                  onClick={() => setOrderCompleted(true)}
                  className="w-full py-3 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-sm transition"
                >
                  Confirmar y pagar con PayPal
                </button>
              ) : (
                <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
                  <div>
                    <p className="font-bold">Pago registrado vía PayPal</p>
                    <p>
                      Tu orden para {country.name} en {country.currency} ha sido
                      confirmada.
                    </p>
                  </div>
                </div>
              )}
            </div>
          </div>
        </main>
      )}
    </div>
  );
}
