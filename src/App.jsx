import React, { useEffect, useMemo, useState } from "react";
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
  Crown,
  MessageSquare,
  History,
  Lock,
  PackageCheck,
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
import LiveWonModal from "./components/LiveWonModal";
import AdminTrackingConsole from "./components/AdminTrackingConsole";
import BuyerPurchasesTracking from "./components/BuyerPurchasesTracking";

const API_URL = import.meta.env.VITE_API_URL || "";
const DEFAULT_ADMIN_EMAIL = "haroldocana@comptech.lat";

const SELLER_PLANS = [
  {
    code: "SELLER_BASIC",
    name: "Subastador Básico",
    priceUsd: 15,
    maxActiveAuctions: 10,
    allowsLive: false,
    description: "Hasta 10 subastas activas y cobros con PayPal.",
  },
  {
    code: "SELLER_LIVE_PRO",
    name: "Subastador Live Pro",
    priceUsd: 39,
    maxActiveAuctions: 50,
    allowsLive: true,
    description: "Hasta 50 subastas activas, transmisión en SubastaLatam Live y soporte.",
  },
];

function getUserDisplayName(user) {
  if (!user) return "";
  const raw = user.name || user.full_name || user.email || "";
  return String(raw).trim();
}

function normalizeUserObject(user, fallback = {}) {
  if (!user && !fallback) return null;
  const merged = { ...(fallback || {}), ...(user || {}) };
  const displayName = merged.name || merged.full_name || merged.email || "Usuario";
  return {
    ...merged,
    name: String(displayName).trim(),
  };
}

export default function App() {
  const [countryCode, setCountryCode] = useState("GT");
  const [view, setView] = useState("marketplace");

  const [listings, setListings] = useState(INITIAL_LISTINGS);
  const [carriers, setCarriers] = useState(INITIAL_CARRIERS);
  const [selectedCarrierId, setSelectedCarrierId] = useState(INITIAL_CARRIERS[0].id);
  const [selectedItemId, setSelectedItemId] = useState(INITIAL_LISTINGS[0].id);

  // Filtros ampliados estilo eBay
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("Todos");
  const [selectedFormatFilter, setSelectedFormatFilter] = useState("ALL");
  const [selectedConditionFilter, setSelectedConditionFilter] = useState("ALL");
  const [maxPriceLocalFilter, setMaxPriceLocalFilter] = useState("");
  const [watchlist, setWatchlist] = useState(["pub-1"]);

  // Subasta en vivo y cobro automático al ganador
  const [maxBidInput, setMaxBidInput] = useState("");
  const [activeBidByItem, setActiveBidByItem] = useState({});
  const [captionsEnabled, setCaptionsEnabled] = useState(true);
  const [liveModal, setLiveModal] = useState(null);
  const [liveChatInput, setLiveChatInput] = useState("");
  const [liveChatMessages, setLiveChatMessages] = useState([
    { user: "andrea_latam", text: "¡Excelente lote y pago directo con PayPal!" },
    { user: "diego_r", text: "¿Disponible para envío con courier en el país?" },
  ]);
  const [winnerUserIdInput, setWinnerUserIdInput] = useState("1");
  const [settleMessage, setSettleMessage] = useState("");
  const [wonModalData, setWonModalData] = useState(null);

  // Mejor oferta, contraoferta y bitácora
  const [offerAmountInput, setOfferAmountInput] = useState("");
  const [offerQtyInput, setOfferQtyInput] = useState("1");
  const [offerMsgInput, setOfferMsgInput] = useState("");
  const [offerFeedback, setOfferFeedback] = useState("");
  const [offersList, setOffersList] = useState([]);
  const [activeOfferTimeline, setActiveOfferTimeline] = useState(null);
  const [counterAmountInput, setCounterAmountInput] = useState("");
  const [counterNoteInput, setCounterNoteInput] = useState("");

  // Asistencia con IA (/api/ai/assist)
  const [aiLoadingTask, setAiLoadingTask] = useState("");
  const [aiDraftResult, setAiDraftResult] = useState(null);
  const [aiOfferResult, setAiOfferResult] = useState(null);
  const [aiFraudByApp, setAiFraudByApp] = useState({});

  // Registro antifraude por país, SSO y compuertas de acceso
  const [currentUser, setCurrentUser] = useState(null);
  const [accessState, setAccessState] = useState({
    can_enter_platform: false,
    can_interact: false,
    can_buy: false,
    can_sell: false,
    can_broadcast_live: false,
    can_transport: false,
    account_status: "PENDING_REGISTRATION",
    security_hold: false,
  });
  const [regName, setRegName] = useState("");
  const [regEmail, setRegEmail] = useState("");
  const [regRoleType, setRegRoleType] = useState("BUYER");
  const [regTaxId, setRegTaxId] = useState("");
  const [regPhone, setRegPhone] = useState("");
  const [regPaypal, setRegPaypal] = useState("");
  const [regAddress, setRegAddress] = useState("");
  const [paymentRefInput, setPaymentRefInput] = useState("");
  const [paymentProviderInput, setPaymentProviderInput] = useState("PAYPAL");
  const [authMessage, setAuthMessage] = useState("");

  // Admin: solicitudes de incorporación antifraude
  const [applications, setApplications] = useState([]);
  const [adminNotesByApp, setAdminNotesByApp] = useState({});
  const [forceOverrideByApp, setForceOverrideByApp] = useState({});
  const [adminFeedback, setAdminFeedback] = useState("");

  // Suscripciones para clientes subastadores
  const [subEmail, setSubEmail] = useState("");
  const [subFullName, setSubFullName] = useState("");
  const [subStatusMessage, setSubStatusMessage] = useState("");
  const [isSubscribing, setIsSubscribing] = useState(false);
  const [subscriptionAccess, setSubscriptionAccess] = useState({
    canCreateAuction: false,
    status: "NONE",
    planCode: null,
    allowsLive: false,
  });

  // Alta de publicación con soporte de "Mejor oferta"
  const [newTitle, setNewTitle] = useState("");
  const [newCategory, setNewCategory] = useState("Ropa y Moda");
  const [newMode, setNewMode] = useState("Subasta / Live");
  const [newCondition, setNewCondition] = useState("Nuevo con etiquetas");
  const [newBrand, setNewBrand] = useState("");
  const [newSpec, setNewSpec] = useState("");
  const [newPriceLocal, setNewPriceLocal] = useState("");
  const [newMinOfferLocal, setNewMinOfferLocal] = useState("");
  const [newShippingLocal, setNewShippingLocal] = useState("0");
  const [newPaypalAccount, setNewPaypalAccount] = useState("");
  const [publishError, setPublishError] = useState("");
  const [publishSuccess, setPublishSuccess] = useState("");

  // Checkout PayPal y políticas
  const [checkoutAmountUsd, setCheckoutAmountUsd] = useState(null);
  const [acceptedPolicies, setAcceptedPolicies] = useState(false);
  const [checkoutError, setCheckoutError] = useState("");
  const [paymentSuccess, setPaymentSuccess] = useState(false);

  // Soporte y bitácoras generales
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
      actor: DEFAULT_ADMIN_EMAIL,
      detail: "Plataforma inicializada con cobertura regional, control antifraude y PayPal.",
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
  const activeActorEmail = currentUser?.email || subEmail || DEFAULT_ADMIN_EMAIL;

  function buildAuthHeaders() {
    const headers = { "Content-Type": "application/json" };
    if (currentUser?.id) headers["x-user-id"] = String(currentUser.id);
    if (currentUser?.email) headers["x-user-email"] = currentUser.email;
    return headers;
  }

  function addLog({ type, countryCode: logCountry = country.code, actor, detail }) {
    const entry = {
      id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toLocaleString("es-419"),
      countryCode: logCountry,
      type,
      actor: actor || activeActorEmail,
      detail,
    };
    setLogs((prev) => [entry, ...prev]);
  }

  async function requestAiAssist(task, payload) {
    if (!API_URL) {
      return {
        source: "local-notice",
        note: "Configura VITE_API_URL para consultar /api/ai/assist en el backend.",
      };
    }
    setAiLoadingTask(task);
    try {
      const res = await fetch(`${API_URL}/api/ai/assist`, {
        method: "POST",
        headers: buildAuthHeaders(),
        body: JSON.stringify({
          task,
          payload: {
            countryCode: country.code,
            currencyCode: country.currency,
            ...payload,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        return { error: data.error || "No se pudo obtener asistencia de IA." };
      }
      return data.result || null;
    } catch (err) {
      return { error: `Error consultando IA: ${err.message}` };
    } finally {
      setAiLoadingTask("");
    }
  }

  async function handleAiListingDraft() {
    const res = await requestAiAssist("LISTING_DRAFT", {
      title: newTitle,
      category: newCategory,
      condition: newCondition,
      spec: newSpec,
      price: Number(newPriceLocal) || 0,
    });
    if (!res) return;
    setAiDraftResult(res);
    if (res.suggestedTitle && !newTitle.trim()) setNewTitle(res.suggestedTitle);
    if (res.suggestedSpec && !newSpec.trim()) setNewSpec(res.suggestedSpec);
    if (
      res.suggestedMinOffer &&
      Number.isFinite(Number(res.suggestedMinOffer)) &&
      !newMinOfferLocal
    ) {
      setNewMinOfferLocal(String(res.suggestedMinOffer));
    }
  }

  async function handleAiOfferCounter() {
    const offer = activeOfferTimeline?.offer;
    if (!offer) return;
    const res = await requestAiAssist("OFFER_COUNTER", {
      currentAmount: offer.offer_amount,
      basePrice: selectedItem?.basePriceUsd
        ? Number((selectedItem.basePriceUsd * country.rate).toFixed(2))
        : offer.offer_amount,
    });
    if (!res) return;
    setAiOfferResult(res);
    if (
      res.suggestedCounterAmount &&
      Number.isFinite(Number(res.suggestedCounterAmount)) &&
      !counterAmountInput
    ) {
      setCounterAmountInput(String(res.suggestedCounterAmount));
    }
  }

  async function handleAiFraudReview(app) {
    const res = await requestAiAssist("FRAUD_REVIEW", { application: app });
    if (!res) return;
    setAiFraudByApp((prev) => ({ ...prev, [app.id]: res }));
  }

  async function refreshUserAccess(targetEmail) {
    const cleanEmail = (targetEmail || currentUser?.email || "").trim().toLowerCase();
    if (!API_URL || !cleanEmail) return null;

    try {
      const res = await fetch(
        `${API_URL}/api/me/access?email=${encodeURIComponent(cleanEmail)}`
      );
      if (!res.ok) return null;
      const data = await res.json();
      if (data.authenticated && data.user) {
        setCurrentUser((prev) => normalizeUserObject(data.user, prev));
        setAccessState({
          can_enter_platform: Boolean(data.user.can_enter_platform),
          can_interact: Boolean(data.user.can_interact),
          can_buy: Boolean(data.user.can_buy),
          can_sell: Boolean(data.user.can_sell),
          can_broadcast_live: Boolean(data.user.can_broadcast_live),
          can_transport: Boolean(data.user.can_transport),
          account_status: data.user.account_status || "PENDING_ADMIN_REVIEW",
          security_hold: Boolean(data.user.security_hold),
        });
      }
      return data;
    } catch {
      return null;
    }
  }

  async function refreshSubscriptionAccess(targetEmail) {
    const cleanEmail = (targetEmail || currentUser?.email || subEmail || "")
      .trim()
      .toLowerCase();
    if (!API_URL || !cleanEmail) return null;

    try {
      const res = await fetch(
        `${API_URL}/api/me/can-auction?email=${encodeURIComponent(cleanEmail)}`
      );
      if (!res.ok) return null;
      const data = await res.json();
      setSubscriptionAccess({
        canCreateAuction: Boolean(data.canCreateAuction),
        status: data.status || "NONE",
        planCode: data.planCode || null,
        allowsLive: Boolean(data.allowsLive),
      });
      return data;
    } catch {
      return null;
    }
  }

  async function loadAdminApplications(actorEmailOverride) {
    const emailToUse = (actorEmailOverride || currentUser?.email || DEFAULT_ADMIN_EMAIL)
      .trim()
      .toLowerCase();
    if (!API_URL) return;

    try {
      const res = await fetch(
        `${API_URL}/api/admin/onboarding?email=${encodeURIComponent(emailToUse)}`,
        {
          headers: {
            "x-user-email": emailToUse,
            ...(currentUser?.id ? { "x-user-id": String(currentUser.id) } : {}),
          },
        }
      );
      if (!res.ok) return;
      const data = await res.json();
      setApplications(data.applications || []);
    } catch {
      // Ignorar si aún no hay sesión de admin en API
    }
  }

  async function loadMyOffers(actorEmailOverride) {
    const emailToUse = (actorEmailOverride || currentUser?.email || "").trim().toLowerCase();
    if (!API_URL || !emailToUse) return;

    try {
      const res = await fetch(
        `${API_URL}/api/offers?email=${encodeURIComponent(emailToUse)}`,
        {
          headers: {
            "x-user-email": emailToUse,
            ...(currentUser?.id ? { "x-user-id": String(currentUser.id) } : {}),
          },
        }
      );
      if (!res.ok) return;
      const data = await res.json();
      setOffersList(data.offers || []);
    } catch {
      // Sin sesión activa
    }
  }

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const subParam = params.get("subscription");
    const savedEmail = localStorage.getItem("subastalatam_sub_email") || "";
    if (savedEmail && !subEmail) {
      setSubEmail(savedEmail);
    }

    if (subParam === "success") {
      setSubStatusMessage(
        "Regresaste de PayPal. Verificando estado de tu suscripción de subastador..."
      );
      setView("subscriptions");
      if (savedEmail) {
        refreshSubscriptionAccess(savedEmail).then((data) => {
          if (data?.canCreateAuction) {
            setSubStatusMessage(
              `Suscripción activa (${data.planCode}). Recuerda que el administrador debe validar tu expediente para operar.`
            );
          } else {
            setSubStatusMessage(
              "Pago aprobado en PayPal. Si aún figura pendiente, espera unos segundos mientras el webhook activa tu plan."
            );
          }
        });
      }
    } else if (subParam === "cancel") {
      setSubStatusMessage("La suscripción en PayPal fue cancelada.");
      setView("subscriptions");
    } else if (savedEmail) {
      refreshSubscriptionAccess(savedEmail);
      refreshUserAccess(savedEmail);
    }
  }, []);

  useEffect(() => {
    if (currentUser?.email) {
      if (!subEmail) setSubEmail(currentUser.email);
      if (!subFullName) setSubFullName(getUserDisplayName(currentUser));
      refreshSubscriptionAccess(currentUser.email);
      loadMyOffers(currentUser.email);
    }
  }, [currentUser?.email]);

  useEffect(() => {
    if (view === "admin") {
      loadAdminApplications();
    } else if (view === "offers") {
      loadMyOffers();
    }
  }, [view, currentUser?.email]);

  async function handleStartSellerSubscription(planCode) {
    setSubStatusMessage("");
    const emailToUse = (subEmail || currentUser?.email || "").trim().toLowerCase();
    const nameToUse = (subFullName || getUserDisplayName(currentUser) || "").trim();

    if (!emailToUse || !emailToUse.includes("@") || !nameToUse) {
      setSubStatusMessage(
        "Ingresa tu nombre completo y correo electrónico antes de suscribirte con PayPal."
      );
      return;
    }

    if (!API_URL) {
      setSubStatusMessage(
        "Falta configurar VITE_API_URL en Render apuntando a tu backend para crear suscripciones reales en PayPal."
      );
      return;
    }

    setIsSubscribing(true);
    try {
      localStorage.setItem("subastalatam_sub_email", emailToUse);
      const res = await fetch(`${API_URL}/api/subscriptions/create`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: emailToUse,
          fullName: nameToUse,
          countryCode: country.code,
          planCode,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.approveUrl) {
        setSubStatusMessage(
          data.error || "No se pudo generar el enlace de suscripción en PayPal."
        );
        return;
      }

      addLog({
        type: "SUSCRIPCION_PAYPAL_INICIADA",
        actor: emailToUse,
        detail: `Plan ${planCode} iniciado (${data.subscriptionId}) en ${country.name}.`,
      });

      window.location.href = data.approveUrl;
    } catch (err) {
      setSubStatusMessage(`Error al conectar con el servidor: ${err.message}`);
    } finally {
      setIsSubscribing(false);
    }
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
    const maxUsd =
      maxPriceLocalFilter && Number(maxPriceLocalFilter) > 0
        ? Number(maxPriceLocalFilter) / country.rate
        : null;

    return listings.filter((item) => {
      const matchCat =
        selectedCategory === "Todos" || item.category === selectedCategory;
      const matchFormat =
        selectedFormatFilter === "ALL" ||
        (item.listingFormat || item.mode) === selectedFormatFilter ||
        item.mode === selectedFormatFilter;
      const matchCondition =
        selectedConditionFilter === "ALL" ||
        (item.condition || "")
          .toLowerCase()
          .includes(selectedConditionFilter.toLowerCase());
      const matchPrice = maxUsd === null || item.basePriceUsd <= maxUsd;
      const q = searchQuery.trim().toLowerCase();
      const matchSearch =
        !q ||
        item.title.toLowerCase().includes(q) ||
        item.brand.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q);
      return matchCat && matchFormat && matchCondition && matchPrice && matchSearch;
    });
  }, [
    listings,
    selectedCategory,
    selectedFormatFilter,
    selectedConditionFilter,
    maxPriceLocalFilter,
    country.rate,
    searchQuery,
  ]);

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

  async function handleSettleLiveWinner(e) {
    e.preventDefault();
    setSettleMessage("");
    const winnerIdNum = Number(winnerUserIdInput) || 1;
    if (!API_URL) {
      setWonModalData({
        winnerLabel: `Usuario #${winnerIdNum}`,
      });
      setSettleMessage(
        "Vista previa WON abierta. Configura VITE_API_URL para ejecutar cobros automáticos en el Live."
      );
      return;
    }
    try {
      const res = await fetch(`${API_URL}/api/live/settle-winner`, {
        method: "POST",
        headers: buildAuthHeaders(),
        body: JSON.stringify({
          listingId: selectedItem.dbId || 1,
          winnerUserId: winnerIdNum,
          winningAmount: Number((currentBidUsd * country.rate).toFixed(2)),
          currencyCode: country.currency,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setSettleMessage(data.error || "No se pudo ejecutar el cobro automático.");
        return;
      }
      setWonModalData({
        winnerLabel: `Usuario #${winnerIdNum}`,
        captureId: data.charge?.provider_capture_id || "OK",
      });
      setSettleMessage(
        `${data.message} Captura: ${data.charge?.provider_capture_id || "OK"}.`
      );
    } catch (err) {
      setSettleMessage(`Error cobrando en Live: ${err.message}`);
    }
  }

  function handleSendLiveChat(e) {
    e.preventDefault();
    if (!liveChatInput.trim()) return;
    setLiveChatMessages((prev) => [
      ...prev,
      {
        user: getUserDisplayName(currentUser) || `usuario_${country.code.toLowerCase()}`,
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

    const userObj = normalizeUserObject({
      name: `Usuario ${providerName}`,
      email,
      provider: providerName,
      role: "Comprador y Vendedor",
      countryCode: country.code,
      paypalAccount: country.paypalAccount,
    });
    setCurrentUser(userObj);
    setAuthMessage(`Sesión iniciada mediante ${providerName} (${email}).`);
    addLog({
      type: "LOGIN_SSO",
      actor: email,
      detail: `Autenticación con ${providerName} en ${country.name}.`,
    });
    refreshUserAccess(email);
  }

  async function handleRegisterSubmit(e) {
    e.preventDefault();
    setAuthMessage("");
    if (!regName.trim() || !regEmail.trim() || !regTaxId.trim()) {
      setAuthMessage(
        "Completa nombre/negocio, correo electrónico y documento/NIT/DPI/RUC para validar tu país."
      );
      return;
    }

    const cleanEmail = regEmail.trim().toLowerCase();
    const registered = normalizeUserObject({
      name: regName.trim(),
      email: cleanEmail,
      provider: "Registro SubastaLatam",
      role: regRoleType,
      countryCode: country.code,
      paypalAccount: regPaypal.trim() || country.paypalAccount,
      address: regAddress.trim() || country.shippingAddress,
      account_status: "PENDING_ADMIN_REVIEW",
      can_enter_platform: false,
      can_buy: false,
    });

    setCurrentUser(registered);
    setSubEmail(cleanEmail);
    setSubFullName(registered.name);
    localStorage.setItem("subastalatam_sub_email", cleanEmail);

    if (API_URL) {
      try {
        const res = await fetch(`${API_URL}/api/onboarding/apply`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            email: cleanEmail,
            fullNameOrBusiness: registered.name,
            roleType: regRoleType,
            countryCode: country.code,
            taxOrNationalId: regTaxId.trim(),
            phoneNumber: regPhone.trim(),
            addressLine: registered.address,
          }),
        });
        const data = await res.json();
        if (res.ok && data.user) {
          setCurrentUser((prev) => normalizeUserObject(data.user, prev));
          setAccessState({
            can_enter_platform: Boolean(data.user.can_enter_platform),
            can_interact: Boolean(data.user.can_interact),
            can_buy: Boolean(data.user.can_buy),
            can_sell: Boolean(data.user.can_sell),
            can_broadcast_live: Boolean(data.user.can_broadcast_live),
            can_transport: Boolean(data.user.can_transport),
            account_status: data.user.account_status,
            security_hold: Boolean(data.user.security_hold),
          });
          setAuthMessage(
            `${data.message} Riesgo antifraude inicial: ${
              data.application?.fraud_risk_score ?? 0
            }.`
          );
        } else {
          setAuthMessage(
            data.error || "No se pudo registrar el expediente en el servidor."
          );
        }
      } catch (err) {
        setAuthMessage(`Error conectando con el backend: ${err.message}`);
      }
    } else {
      setAuthMessage(
        `Solicitud registrada para ${registered.name} en ${country.name}. Pendiente de validación del administrador.`
      );
    }

    addLog({
      type: "REGISTRO_USUARIO",
      actor: cleanEmail,
      detail: `Registro ${regRoleType} en ${country.name} (ID/NIT: ${regTaxId.trim()}) en revisión administrativa.`,
    });

    setRegTaxId("");
    setRegPhone("");
    refreshSubscriptionAccess(cleanEmail);
  }

  async function handleSavePaymentMethod(e) {
    e.preventDefault();
    setAuthMessage("");
    if (!API_URL) {
      setAuthMessage("Configura VITE_API_URL para guardar métodos de pago en el backend.");
      return;
    }
    try {
      const res = await fetch(`${API_URL}/api/payment-methods`, {
        method: "POST",
        headers: buildAuthHeaders(),
        body: JSON.stringify({
          provider: paymentProviderInput,
          providerReference: paymentRefInput.trim(),
          billingCountryCode: country.code,
          label: `${paymentProviderInput} autorizado (${country.code})`,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAuthMessage(data.error || "No se pudo guardar el método de pago.");
        return;
      }
      setPaymentRefInput("");
      setAuthMessage(
        `Método ${data.paymentMethod?.provider} guardado para cobros automáticos en subastas/Live.`
      );
    } catch (err) {
      setAuthMessage(`Error guardando método de pago: ${err.message}`);
    }
  }

  async function handleAdminDecision(appId, decision) {
    setAdminFeedback("");
    if (!API_URL) return;
    try {
      const res = await fetch(`${API_URL}/api/admin/onboarding/${appId}/decision`, {
        method: "POST",
        headers: buildAuthHeaders(),
        body: JSON.stringify({
          decision,
          adminNotes: adminNotesByApp[appId] || "",
          forceCountryOverride: Boolean(forceOverrideByApp[appId]),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAdminFeedback(data.error || "No se pudo procesar la decisión.");
        return;
      }
      setAdminFeedback(data.message);
      await loadAdminApplications();
      if (currentUser?.email) {
        await refreshUserAccess(currentUser.email);
      }
    } catch (err) {
      setAdminFeedback(`Error en decisión admin: ${err.message}`);
    }
  }

  async function handleSendBestOffer(e) {
    e.preventDefault();
    setOfferFeedback("");
    const amountNum = parseFloat(offerAmountInput);
    const qtyNum = parseInt(offerQtyInput || "1", 10);

    if (!Number.isFinite(amountNum) || amountNum <= 0) {
      setOfferFeedback(`Ingresa una oferta válida en ${country.currency}.`);
      return;
    }

    if (!API_URL) {
      setOfferFeedback(
        "Configura VITE_API_URL para guardar la oferta en Supabase y notificar al vendedor."
      );
      return;
    }

    try {
      const res = await fetch(
        `${API_URL}/api/listings/${selectedItem.dbId || 1}/offers`,
        {
          method: "POST",
          headers: buildAuthHeaders(),
          body: JSON.stringify({
            offerAmount: amountNum,
            quantity: qtyNum > 0 ? qtyNum : 1,
            buyerMessage: offerMsgInput.trim(),
          }),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        setOfferFeedback(data.error || "No se pudo enviar la oferta.");
        return;
      }
      setOfferFeedback(
        `${data.message} ${
          data.sellerEmail ? `Notificación destinada a: ${data.sellerEmail}.` : ""
        }`
      );
      setOfferAmountInput("");
      setOfferMsgInput("");
      await loadMyOffers();
      if (data.offer?.id) {
        await handleOpenOfferTimeline(data.offer.id);
      }
    } catch (err) {
      setOfferFeedback(`Error enviando oferta: ${err.message}`);
    }
  }

  async function handleOpenOfferTimeline(offerId) {
    if (!API_URL || !offerId) return;
    try {
      const res = await fetch(`${API_URL}/api/offers/${offerId}/timeline`, {
        headers: buildAuthHeaders(),
      });
      if (!res.ok) return;
      const data = await res.json();
      setActiveOfferTimeline(data);
      setAiOfferResult(null);
    } catch {
      // Ignorar error de red
    }
  }

  async function handleSendCounterOffer(e) {
    e.preventDefault();
    if (!activeOfferTimeline?.offer?.id || !API_URL) return;
    const val = parseFloat(counterAmountInput);
    if (!Number.isFinite(val) || val <= 0) return;

    try {
      const res = await fetch(
        `${API_URL}/api/offers/${activeOfferTimeline.offer.id}/counter`,
        {
          method: "POST",
          headers: buildAuthHeaders(),
          body: JSON.stringify({
            counterAmount: val,
            note: counterNoteInput.trim(),
          }),
        }
      );
      const data = await res.json();
      if (res.ok) {
        setCounterAmountInput("");
        setCounterNoteInput("");
        await handleOpenOfferTimeline(activeOfferTimeline.offer.id);
        await loadMyOffers();
      } else {
        setOfferFeedback(data.error || "No se pudo contraofertar.");
      }
    } catch (err) {
      setOfferFeedback(err.message);
    }
  }

  async function handleRespondOffer(action) {
    if (!activeOfferTimeline?.offer?.id || !API_URL) return;
    try {
      const res = await fetch(
        `${API_URL}/api/offers/${activeOfferTimeline.offer.id}/respond`,
        {
          method: "POST",
          headers: buildAuthHeaders(),
          body: JSON.stringify({ action, note: counterNoteInput.trim() }),
        }
      );
      const data = await res.json();
      if (res.ok) {
        await handleOpenOfferTimeline(activeOfferTimeline.offer.id);
        await loadMyOffers();
      } else {
        setOfferFeedback(data.error || "No se pudo responder la oferta.");
      }
    } catch (err) {
      setOfferFeedback(err.message);
    }
  }

  async function handlePublishListing(e) {
    e.preventDefault();
    setPublishError("");
    setPublishSuccess("");

    const parsedPrice = parseFloat(newPriceLocal);
    const parsedMinOffer = newMinOfferLocal ? parseFloat(newMinOfferLocal) : null;
    const parsedShipping = parseFloat(newShippingLocal || "0");
    const paypalToUse = (newPaypalAccount || currentUser?.paypalAccount || "").trim();
    const emailToCheck = (currentUser?.email || subEmail || paypalToUse || "")
      .trim()
      .toLowerCase();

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

    const needsAuctionSubscription =
      newMode.includes("Subasta") || newMode.includes("Live");

    if (needsAuctionSubscription && API_URL) {
      const subData = await refreshSubscriptionAccess(emailToCheck);
      if (!subData?.canCreateAuction) {
        setPublishError(
          "Para publicar en modalidad Subasta o Live necesitas una suscripción activa de subastador pagada con PayPal y validación del administrador."
        );
        return;
      }
    }

    const createdItem = {
      id: `pub-${Date.now()}`,
      title: newTitle.trim(),
      category: newCategory,
      mode: newMode,
      listingFormat:
        newMode === "Mejor oferta"
          ? "BEST_OFFER"
          : newMode === "Compra directa y Mejor oferta"
          ? "BUY_IT_NOW_AND_OFFER"
          : newMode === "Venta directa"
          ? "BUY_IT_NOW"
          : "AUCTION",
      allowsBestOffer: newMode.includes("oferta") || newMode.includes("Oferta"),
      minOfferUsd: parsedMinOffer ? parsedMinOffer / country.rate : null,
      condition: newCondition,
      brand: newBrand.trim(),
      materialOrSpec:
        newSpec.trim() || `Publicado para ${country.name} (${country.currency})`,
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
      detail: `Alta de "${createdItem.title}" (${createdItem.mode}) en "${createdItem.category}" (${country.currency}).`,
    });

    setNewTitle("");
    setNewBrand("");
    setNewSpec("");
    setNewPriceLocal("");
    setNewMinOfferLocal("");
    setNewShippingLocal("0");
    setNewPaypalAccount("");
    setAiDraftResult(null);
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
          actor: DEFAULT_ADMIN_EMAIL,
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
          actor: DEFAULT_ADMIN_EMAIL,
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
    { id: "subscriptions", label: "Suscripciones", icon: Crown },
    { id: "live", label: "SubastaLatam Live", icon: Radio, isLive: true },
    { id: "offers", label: "Ofertas y Bitácora", icon: MessageSquare },
    { id: "purchases", label: "Mis compras", icon: PackageCheck },
    { id: "rentals", label: "Alquiler y Casas", icon: Building2 },
    { id: "publish", label: "Publicar", icon: PlusCircle },
    { id: "carriers", label: "Transporte", icon: Truck },
    { id: "support", label: "Soporte y Bitácoras", icon: Headphones },
    { id: "admin", label: "Admin", icon: LayoutDashboard },
  ];

  const headerLabel = currentUser
    ? getUserDisplayName(currentUser).split(" ")[0] || "Cuenta"
    : "Registro / SSO";

  return (
    <div className="sl-shell">
      <header className="sl-header">
        <div className="sl-container sl-header-top">
          <button onClick={() => setView("marketplace")} className="sl-brand">
            <span className="sl-logo-badge">SL</span>
            <span className="sl-brand-name">
              Subasta<span>Latam</span>
            </span>
            <span className="sl-currency-pill">
              <Globe size={13} />
              {country.currency}
            </span>
          </button>

          <div className="sl-header-actions">
            <label className="sl-country-box">
              <span>{country.flag}</span>
              <select
                value={countryCode}
                onChange={(e) => {
                  setCountryCode(e.target.value);
                  setCheckoutAmountUsd(null);
                  setPaymentSuccess(false);
                }}
                aria-label="Seleccionar país de Latinoamérica, Centroamérica, México o el Caribe"
                className="sl-country-select"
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
              className="sl-btn sl-btn-light"
            >
              <UserPlus size={14} />
              <span>{headerLabel}</span>
            </button>

            <button
              onClick={() => setView("subscriptions")}
              className="sl-btn sl-btn-primary"
            >
              <Wallet size={14} />
              <span>Suscribirse</span>
            </button>
          </div>
        </div>

        <div className="sl-nav-wrap">
          <nav className="sl-container sl-nav">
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
                  className={`sl-nav-btn ${isActive ? "is-active" : ""} ${
                    tab.isLive ? "is-live" : ""
                  }`}
                >
                  {Icon && <Icon size={14} />}
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      <main className="sl-main">
        <div className="sl-container">
          {view === "subscriptions" && (
            <div className="sl-stack">
              <div className="sl-panel sl-stack" style={{ gap: 14 }}>
                <div>
                  <p className="sl-card-cat" style={{ color: "var(--accent)" }}>
                    Planes para Clientes Subastadores · {country.flag} {country.name} (
                    {country.currency})
                  </p>
                  <h1 className="sl-section-title">
                    Activa tu suscripción con PayPal para crear subastas
                  </h1>
                  <p className="sl-section-sub">
                    Estado actual: <strong>{subscriptionAccess.status}</strong>
                    {subscriptionAccess.planCode
                      ? ` · Plan: ${subscriptionAccess.planCode}`
                      : ""}
                  </p>
                </div>

                {!API_URL && (
                  <div
                    className="sl-panel"
                    style={{
                      padding: 12,
                      background: "#fffbeb",
                      borderColor: "#fcd34d",
                      color: "#92400e",
                      fontSize: 12,
                    }}
                  >
                    Configura <code>VITE_API_URL</code> en tu servicio frontend de Render
                    apuntando a tu backend para procesar suscripciones reales con PayPal.
                  </div>
                )}

                {subStatusMessage && (
                  <div
                    className="sl-panel"
                    style={{
                      padding: 12,
                      background: "#eff6ff",
                      borderColor: "#bfdbfe",
                      color: "#1e3a8a",
                      fontSize: 12.5,
                    }}
                  >
                    {subStatusMessage}
                  </div>
                )}

                <div className="sl-grid-2" style={{ gap: 12 }}>
                  <div>
                    <label
                      className="sl-card-meta"
                      style={{ display: "block", fontWeight: 700, marginBottom: 5 }}
                    >
                      Nombre completo o negocio *
                    </label>
                    <input
                      type="text"
                      value={subFullName}
                      onChange={(e) => setSubFullName(e.target.value)}
                      placeholder="Nombre del cliente subastador"
                      className="sl-input"
                    />
                  </div>
                  <div>
                    <label
                      className="sl-card-meta"
                      style={{ display: "block", fontWeight: 700, marginBottom: 5 }}
                    >
                      Correo electrónico *
                    </label>
                    <input
                      type="email"
                      value={subEmail}
                      onChange={(e) => setSubEmail(e.target.value)}
                      placeholder="cliente@correo.com"
                      className="sl-input"
                    />
                  </div>
                </div>

                <div>
                  <button
                    type="button"
                    onClick={() => refreshSubscriptionAccess(subEmail)}
                    className="sl-btn sl-btn-light"
                  >
                    Verificar estado de suscripción
                  </button>
                </div>
              </div>

              <div className="sl-grid-2" style={{ gap: 20 }}>
                {SELLER_PLANS.map((plan) => (
                  <article key={plan.code} className="sl-card">
                    <div className="sl-card-body">
                      <p className="sl-card-cat">{plan.code}</p>
                      <h2 className="sl-card-title" style={{ fontSize: 18 }}>
                        {plan.name}
                      </h2>
                      <p className="sl-card-desc">{plan.description}</p>
                      <p className="sl-card-meta">
                        Máximo subastas activas: <strong>{plan.maxActiveAuctions}</strong> ·
                        Live: <strong>{plan.allowsLive ? "Incluido" : "No incluido"}</strong>
                      </p>
                    </div>
                    <div className="sl-card-foot">
                      <p className="sl-price-label">Tarifa mensual en {country.currency}</p>
                      <p className="sl-price">
                        {formatCountryMoney(plan.priceUsd, country)}
                      </p>
                      <button
                        type="button"
                        disabled={isSubscribing}
                        onClick={() => handleStartSellerSubscription(plan.code)}
                        className="sl-btn sl-btn-primary"
                        style={{ width: "100%" }}
                      >
                        <Wallet size={14} />
                        {isSubscribing
                          ? "Redirigiendo a PayPal..."
                          : `Suscribirse con PayPal (${plan.name})`}
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            </div>
          )}

          {view === "marketplace" && (
            <div className="sl-stack">
              <section className="sl-hero">
                <div>
                  <div className="sl-hero-tag">
                    <Sparkles size={14} />
                    <span>
                      {country.region} · {country.flag} {country.name} · Pagos en{" "}
                      {country.currency} con PayPal
                    </span>
                  </div>
                  <h1>
                    Subastas, Live, Mejor Oferta, Vehículos, Moda y Casas en{" "}
                    <span>{country.name}</span>
                  </h1>
                  <p>
                    Compra directa, puja en tiempo real con cobro automático en Live,
                    negocia con <strong>Mejor oferta</strong> y gestiona envíos en{" "}
                    <strong>
                      {country.symbol} ({country.currency})
                    </strong>{" "}
                    con control antifraude por país y validación administrativa.
                  </p>
                  <div className="sl-hero-actions">
                    <button
                      onClick={() => setView("live")}
                      className="sl-btn sl-btn-live"
                    >
                      <Radio size={15} />
                      Entrar a Live ({country.code})
                    </button>
                    <button
                      onClick={() => setView("offers")}
                      className="sl-btn sl-btn-light"
                    >
                      <MessageSquare size={15} />
                      Ofertas y Bitácora
                    </button>
                    <button
                      onClick={() => {
                        setPublishError("");
                        setPublishSuccess("");
                        setView("publish");
                      }}
                      className="sl-btn sl-btn-ghost-white"
                    >
                      Publicar lote
                    </button>
                  </div>
                </div>

                <div className="sl-hero-stats">
                  <div className="sl-stat-card">
                    <p className="sl-stat-label">Moneda local activa</p>
                    <p className="sl-stat-value">
                      {country.symbol} · {country.currency}
                    </p>
                    <p className="sl-stat-sub">Conversión automática por país</p>
                  </div>
                  <div className="sl-stat-card">
                    <p className="sl-stat-label">Estado de validación</p>
                    <p className="sl-stat-value">{accessState.account_status}</p>
                    <p className="sl-stat-sub">
                      {accessState.can_buy
                        ? "Compra y ofertas habilitadas"
                        : "Requiere validación admin para comprar"}
                    </p>
                  </div>
                  <div className="sl-stat-card">
                    <p className="sl-stat-label">Logística regional</p>
                    <p className="sl-stat-value">Couriers {country.code}</p>
                    <p className="sl-stat-sub">Requisitos verificados por país</p>
                  </div>
                </div>
              </section>

              <section className="sl-panel sl-stack" style={{ gap: 12 }}>
                <div className="sl-search-row">
                  <div className="sl-search-wrap">
                    <Search size={16} className="sl-search-icon" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder={`Buscar vehículos, ropa, servicios, casas o subastas en ${country.name} (${country.currency})...`}
                      className="sl-input sl-input-search"
                    />
                  </div>
                  {(searchQuery ||
                    selectedFormatFilter !== "ALL" ||
                    selectedConditionFilter !== "ALL" ||
                    maxPriceLocalFilter) && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery("");
                        setSelectedFormatFilter("ALL");
                        setSelectedConditionFilter("ALL");
                        setMaxPriceLocalFilter("");
                      }}
                      className="sl-btn sl-btn-light"
                    >
                      Limpiar filtros
                    </button>
                  )}
                </div>

                <div className="sl-grid-3" style={{ gap: 10 }}>
                  <select
                    value={selectedFormatFilter}
                    onChange={(e) => setSelectedFormatFilter(e.target.value)}
                    aria-label="Filtrar por modalidad de compra"
                    className="sl-select"
                  >
                    <option value="ALL">Modalidad: Todas</option>
                    <option value="Subasta / Live">Subasta / Live</option>
                    <option value="Venta directa">Compra directa / PayPal</option>
                    <option value="Mejor oferta">Mejor oferta</option>
                    <option value="Compra directa y Mejor oferta">
                      Compra directa y Mejor oferta
                    </option>
                    <option value="Alquiler">Alquiler</option>
                  </select>

                  <select
                    value={selectedConditionFilter}
                    onChange={(e) => setSelectedConditionFilter(e.target.value)}
                    aria-label="Filtrar por condición"
                    className="sl-select"
                  >
                    <option value="ALL">Condición: Todas</option>
                    <option value="Nuevo">Nuevo</option>
                    <option value="Usado">Usado</option>
                    <option value="Disponible">Disponible / Servicio</option>
                  </select>

                  <input
                    type="number"
                    step="any"
                    value={maxPriceLocalFilter}
                    onChange={(e) => setMaxPriceLocalFilter(e.target.value)}
                    placeholder={`Precio máximo (${country.currency})`}
                    className="sl-input"
                  />
                </div>

                <div className="sl-cats">
                  {CATEGORIES.map((cat) => (
                    <button
                      key={cat}
                      onClick={() => setSelectedCategory(cat)}
                      className={`sl-cat-btn ${
                        selectedCategory === cat ? "is-active" : ""
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              </section>

              <section>
                <div className="sl-section-head">
                  <div>
                    <h2 className="sl-section-title">
                      Publicaciones en {country.flag} {country.name}
                    </h2>
                    <p className="sl-section-sub">
                      {filteredListings.length} publicación(es) disponible(s) · Precios en{" "}
                      <strong>{country.currency}</strong>
                    </p>
                  </div>
                </div>

                <div className="sl-grid-3">
                  {filteredListings.map((item) => {
                    const bidUsd = activeBidByItem[item.id] || item.basePriceUsd;
                    const isWatched = watchlist.includes(item.id);
                    return (
                      <article key={item.id} className="sl-card">
                        <div>
                          <div className="sl-card-media">
                            <img src={item.image} alt={item.title} />
                            <div className="sl-badges">
                              <span className="sl-badge">{item.mode}</span>
                              <span
                                className={`sl-badge ${
                                  item.status === "LIVE"
                                    ? "sl-badge-live"
                                    : "sl-badge-ok"
                                }`}
                              >
                                {item.status}
                              </span>
                            </div>
                            <button
                              onClick={() => toggleWatchlist(item.id)}
                              aria-label="Guardar en seguimiento"
                              className="sl-fav-btn"
                            >
                              <Heart
                                size={15}
                                color={isWatched ? "#e11d48" : "#334155"}
                                fill={isWatched ? "#e11d48" : "none"}
                              />
                            </button>
                          </div>

                          <div className="sl-card-body">
                            <p className="sl-card-cat">
                              {item.category} · {country.code}
                            </p>
                            <h3 className="sl-card-title">{item.title}</h3>
                            <p className="sl-card-desc">{item.materialOrSpec}</p>
                            <p className="sl-card-meta">
                              {item.timeLeft} · {item.brand}
                            </p>
                          </div>
                        </div>

                        <div className="sl-card-foot">
                          <p className="sl-price-label">
                            {item.unitLabel
                              ? `Tarifa por ${item.unitLabel}`
                              : "Precio / Puja actual"}
                          </p>
                          <p className="sl-price">
                            {formatCountryMoney(bidUsd, country)}
                          </p>
                          <div className="sl-card-actions">
                            <button
                              onClick={() => {
                                setSelectedItemId(item.id);
                                setOfferFeedback("");
                                setView("item");
                              }}
                              className="sl-btn sl-btn-dark"
                            >
                              Ver / Ofertar
                            </button>
                            <button
                              onClick={() => {
                                setSelectedItemId(item.id);
                                setView("live");
                              }}
                              className="sl-btn sl-btn-live"
                            >
                              Live
                            </button>
                            <button
                              onClick={() => openCheckoutForItem(item, null)}
                              className="sl-btn sl-btn-primary"
                            >
                              PayPal
                            </button>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            </div>
          )}

          {view === "item" && (
            <div className="sl-stack">
              <button
                onClick={() => setView("marketplace")}
                className="sl-btn sl-btn-light"
                style={{ width: "fit-content" }}
              >
                <ArrowLeft size={15} />
                Volver al Marketplace
              </button>

              <div className="sl-panel sl-grid-2" style={{ gap: 28, padding: 24 }}>
                <div className="sl-card-media" style={{ height: 360, borderRadius: 14 }}>
                  <img src={selectedItem.image} alt={selectedItem.title} />
                </div>
                <div className="sl-stack" style={{ gap: 14, justifyContent: "space-between" }}>
                  <div>
                    <span className="sl-currency-pill">
                      {selectedItem.category} · {selectedItem.mode} · {country.name}
                    </span>
                    <h1 style={{ margin: "12px 0 8px", fontSize: 24, fontWeight: 900 }}>
                      {selectedItem.title}
                    </h1>
                    <p style={{ margin: 0, color: "var(--muted)", fontSize: 13.5 }}>
                      {selectedItem.materialOrSpec}
                    </p>
                    <div
                      className="sl-panel"
                      style={{ marginTop: 14, background: "var(--surface-soft)" }}
                    >
                      <p className="sl-price-label">Valor en {country.currency}</p>
                      <p className="sl-price" style={{ margin: "4px 0 0", fontSize: 22 }}>
                        {formatCountryMoney(currentBidUsd, country)}
                      </p>
                    </div>
                  </div>

                  {!accessState.can_buy && (
                    <div
                      className="sl-panel"
                      style={{
                        padding: 12,
                        background: "#fffbeb",
                        borderColor: "#fcd34d",
                        color: "#92400e",
                        fontSize: 12,
                      }}
                    >
                      <Lock size={14} style={{ display: "inline", marginRight: 6 }} />
                      Puedes ver la publicación, pero para comprar o enviar una oferta tu
                      registro debe estar aprobado por el administrador.
                    </div>
                  )}

                  <form
                    onSubmit={handleSendBestOffer}
                    className="sl-panel sl-stack"
                    style={{ gap: 8, background: "var(--surface-soft)" }}
                  >
                    <strong style={{ fontSize: 13 }}>Mejor oferta al vendedor</strong>
                    <div className="sl-grid-2" style={{ gap: 8 }}>
                      <input
                        type="number"
                        step="any"
                        value={offerAmountInput}
                        onChange={(e) => setOfferAmountInput(e.target.value)}
                        placeholder={`Tu oferta (${country.currency})`}
                        className="sl-input"
                      />
                      <input
                        type="number"
                        min="1"
                        value={offerQtyInput}
                        onChange={(e) => setOfferQtyInput(e.target.value)}
                        placeholder="Cantidad"
                        className="sl-input"
                      />
                    </div>
                    <input
                      type="text"
                      value={offerMsgInput}
                      onChange={(e) => setOfferMsgInput(e.target.value)}
                      placeholder="Mensaje opcional para el vendedor..."
                      className="sl-input"
                    />
                    <button type="submit" className="sl-btn sl-btn-dark">
                      Enviar oferta y notificar al vendedor
                    </button>
                    {offerFeedback && (
                      <p className="sl-card-meta" style={{ color: "var(--brand)" }}>
                        {offerFeedback}
                      </p>
                    )}
                  </form>

                  <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                    <button
                      onClick={() => setView("live")}
                      className="sl-btn sl-btn-live"
                    >
                      Entrar a SubastaLatam Live
                    </button>
                    <button
                      onClick={() => openCheckoutForItem(selectedItem, null)}
                      className="sl-btn sl-btn-primary"
                    >
                      Comprar ya con PayPal ({country.currency})
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {view === "offers" && (
            <div className="sl-grid-2" style={{ gap: 20 }}>
              <div className="sl-panel sl-stack" style={{ gap: 12 }}>
                <h1 style={{ margin: 0, fontSize: 18, fontWeight: 900 }}>
                  Ofertas recibidas y enviadas
                </h1>
                {offerFeedback && (
                  <div
                    className="sl-panel"
                    style={{
                      padding: 10,
                      background: "#eff6ff",
                      borderColor: "#bfdbfe",
                      fontSize: 12,
                    }}
                  >
                    {offerFeedback}
                  </div>
                )}
                {offersList.length === 0 ? (
                  <p className="sl-card-desc">
                    Aún no hay ofertas cargadas para {activeActorEmail}. Envía una oferta
                    desde un lote o verifica tu sesión aprobada.
                  </p>
                ) : (
                  offersList.map((of) => (
                    <div
                      key={of.id}
                      style={{
                        padding: 12,
                        borderRadius: 12,
                        border: "1px solid var(--line)",
                        background: "var(--surface-soft)",
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: 10,
                        fontSize: 12,
                      }}
                    >
                      <div>
                        <strong>
                          #{of.id} · {of.listing_title || `Lote #${of.listing_id}`}
                        </strong>
                        <div className="sl-card-meta">
                          Monto:{" "}
                          <strong>
                            {of.currency_code} {of.offer_amount}
                          </strong>{" "}
                          · Cant: {of.quantity} · Estado:{" "}
                          <strong>{of.status}</strong>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleOpenOfferTimeline(of.id)}
                        className="sl-btn sl-btn-light"
                      >
                        <History size={13} /> Bitácora
                      </button>
                    </div>
                  ))
                )}
              </div>

              <div className="sl-panel sl-stack" style={{ gap: 12 }}>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 8,
                    flexWrap: "wrap",
                  }}
                >
                  <h2 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>
                    Bitácora de ofertas y contraofertas
                  </h2>
                  {activeOfferTimeline && (
                    <button
                      type="button"
                      disabled={aiLoadingTask === "OFFER_COUNTER"}
                      onClick={handleAiOfferCounter}
                      className="sl-btn sl-btn-light"
                    >
                      <Sparkles size={13} />
                      {aiLoadingTask === "OFFER_COUNTER"
                        ? "Analizando..."
                        : "Sugerir contraoferta IA"}
                    </button>
                  )}
                </div>

                {aiOfferResult && (
                  <div
                    className="sl-panel"
                    style={{
                      padding: 10,
                      background: "#eff6ff",
                      borderColor: "#bfdbfe",
                      fontSize: 12,
                    }}
                  >
                    {aiOfferResult.error || (
                      <>
                        <strong>IA ({aiOfferResult.source || "local"}):</strong>{" "}
                        {aiOfferResult.summary || aiOfferResult.note}
                        {aiOfferResult.negotiationTip && (
                          <div className="sl-card-meta" style={{ marginTop: 4 }}>
                            {aiOfferResult.negotiationTip}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )}

                {!activeOfferTimeline ? (
                  <p className="sl-card-desc">
                    Selecciona una oferta para ver su historial y contraofertar.
                  </p>
                ) : (
                  <>
                    <div
                      className="sl-panel"
                      style={{
                        padding: 10,
                        background: "var(--surface-soft)",
                        fontSize: 12,
                      }}
                    >
                      Oferta #{activeOfferTimeline.offer.id} · Estado:{" "}
                      <strong>{activeOfferTimeline.offer.status}</strong> · Monto actual:{" "}
                      <strong>
                        {activeOfferTimeline.offer.currency_code}{" "}
                        {activeOfferTimeline.offer.offer_amount}
                      </strong>
                    </div>

                    <div className="sl-stack" style={{ gap: 8 }}>
                      {(activeOfferTimeline.timeline || []).map((ev) => (
                        <div
                          key={ev.id}
                          style={{
                            padding: 10,
                            borderRadius: 10,
                            border: "1px solid var(--line)",
                            fontSize: 12,
                          }}
                        >
                          <strong>{ev.action_type}</strong> ({ev.actor_role}) —{" "}
                          {ev.amount
                            ? `${activeOfferTimeline.offer.currency_code} ${ev.amount}`
                            : ""}
                          {ev.note ? ` · "${ev.note}"` : ""}
                        </div>
                      ))}
                    </div>

                    <form
                      onSubmit={handleSendCounterOffer}
                      className="sl-stack"
                      style={{ gap: 8 }}
                    >
                      <div className="sl-grid-2" style={{ gap: 8 }}>
                        <input
                          type="number"
                          step="any"
                          value={counterAmountInput}
                          onChange={(e) => setCounterAmountInput(e.target.value)}
                          placeholder="Monto contraoferta"
                          className="sl-input"
                        />
                        <input
                          type="text"
                          value={counterNoteInput}
                          onChange={(e) => setCounterNoteInput(e.target.value)}
                          placeholder="Nota de contraoferta"
                          className="sl-input"
                        />
                      </div>
                      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                        <button type="submit" className="sl-btn sl-btn-dark">
                          Enviar contraoferta
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRespondOffer("ACCEPT")}
                          className="sl-btn sl-btn-primary"
                        >
                          Aceptar oferta
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRespondOffer("REJECT")}
                          className="sl-btn sl-btn-light"
                        >
                          Rechazar
                        </button>
                      </div>
                    </form>
                  </>
                )}
              </div>
            </div>
          )}

          {view === "purchases" && (
            <BuyerPurchasesTracking currentUser={currentUser} />
          )}

          {view === "live" && (
            <div className="sl-grid-3" style={{ gap: 20 }}>
              <div className="sl-panel sl-stack" style={{ gap: 12, height: "fit-content" }}>
                <span className="sl-card-cat" style={{ color: "var(--live)" }}>
                  SubastaLatam Live · {country.flag} {country.name}
                </span>
                <h2 style={{ margin: 0, fontSize: 18, fontWeight: 900 }}>
                  @{country.hostName}
                </h2>
                <p className="sl-card-desc">{country.eventTitle}</p>
                <div
                  className="sl-panel"
                  style={{ padding: 12, background: "var(--surface-soft)" }}
                >
                  <p className="sl-card-meta">
                    <strong>Moneda:</strong> {country.currency}
                  </p>
                  <p className="sl-card-meta" style={{ marginTop: 4 }}>
                    <strong>PayPal:</strong> {country.paypalAccount}
                  </p>
                </div>

                <form
                  onSubmit={handleSettleLiveWinner}
                  className="sl-stack"
                  style={{ gap: 8 }}
                >
                  <label className="sl-card-meta" style={{ fontWeight: 700 }}>
                    Cobro automático al ganador (ID usuario)
                  </label>
                  <input
                    type="number"
                    value={winnerUserIdInput}
                    onChange={(e) => setWinnerUserIdInput(e.target.value)}
                    placeholder="ID usuario ganador"
                    className="sl-input"
                  />
                  <button type="submit" className="sl-btn sl-btn-primary">
                    Cobrar lote ganado automáticamente
                  </button>
                  {settleMessage && <p className="sl-card-meta">{settleMessage}</p>}
                </form>

                <button
                  onClick={() => setView("marketplace")}
                  className="sl-btn sl-btn-light"
                >
                  Volver al Marketplace
                </button>
              </div>

              <div
                className="sl-panel"
                style={{
                  background: "#0f172a",
                  color: "#ffffff",
                  padding: 0,
                  overflow: "hidden",
                }}
              >
                <div className="sl-card-media" style={{ height: 220 }}>
                  <img src={selectedItem.image} alt={selectedItem.title} />
                </div>
                <div style={{ padding: 16 }} className="sl-stack">
                  <div>
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        fontSize: 12,
                      }}
                    >
                      <span className="sl-badge sl-badge-live">
                        {selectedItem.timeLeft}
                      </span>
                      <strong style={{ color: "#34d399" }}>
                        {formatCountryMoney(currentBidUsd, country)}
                      </strong>
                    </div>
                    <h1 style={{ margin: "10px 0 6px", fontSize: 15, fontWeight: 800 }}>
                      {selectedItem.title}
                    </h1>
                    {captionsEnabled && (
                      <p
                        style={{
                          margin: "8px 0 0",
                          padding: 10,
                          borderRadius: 10,
                          background: "rgba(255,255,255,0.08)",
                          color: "#fde68a",
                          fontSize: 12,
                        }}
                      >
                        Subtítulos: Subasta activa en {country.currency} con PayPal.
                      </p>
                    )}
                  </div>

                  <form onSubmit={handlePlaceBid} style={{ display: "flex", gap: 8 }}>
                    <input
                      type="number"
                      step="any"
                      value={maxBidInput}
                      onChange={(e) => setMaxBidInput(e.target.value)}
                      placeholder={`Puja máxima (${country.currency})`}
                      className="sl-input"
                    />
                    <button type="submit" className="sl-btn sl-btn-accent">
                      Pujar
                    </button>
                  </form>

                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(4, 1fr)",
                      gap: 6,
                    }}
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setLiveModal(liveModal === "items" ? null : "items")
                      }
                      className="sl-btn sl-btn-ghost-white"
                    >
                      Lotes
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setLiveModal(liveModal === "wallet" ? null : "wallet")
                      }
                      className="sl-btn sl-btn-ghost-white"
                    >
                      PayPal
                    </button>
                    <button
                      type="button"
                      onClick={() => setCaptionsEnabled((v) => !v)}
                      className="sl-btn sl-btn-ghost-white"
                    >
                      Subs
                    </button>
                    <button
                      type="button"
                      onClick={() => openCheckoutForItem(selectedItem, null)}
                      className="sl-btn sl-btn-primary"
                    >
                      Pagar
                    </button>
                  </div>

                  {liveModal === "items" && (
                    <div className="sl-stack" style={{ gap: 6 }}>
                      {listings.map((it) => (
                        <button
                          key={it.id}
                          type="button"
                          onClick={() => {
                            setSelectedItemId(it.id);
                            setLiveModal(null);
                          }}
                          className="sl-btn sl-btn-ghost-white"
                          style={{ justifyContent: "space-between", textAlign: "left" }}
                        >
                          <span>{it.title}</span>
                          <span>
                            {formatCountryMoney(
                              activeBidByItem[it.id] || it.basePriceUsd,
                              country
                            )}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}

                  {liveModal === "wallet" && (
                    <div style={{ fontSize: 12, color: "#cbd5e1" }}>
                      Cuenta PayPal activa: <strong>{country.paypalAccount}</strong>
                    </div>
                  )}
                </div>
              </div>

              <div className="sl-panel sl-stack" style={{ justifyContent: "space-between" }}>
                <div className="sl-stack" style={{ gap: 10 }}>
                  <h2 style={{ margin: 0, fontSize: 15, fontWeight: 800 }}>
                    Chat en vivo ({country.name})
                  </h2>
                  {liveChatMessages.map((m, idx) => (
                    <div
                      key={idx}
                      style={{
                        padding: 10,
                        borderRadius: 10,
                        background: "var(--surface-soft)",
                        border: "1px solid var(--line)",
                        fontSize: 12,
                      }}
                    >
                      <strong>{m.user}:</strong> {m.text}
                    </div>
                  ))}
                </div>

                <form onSubmit={handleSendLiveChat} style={{ display: "flex", gap: 8 }}>
                  <input
                    type="text"
                    value={liveChatInput}
                    onChange={(e) => setLiveChatInput(e.target.value)}
                    placeholder="Escribe un mensaje..."
                    className="sl-input"
                  />
                  <button type="submit" className="sl-btn sl-btn-dark">
                    Enviar
                  </button>
                </form>
              </div>
            </div>
          )}

          {view === "rentals" && (
            <RentalAndRealEstate
              country={country}
              listings={listings}
              onPayPalReserve={(unit, totalUsd) => openCheckoutForItem(unit, totalUsd)}
              onLogEvent={addLog}
              accessState={accessState}
            />
          )}

          {view === "publish" && (
            <form
              onSubmit={handlePublishListing}
              className="sl-panel sl-stack"
              style={{ maxWidth: 760, margin: "0 auto" }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "flex-start",
                  gap: 12,
                  flexWrap: "wrap",
                }}
              >
                <div>
                  <p className="sl-card-cat" style={{ color: "var(--accent)" }}>
                    Alta y Validación · {country.flag} {country.name} (
                    {country.currency})
                  </p>
                  <h1 className="sl-section-title">
                    Agregar publicación (Subasta, Live, Venta directa, Mejor oferta o
                    Alquiler)
                  </h1>
                </div>
                <button
                  type="button"
                  disabled={aiLoadingTask === "LISTING_DRAFT"}
                  onClick={handleAiListingDraft}
                  className="sl-btn sl-btn-light"
                >
                  <Sparkles size={14} />
                  {aiLoadingTask === "LISTING_DRAFT"
                    ? "Redactando..."
                    : "Asistir borrador IA"}
                </button>
              </div>

              {aiDraftResult && (
                <div
                  className="sl-panel"
                  style={{
                    padding: 12,
                    background: "#eff6ff",
                    borderColor: "#bfdbfe",
                    fontSize: 12,
                  }}
                >
                  {aiDraftResult.error || (
                    <>
                      <strong>IA ({aiDraftResult.source || "local"}):</strong>{" "}
                      {aiDraftResult.shippingTip || aiDraftResult.note}
                    </>
                  )}
                </div>
              )}

              {publishError && (
                <div
                  className="sl-panel"
                  style={{
                    background: "#fff1f2",
                    borderColor: "#fecdd3",
                    color: "#9f1239",
                    fontSize: 12.5,
                  }}
                >
                  {publishError}
                </div>
              )}

              {publishSuccess && (
                <div
                  className="sl-panel"
                  style={{
                    background: "#ecfdf5",
                    borderColor: "#a7f3d0",
                    color: "#065f46",
                    fontSize: 12.5,
                  }}
                >
                  <CheckCircle2 size={15} /> {publishSuccess}
                </div>
              )}

              <div>
                <label
                  className="sl-card-meta"
                  style={{ display: "block", fontWeight: 700, marginBottom: 5 }}
                >
                  Título de la publicación *
                </label>
                <input
                  type="text"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="Ej. Vehículo, prenda, casa de playa o servicio"
                  className="sl-input"
                />
              </div>

              <div className="sl-grid-3" style={{ gap: 12 }}>
                <div>
                  <label
                    className="sl-card-meta"
                    style={{ display: "block", fontWeight: 700, marginBottom: 5 }}
                  >
                    Categoría
                  </label>
                  <select
                    value={newCategory}
                    onChange={(e) => setNewCategory(e.target.value)}
                    className="sl-select"
                  >
                    {CATEGORIES.filter((c) => c !== "Todos").map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    className="sl-card-meta"
                    style={{ display: "block", fontWeight: 700, marginBottom: 5 }}
                  >
                    Modalidad
                  </label>
                  <select
                    value={newMode}
                    onChange={(e) => setNewMode(e.target.value)}
                    className="sl-select"
                  >
                    <option value="Subasta / Live">Subasta / Live</option>
                    <option value="Venta directa">Venta directa</option>
                    <option value="Mejor oferta">Mejor oferta</option>
                    <option value="Compra directa y Mejor oferta">
                      Compra directa y Mejor oferta
                    </option>
                    <option value="Alquiler">Alquiler</option>
                  </select>
                </div>

                <div>
                  <label
                    className="sl-card-meta"
                    style={{ display: "block", fontWeight: 700, marginBottom: 5 }}
                  >
                    Condición
                  </label>
                  <input
                    type="text"
                    value={newCondition}
                    onChange={(e) => setNewCondition(e.target.value)}
                    className="sl-input"
                  />
                </div>
              </div>

              <div className="sl-grid-2" style={{ gap: 12 }}>
                <div>
                  <label
                    className="sl-card-meta"
                    style={{ display: "block", fontWeight: 700, marginBottom: 5 }}
                  >
                    Marca o vendedor *
                  </label>
                  <input
                    type="text"
                    value={newBrand}
                    onChange={(e) => setNewBrand(e.target.value)}
                    placeholder="Marca o tienda"
                    className="sl-input"
                  />
                </div>
                <div>
                  <label
                    className="sl-card-meta"
                    style={{ display: "block", fontWeight: 700, marginBottom: 5 }}
                  >
                    Especificaciones
                  </label>
                  <input
                    type="text"
                    value={newSpec}
                    onChange={(e) => setNewSpec(e.target.value)}
                    placeholder="Detalles, talla, año, habitaciones..."
                    className="sl-input"
                  />
                </div>
              </div>

              <div className="sl-grid-2" style={{ gap: 12 }}>
                <div>
                  <label
                    className="sl-card-meta"
                    style={{ display: "block", fontWeight: 700, marginBottom: 5 }}
                  >
                    Precio / tarifa ({country.currency}) *
                  </label>
                  <input
                    type="number"
                    step="any"
                    value={newPriceLocal}
                    onChange={(e) => setNewPriceLocal(e.target.value)}
                    placeholder={`Monto en ${country.symbol}`}
                    className="sl-input"
                  />
                </div>
                <div>
                  <label
                    className="sl-card-meta"
                    style={{ display: "block", fontWeight: 700, marginBottom: 5 }}
                  >
                    Oferta mínima ({country.currency}, opcional)
                  </label>
                  <input
                    type="number"
                    step="any"
                    value={newMinOfferLocal}
                    onChange={(e) => setNewMinOfferLocal(e.target.value)}
                    placeholder="Mínimo aceptado en Mejor oferta"
                    className="sl-input"
                  />
                </div>
              </div>

              <div className="sl-grid-2" style={{ gap: 12 }}>
                <div>
                  <label
                    className="sl-card-meta"
                    style={{ display: "block", fontWeight: 700, marginBottom: 5 }}
                  >
                    Envío ({country.currency})
                  </label>
                  <input
                    type="number"
                    step="any"
                    value={newShippingLocal}
                    onChange={(e) => setNewShippingLocal(e.target.value)}
                    className="sl-input"
                  />
                </div>
                <div>
                  <label
                    className="sl-card-meta"
                    style={{ display: "block", fontWeight: 700, marginBottom: 5 }}
                  >
                    Correo PayPal *
                  </label>
                  <input
                    type="email"
                    value={newPaypalAccount}
                    onChange={(e) => setNewPaypalAccount(e.target.value)}
                    placeholder={country.paypalAccount}
                    className="sl-input"
                  />
                </div>
              </div>

              <button type="submit" className="sl-btn sl-btn-accent">
                Validar y publicar en {country.name}
              </button>
            </form>
          )}

          {view === "auth" && (
            <div className="sl-stack" style={{ maxWidth: 960, margin: "0 auto", gap: 20 }}>
              <div className="sl-grid-2" style={{ gap: 20 }}>
                <div
                  className="sl-panel sl-stack"
                  style={{ gap: 12, height: "fit-content" }}
                >
                  <h1 style={{ margin: 0, fontSize: 18, fontWeight: 900 }}>
                    Acceso SSO y Estado de Validación ({country.name})
                  </h1>
                  <p className="sl-card-desc">
                    El acceso operativo queda bloqueado hasta completar registro por país,
                    suscripción (si aplica) y aprobación de{" "}
                    <strong>{DEFAULT_ADMIN_EMAIL}</strong>.
                  </p>
                  {authMessage && (
                    <div
                      className="sl-panel"
                      style={{
                        padding: 12,
                        background: "#eff6ff",
                        borderColor: "#bfdbfe",
                        fontSize: 12,
                      }}
                    >
                      {authMessage}
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => handleProviderLogin("Google Workspace")}
                    className="sl-btn sl-btn-light"
                  >
                    Continuar con Google Workspace
                  </button>
                  <button
                    type="button"
                    onClick={() => handleProviderLogin("Microsoft")}
                    className="sl-btn sl-btn-dark"
                  >
                    Continuar con Microsoft
                  </button>
                  {currentUser && (
                    <div
                      className="sl-panel"
                      style={{ padding: 12, background: "#f8fafc", fontSize: 12 }}
                    >
                      <strong>Cuenta:</strong> {getUserDisplayName(currentUser)} (
                      {currentUser.email}) · Estado:{" "}
                      <strong>{accessState.account_status}</strong> · Puede comprar:{" "}
                      <strong>{accessState.can_buy ? "Sí" : "No"}</strong>
                    </div>
                  )}

                  <form
                    onSubmit={handleSavePaymentMethod}
                    className="sl-stack"
                    style={{ gap: 8, marginTop: 6 }}
                  >
                    <strong style={{ fontSize: 13 }}>
                      Método de pago guardado para cobro automático en Live
                    </strong>
                    <select
                      value={paymentProviderInput}
                      onChange={(e) => setPaymentProviderInput(e.target.value)}
                      className="sl-select"
                    >
                      <option value="PAYPAL">PayPal autorizado</option>
                      <option value="CARD">Tarjeta crédito/débito tokenizada</option>
                    </select>
                    <input
                      type="text"
                      value={paymentRefInput}
                      onChange={(e) => setPaymentRefInput(e.target.value)}
                      placeholder="Token / referencia de autorización de pasarela"
                      className="sl-input"
                    />
                    <button type="submit" className="sl-btn sl-btn-light">
                      Guardar método de pago para Live
                    </button>
                  </form>
                </div>

                <form
                  onSubmit={handleRegisterSubmit}
                  className="sl-panel sl-stack"
                  style={{ gap: 12 }}
                >
                  <h2 style={{ margin: 0, fontSize: 18, fontWeight: 900 }}>
                    Registro antifraude por país ({country.flag} {country.name})
                  </h2>
                  <select
                    value={regRoleType}
                    onChange={(e) => setRegRoleType(e.target.value)}
                    className="sl-select"
                  >
                    <option value="BUYER">
                      Comprador (requiere validación para comprar)
                    </option>
                    <option value="SELLER_BASIC">
                      Vendedor Básico (suscripción + admin)
                    </option>
                    <option value="SELLER_LIVE_PRO">
                      Subastador Live Pro (suscripción + admin)
                    </option>
                    <option value="LOGISTICS_PROVIDER">
                      Empresa de logística (suscripción + admin)
                    </option>
                  </select>
                  <input
                    type="text"
                    value={regName}
                    onChange={(e) => setRegName(e.target.value)}
                    placeholder="Nombre completo o razón social *"
                    className="sl-input"
                  />
                  <input
                    type="email"
                    value={regEmail}
                    onChange={(e) => setRegEmail(e.target.value)}
                    placeholder="Correo electrónico *"
                    className="sl-input"
                  />
                  <input
                    type="text"
                    value={regTaxId}
                    onChange={(e) => setRegTaxId(e.target.value)}
                    placeholder={`NIT / DPI / RUC / RFC / Identificación (${country.code}) *`}
                    className="sl-input"
                  />
                  <input
                    type="text"
                    value={regPhone}
                    onChange={(e) => setRegPhone(e.target.value)}
                    placeholder="Teléfono de contacto"
                    className="sl-input"
                  />
                  <input
                    type="email"
                    value={regPaypal}
                    onChange={(e) => setRegPaypal(e.target.value)}
                    placeholder="Cuenta / correo PayPal"
                    className="sl-input"
                  />
                  <input
                    type="text"
                    value={regAddress}
                    onChange={(e) => setRegAddress(e.target.value)}
                    placeholder={`Dirección física verificable en ${country.name}`}
                    className="sl-input"
                  />
                  <button type="submit" className="sl-btn sl-btn-primary">
                    Enviar registro a validación antifraude
                  </button>
                </form>
              </div>
            </div>
          )}

          {view === "carriers" && (
            <CarrierRegistration
              country={country}
              carriers={carriers}
              selectedCarrierId={selectedCarrierId}
              onSelectCarrier={setSelectedCarrierId}
              onRegisterCarrier={(newCar) => setCarriers((prev) => [newCar, ...prev])}
              onLogEvent={addLog}
              apiUrl={API_URL}
              currentUser={currentUser}
              accessState={accessState}
            />
          )}

          {view === "support" && (
            <SupportAndLogs
              country={country}
              logs={logs}
              onLogEvent={addLog}
              tickets={tickets}
              onCreateTicket={(newTck) => setTickets((prev) => [newTck, ...prev])}
              currentUser={currentUser}
            />
          )}

          {view === "admin" && (
            <div className="sl-stack">
              <div className="sl-panel sl-section-head" style={{ marginBottom: 0 }}>
                <div>
                  <p className="sl-card-cat">
                    Control Antifraude y Moderación · Admin: {DEFAULT_ADMIN_EMAIL}
                  </p>
                  <h1 className="sl-section-title">Módulo de Administración</h1>
                </div>
                <div
                  style={{
                    display: "flex",
                    gap: 8,
                    flexWrap: "wrap",
                    fontSize: 12,
                    fontWeight: 700,
                  }}
                >
                  <span className="sl-currency-pill">
                    Solicitudes: {applications.length}
                  </span>
                  <span className="sl-currency-pill">
                    Publicaciones: {listings.length}
                  </span>
                  <span className="sl-currency-pill">Couriers: {carriers.length}</span>
                </div>
              </div>

              <AdminTrackingConsole
                currentUser={
                  currentUser || {
                    email: DEFAULT_ADMIN_EMAIL,
                    role_type: "ADMIN",
                  }
                }
              />

              {adminFeedback && (
                <div
                  className="sl-panel"
                  style={{
                    padding: 12,
                    background: "#eff6ff",
                    borderColor: "#bfdbfe",
                    fontSize: 12.5,
                  }}
                >
                  {adminFeedback}
                </div>
              )}

              <div className="sl-panel sl-stack" style={{ gap: 10 }}>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                  }}
                >
                  <h2 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>
                    Expedientes de registro por país y antifraude
                  </h2>
                  <button
                    type="button"
                    onClick={() => loadAdminApplications(DEFAULT_ADMIN_EMAIL)}
                    className="sl-btn sl-btn-light"
                  >
                    Cargar solicitudes con {DEFAULT_ADMIN_EMAIL}
                  </button>
                </div>

                {applications.length === 0 ? (
                  <p className="sl-card-desc">
                    No hay solicitudes cargadas desde el backend todavía (o falta
                    iniciar/usar {DEFAULT_ADMIN_EMAIL} con `VITE_API_URL` activo).
                  </p>
                ) : (
                  applications.map((app) => {
                    const fraudAi = aiFraudByApp[app.id];
                    return (
                      <div
                        key={app.id}
                        className="sl-stack"
                        style={{
                          padding: 12,
                          borderRadius: 12,
                          border: "1px solid var(--line)",
                          background: "var(--surface-soft)",
                          gap: 8,
                          fontSize: 12,
                        }}
                      >
                        <div
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            flexWrap: "wrap",
                            gap: 8,
                          }}
                        >
                          <div>
                            <strong>
                              #{app.id} · {app.full_name_or_business} ({app.email})
                            </strong>
                            <div className="sl-card-meta">
                              Rol: <strong>{app.role_type}</strong> · País declarado:{" "}
                              <strong>{app.declared_country_code}</strong> · Detectado:{" "}
                              <strong>{app.detected_country_code || "N/D"}</strong> · ID:{" "}
                              <strong>{app.tax_or_national_id}</strong> · Riesgo:{" "}
                              <strong>{app.fraud_risk_score}</strong> · Estado:{" "}
                              <strong>{app.admin_review_status}</strong>
                            </div>
                          </div>
                          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                            <button
                              type="button"
                              disabled={aiLoadingTask === "FRAUD_REVIEW"}
                              onClick={() => handleAiFraudReview(app)}
                              className="sl-btn sl-btn-light"
                            >
                              <Sparkles size={13} />
                              Resumen IA
                            </button>
                            <button
                              type="button"
                              onClick={() => handleAdminDecision(app.id, "APPROVED")}
                              className="sl-btn sl-btn-primary"
                            >
                              Aprobar
                            </button>
                            <button
                              type="button"
                              onClick={() => handleAdminDecision(app.id, "REJECTED")}
                              className="sl-btn sl-btn-dark"
                            >
                              Rechazar
                            </button>
                          </div>
                        </div>

                        {fraudAi && (
                          <div
                            className="sl-panel"
                            style={{
                              padding: 10,
                              background: "#eff6ff",
                              borderColor: "#bfdbfe",
                              fontSize: 12,
                            }}
                          >
                            {fraudAi.error || (
                              <>
                                <strong>
                                  Riesgo {fraudAi.riskLevel || "N/D"} (solo apoyo, sin
                                  autoaprobación):
                                </strong>{" "}
                                {fraudAi.summary || fraudAi.note}
                              </>
                            )}
                          </div>
                        )}

                        <div className="sl-grid-2" style={{ gap: 8 }}>
                          <input
                            type="text"
                            value={adminNotesByApp[app.id] || ""}
                            onChange={(e) =>
                              setAdminNotesByApp((prev) => ({
                                ...prev,
                                [app.id]: e.target.value,
                              }))
                            }
                            placeholder="Observaciones del administrador..."
                            className="sl-input"
                          />
                          <label
                            style={{ display: "flex", alignItems: "center", gap: 6 }}
                          >
                            <input
                              type="checkbox"
                              checked={Boolean(forceOverrideByApp[app.id])}
                              onChange={(e) =>
                                setForceOverrideByApp((prev) => ({
                                  ...prev,
                                  [app.id]: e.target.checked,
                                }))
                              }
                            />
                            <span>Autorizar diferencia de país bajo excepción</span>
                          </label>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              <div className="sl-grid-2">
                <div className="sl-panel sl-stack" style={{ gap: 10 }}>
                  <h2 style={{ margin: 0, fontSize: 15, fontWeight: 800 }}>
                    Moderación de lotes, alquileres y servicios
                  </h2>
                  {listings.map((item) => (
                    <div
                      key={item.id}
                      style={{
                        padding: 12,
                        borderRadius: 12,
                        border: "1px solid var(--line)",
                        background: "var(--surface-soft)",
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: 10,
                        fontSize: 12,
                      }}
                    >
                      <div>
                        <strong>{item.title}</strong>
                        <div className="sl-card-meta">
                          {item.category} ·{" "}
                          {formatCountryMoney(item.basePriceUsd, country)} ·{" "}
                          <strong>{item.status}</strong>
                        </div>
                      </div>
                      <button
                        onClick={() => handleToggleListingStatus(item.id)}
                        className="sl-btn sl-btn-dark"
                      >
                        {item.status === "PAUSADO" ? "Activar" : "Pausar"}
                      </button>
                    </div>
                  ))}
                </div>

                <div className="sl-panel sl-stack" style={{ gap: 10 }}>
                  <h2 style={{ margin: 0, fontSize: 15, fontWeight: 800 }}>
                    Verificación de transportistas / couriers
                  </h2>
                  {carriers.map((car) => (
                    <div
                      key={car.id}
                      style={{
                        padding: 12,
                        borderRadius: 12,
                        border: "1px solid var(--line)",
                        background: "var(--surface-soft)",
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: 10,
                        fontSize: 12,
                      }}
                    >
                      <div>
                        <strong>
                          {car.companyName} ({car.countryCode})
                        </strong>
                        <div className="sl-card-meta">
                          {car.docNumber} · Estado: <strong>{car.status}</strong>
                        </div>
                      </div>
                      <button
                        onClick={() => handleToggleCarrierStatus(car.id)}
                        className="sl-btn sl-btn-primary"
                      >
                        {car.status === "Aprobado" ? "Observar" : "Aprobar"}
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {view === "checkout" && (
            <div className="sl-stack">
              <button
                onClick={() => setView("marketplace")}
                className="sl-btn sl-btn-light"
                style={{ width: "fit-content" }}
              >
                <ArrowLeft size={15} />
                Volver al Marketplace
              </button>

              <form
                onSubmit={handleConfirmPayPalPayment}
                className="sl-grid-2"
                style={{ gap: 20 }}
              >
                <div className="sl-panel sl-stack" style={{ gap: 14 }}>
                  <h1 style={{ margin: 0, fontSize: 20, fontWeight: 900 }}>
                    Pago con PayPal · {country.flag} {country.name} ({country.currency})
                  </h1>

                  <div
                    className="sl-panel"
                    style={{ background: "#eff6ff", borderColor: "#93c5fd" }}
                  >
                    <strong style={{ fontSize: 13 }}>PayPal</strong>
                    <p className="sl-card-meta" style={{ marginTop: 4 }}>
                      Cuenta:{" "}
                      <strong>{currentUser?.paypalAccount || country.paypalAccount}</strong>
                    </p>
                    <p className="sl-card-meta" style={{ marginTop: 2 }}>
                      Entrega: {currentUser?.address || country.shippingAddress}
                    </p>
                  </div>

                  {countryCarriers.length > 0 && (
                    <div>
                      <label
                        className="sl-card-meta"
                        style={{ display: "block", fontWeight: 700, marginBottom: 5 }}
                      >
                        Courier en {country.name}
                      </label>
                      <select
                        value={activeCarrier.id}
                        onChange={(e) => setSelectedCarrierId(e.target.value)}
                        className="sl-select"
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

                  <div className="sl-stack" style={{ gap: 8 }}>
                    <strong
                      style={{
                        fontSize: 13,
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 6,
                      }}
                    >
                      <ShieldCheck size={16} color="#059669" />
                      Políticas de SubastaLatam
                    </strong>
                    {PLATFORM_POLICIES.map((pol) => (
                      <div
                        key={pol.id}
                        style={{
                          padding: 10,
                          borderRadius: 10,
                          background: "var(--surface-soft)",
                          border: "1px solid var(--line)",
                          fontSize: 12,
                        }}
                      >
                        <strong>{pol.title}</strong>
                        <p className="sl-card-desc" style={{ margin: "3px 0 0" }}>
                          {pol.summary}
                        </p>
                      </div>
                    ))}
                    <label
                      style={{
                        display: "flex",
                        gap: 8,
                        alignItems: "flex-start",
                        fontSize: 12,
                        marginTop: 4,
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={acceptedPolicies}
                        onChange={(e) => setAcceptedPolicies(e.target.checked)}
                      />
                      <span>
                        Acepto la Garantía de Compra, las reglas de subasta/alquiler y las
                        políticas de envío y devolución.
                      </span>
                    </label>
                  </div>
                </div>

                <div
                  className="sl-panel sl-stack"
                  style={{ gap: 12, height: "fit-content" }}
                >
                  <h2 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>
                    Resumen de pago ({country.currency})
                  </h2>
                  <p className="sl-card-desc">{selectedItem.title}</p>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      fontSize: 12.5,
                    }}
                  >
                    <span>Subtotal</span>
                    <strong>{formatCountryMoney(subtotalUsd, country)}</strong>
                  </div>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      fontSize: 12.5,
                    }}
                  >
                    <span>Courier / envío</span>
                    <strong>{formatCountryMoney(shippingUsd, country)}</strong>
                  </div>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      fontSize: 15,
                      fontWeight: 900,
                      borderTop: "1px solid var(--line)",
                      paddingTop: 10,
                    }}
                  >
                    <span>Total en {country.currency}</span>
                    <span style={{ color: "var(--brand)" }}>
                      {formatCountryMoney(computedTotalUsd, country)}
                    </span>
                  </div>

                  {checkoutError && (
                    <div
                      className="sl-panel"
                      style={{
                        padding: 10,
                        background: "#fff1f2",
                        borderColor: "#fecdd3",
                        color: "#9f1239",
                        fontSize: 12,
                      }}
                    >
                      {checkoutError}
                    </div>
                  )}

                  {paymentSuccess ? (
                    <div
                      className="sl-panel"
                      style={{
                        padding: 12,
                        background: "#ecfdf5",
                        borderColor: "#a7f3d0",
                        color: "#065f46",
                        fontSize: 12,
                      }}
                    >
                      <CheckCircle2 size={15} /> Pago procesado con PayPal en{" "}
                      {country.currency}.
                    </div>
                  ) : (
                    <button type="submit" className="sl-btn sl-btn-primary">
                      Confirmar y pagar con PayPal
                    </button>
                  )}
                </div>
              </form>
            </div>
          )}
        </div>
      </main>

      <LiveWonModal
        open={Boolean(wonModalData)}
        onClose={() => setWonModalData(null)}
        item={selectedItem}
        winnerLabel={wonModalData?.winnerLabel || "Ganador"}
        formattedAmount={formatCountryMoney(currentBidUsd, country)}
        formattedShipping={formatCountryMoney(shippingUsd, country)}
        onPrintReceipt={() => {
          setWonModalData(null);
          setView("live");
          window.print();
        }}
      />

      <footer className="sl-footer">
        <div className="sl-container sl-footer-inner">
          <div>
            <strong style={{ color: "#ffffff" }}>SubastaLatam</strong> · México,
            Centroamérica, el Caribe y Sudamérica · Pagos con PayPal en moneda local.
          </div>
          <div className="sl-footer-links">
            <button onClick={() => setView("subscriptions")}>Suscripciones</button>
            <button onClick={() => setView("purchases")}>Mis compras</button>
            <button onClick={() => setView("carriers")}>Registro de Couriers</button>
            <button onClick={() => setView("support")}>Soporte y Bitácoras</button>
            <button onClick={() => setView("admin")}>Administración</button>
          </div>
        </div>
      </footer>
    </div>
  );
}
