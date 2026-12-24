import crypto from "crypto";
import { Server as SocketIOServer } from "socket.io";

const MAX_LIVE_VIEWERS_PER_ROOM = Math.max(
  50,
  Number(process.env.MAX_LIVE_VIEWERS_PER_ROOM) || 1200
);
const VIEWER_COUNT_FLUSH_MS = 1500;
const REACTION_FLUSH_MS = 400;
const BUYER_ACCESS_CACHE_TTL_MS = 30 * 1000;
const IDLE_ROOM_TTL_MS = 30 * 60 * 1000;
const CLOCK_TICK_MS = 250;
const ALLOWED_RESET_PRESETS = [5, 10, 15, 20, 30];

function clampTimerSeconds(value, fallback = 10, min = 3, max = 300) {
  const num = Math.round(Number(value));
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

function getRemainingSeconds(room, now = Date.now()) {
  if (!room.timerRunning || !room.endsAtMs) {
    return Math.max(0, Math.ceil(Number(room.secondsLeft) || 0));
  }
  const remainingMs = Math.max(0, room.endsAtMs - now);
  return Math.ceil(remainingMs / 1000);
}

function base64UrlEncode(input) {
  const buf = Buffer.isBuffer(input)
    ? input
    : Buffer.from(String(input), "utf8");
  return buf
    .toString("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

function getLiveKitConfig() {
  const url = String(process.env.LIVEKIT_URL || "").trim();
  const apiKey = String(process.env.LIVEKIT_API_KEY || "").trim();
  const apiSecret = String(process.env.LIVEKIT_API_SECRET || "").trim();
  const enabled = Boolean(
    url &&
      /^wss?:\/\//i.test(url) &&
      apiKey.length >= 6 &&
      apiSecret.length >= 16
  );
  return { enabled, url, apiKey, apiSecret };
}

function createLiveKitAccessToken({
  apiKey,
  apiSecret,
  identity,
  roomName,
  canPublish = false,
  ttlSeconds = 60 * 60 * 4,
}) {
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: "HS256", typ: "JWT" };
  const payload = {
    iss: apiKey,
    sub: identity,
    jti: identity,
    nbf: now - 10,
    exp: now + ttlSeconds,
    video: {
      room: roomName,
      roomJoin: true,
      canPublish: Boolean(canPublish),
      canSubscribe: true,
      canPublishData: false,
      canUpdateOwnMetadata: false,
    },
  };

  const encodedHeader = base64UrlEncode(JSON.stringify(header));
  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const signingInput = `${encodedHeader}.${encodedPayload}`;
  const signature = base64UrlEncode(
    crypto.createHmac("sha256", apiSecret).update(signingInput).digest()
  );
  return `${signingInput}.${signature}`;
}

function sanitizeLiveKitRoomName(roomId) {
  const safe = String(roomId || "main")
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, "_")
    .slice(0, 64);
  return `sl_live_${safe || "main"}`;
}

function createInitialRoomState(roomId) {
  return {
    roomId: String(roomId),
    hostUserId: null,
    hostSocketId: null,
    videoBroadcasting: false,
    hostName: "Vendedor SubastaLatam",
    auctionOverlayVisible: false,
    activeItem: null,
    fallbackStreamUrl: "",
    preferFallback: false,
    streamBannerText:
      "ENVÍO COMBINADO DISPONIBLE · VENDEDOR VERIFICADO · + ENVÍO · SIGUE PARA MÁS OFERTAS",
    minAuctionPriceLocal: 10,
    bidIncrementLocal: 1,
    shippingLocal: 0,
    currencySymbol: "Q",
    currencyCode: "GTQ",
    defaultDuration: 20,
    resetSeconds: 10, // Presets sugeridos: 5, 10, 15, 20, 30 o personalizado
    secondsLeft: 20,
    endsAtMs: null, // Timestamp exacto de cierre en servidor (ms)
    lastBroadcastSec: 20,
    timerRunning: false,
    antiSniping: false, // Por defecto el reinicio lo maneja directamente el vendedor
    lotState: "STANDBY", // "STANDBY" | "LIVE" | "WON" | "ENDED_NO_BIDS"
    currentPriceLocal: 10,
    bidsCount: 0,
    highestBidder: null,
    highestMaxProxy: null, // PRIVADO EN SERVIDOR: nunca se expone a otros compradores
    lastWinner: null,
    wonItemIds: [],
    likesCount: 0,
    liveCaptionText: "",
    chatMessages: [],
    viewersCount: 0,
    updatedAt: Date.now(),
  };
}

function toPublicRoomSnapshot(room, livekitEnabled) {
  const now = Date.now();
  const secondsLeft = getRemainingSeconds(room, now);
  const nextBidLocal =
    room.bidsCount === 0
      ? Number(room.minAuctionPriceLocal)
      : Number((room.currentPriceLocal + room.bidIncrementLocal).toFixed(2));

  return {
    roomId: room.roomId,
    hostUserId: room.hostUserId,
    hostSocketId: room.hostSocketId,
    videoBroadcasting: Boolean(room.videoBroadcasting && room.hostSocketId),
    sfuEnabled: Boolean(livekitEnabled),
    videoTransportMode: livekitEnabled ? "LIVEKIT_SFU" : "WEBRTC_P2P",
    maxRecommendedViewers: livekitEnabled ? 1000 : 25,
    hostName: room.hostName,
    auctionOverlayVisible: room.auctionOverlayVisible,
    activeItem: room.activeItem,
    fallbackStreamUrl: room.fallbackStreamUrl || "",
    preferFallback: Boolean(room.preferFallback),
    streamBannerText: room.streamBannerText,
    minAuctionPriceLocal: room.minAuctionPriceLocal,
    bidIncrementLocal: room.bidIncrementLocal,
    shippingLocal: room.shippingLocal,
    currencySymbol: room.currencySymbol,
    currencyCode: room.currencyCode,
    defaultDuration: room.defaultDuration,
    resetSeconds: room.resetSeconds,
    resetPresets: ALLOWED_RESET_PRESETS,
    secondsLeft,
    endsAtMs: room.timerRunning ? room.endsAtMs : null,
    timerRunning: room.timerRunning,
    antiSniping: room.antiSniping,
    lotState: room.lotState,
    currentPriceLocal: room.currentPriceLocal,
    nextBidLocal,
    bidsCount: room.bidsCount,
    highestBidder: room.highestBidder
      ? {
          userId: room.highestBidder.userId,
          name: room.highestBidder.name,
          amountLocal: room.highestBidder.amountLocal,
        }
      : null,
    lastWinner: room.lastWinner,
    wonItemIds: room.wonItemIds,
    likesCount: room.likesCount,
    liveCaptionText: room.liveCaptionText,
    chatMessages: room.chatMessages.slice(-40),
    viewersCount: room.viewersCount,
    serverTime: now,
  };
}

export default function attachLiveRealtimeSocket({
  httpServer,
  pool,
  verifyAuthJwt,
  isAdminUser,
  allowedOrigins = [],
  writeLog,
}) {
  const lk = getLiveKitConfig();
  if (lk.enabled) {
    console.log(
      `[LIVE-SFU] LiveKit SFU activo (${lk.url}) · Capacidad objetivo: hasta ${MAX_LIVE_VIEWERS_PER_ROOM} usuarios por sala.`
    );
  } else {
    console.log(
      "[LIVE-P2P] LiveKit no configurado aún (LIVEKIT_URL/API_KEY/API_SECRET). Usando fallback WebRTC P2P (~20 usuarios)."
    );
  }

  const io = new SocketIOServer(httpServer, {
    cors: {
      origin: (origin, callback) => {
        if (
          !origin ||
          allowedOrigins.length === 0 ||
          allowedOrigins.includes("*") ||
          allowedOrigins.includes(origin)
        ) {
          return callback(null, true);
        }
        return callback(new Error("Origen WebSocket no permitido por CORS."));
      },
      credentials: true,
    },
    // Optimizado para 1,000+ WebSockets simultáneos con bajo consumo de RAM/CPU
    transports: ["websocket", "polling"],
    perMessageDeflate: false,
    httpCompression: false,
    maxHttpBufferSize: 1e5, // 100 KB máx por paquete
    pingInterval: 25000,
    pingTimeout: 25000,
  });

  // Salas activas en memoria
  const rooms = new Map();
  // Timers de coalescencia para evitar tormentas O(N²) con 1,000 usuarios
  const viewerFlushTimers = new Map();
  const pendingReactions = new Map();
  // Caché corta (30s) para proteger PostgreSQL ante ráfagas de pujas y chat
  const buyerAccessCache = new Map();

  function getOrCreateRoom(roomId) {
    const key = String(roomId || "main").trim() || "main";
    if (!rooms.has(key)) {
      rooms.set(key, createInitialRoomState(key));
    }
    return rooms.get(key);
  }

  function scheduleViewerCountFlush(roomId) {
    const key = String(roomId || "main");
    const room = rooms.get(key);
    if (!room) return;

    const socketsInRoom = io.sockets.adapter.rooms.get(`live:${key}`);
    room.viewersCount = socketsInRoom ? socketsInRoom.size : 0;

    if (viewerFlushTimers.has(key)) return;
    const timer = setTimeout(() => {
      viewerFlushTimers.delete(key);
      const r = rooms.get(key);
      if (!r) return;
      const currentSockets = io.sockets.adapter.rooms.get(`live:${key}`);
      r.viewersCount = currentSockets ? currentSockets.size : 0;
      io.to(`live:${key}`).emit("live:viewers", {
        roomId: key,
        viewersCount: r.viewersCount,
      });
    }, VIEWER_COUNT_FLUSH_MS);

    if (typeof timer.unref === "function") timer.unref();
    viewerFlushTimers.set(key, timer);
  }

  function queueReaction(room, icon, emoji) {
    const key = room.roomId;
    const entry = pendingReactions.get(key) || {
      count: 0,
      lastIcon: icon,
      lastEmoji: emoji,
      timer: null,
    };
    entry.count += 1;
    entry.lastIcon = icon;
    entry.lastEmoji = emoji;

    if (!entry.timer) {
      entry.timer = setTimeout(() => {
        const flushed = pendingReactions.get(key);
        pendingReactions.delete(key);
        const r = rooms.get(key);
        if (!flushed || !r) return;
        io.to(`live:${key}`).emit("live:reaction", {
          roomId: key,
          icon: flushed.lastIcon,
          emoji: flushed.lastEmoji,
          burstCount: Math.min(25, flushed.count),
          likesCount: r.likesCount,
        });
      }, REACTION_FLUSH_MS);
      if (typeof entry.timer.unref === "function") entry.timer.unref();
    }
    pendingReactions.set(key, entry);
  }

  function broadcastRoomState(room) {
    room.updatedAt = Date.now();
    const livekitNow = getLiveKitConfig().enabled;
    io.to(`live:${room.roomId}`).emit(
      "live:state",
      toPublicRoomSnapshot(room, livekitNow)
    );
  }

  function setRoomClockRunning(room, seconds) {
    const sec = clampTimerSeconds(seconds, room.defaultDuration || 20);
    const now = Date.now();
    room.secondsLeft = sec;
    room.endsAtMs = now + sec * 1000;
    room.lastBroadcastSec = sec;
    room.timerRunning = true;
    room.lotState = "LIVE";
    room.auctionOverlayVisible = true;
  }

  function canControlRoom(user, room) {
    if (!user) return false;
    if (isAdminUser(user)) return true;
    const canSell = Boolean(user.can_broadcast_live || user.can_sell);
    if (!canSell) return false;
    if (!room.hostUserId) return true;
    return Number(room.hostUserId) === Number(user.id);
  }

  async function checkBuyerAllowed(user, sellerId) {
    if (!user) {
      return { ok: false, reason: "Inicia sesión para participar en el Live." };
    }
    if (isAdminUser(user)) return { ok: true };
    if (user.security_hold || user.account_status !== "APPROVED") {
      return {
        ok: false,
        reason: "Tu cuenta aún no está aprobada para pujar en el Live.",
      };
    }

    const cacheKey = `${user.id}:${sellerId || 0}`;
    const cached = buyerAccessCache.get(cacheKey);
    const now = Date.now();
    if (cached && cached.expiresAt > now) {
      return cached.result;
    }

    let result = { ok: true };
    try {
      const { rows: strikeRows } = await pool.query(
        `SELECT COALESCE(unpaid_strikes, 0) AS unpaid_strikes,
                COALESCE(is_sanctioned_unpaid, FALSE) AS is_sanctioned_unpaid
         FROM public.users
         WHERE id = $1
         LIMIT 1`,
        [user.id]
      );
      const u = strikeRows[0];
      if (u && (u.is_sanctioned_unpaid || Number(u.unpaid_strikes) > 2)) {
        result = {
          ok: false,
          reason:
            "Cuenta sancionada por superar 2 compras sin pagar (Unpaid).",
        };
      } else if (sellerId) {
        const { rows: blocked } = await pool.query(
          `SELECT 1 FROM public.seller_blocked_buyers
           WHERE seller_user_id = $1 AND buyer_user_id = $2
           LIMIT 1`,
          [sellerId, user.id]
        );
        if (blocked.length > 0) {
          result = {
            ok: false,
            reason: "El vendedor te ha bloqueado de sus transmisiones Live.",
          };
        }
      }
    } catch {
      // Continúa si la tabla aún no ha sido inicializada
    }

    if (buyerAccessCache.size > 5000) {
      buyerAccessCache.clear();
    }
    buyerAccessCache.set(cacheKey, {
      result,
      expiresAt: now + BUYER_ACCESS_CACHE_TTL_MS,
    });
    return result;
  }

  function settleRoomLot(room, reason = "TIMER_ZERO") {
    room.timerRunning = false;
    room.endsAtMs = null;
    room.secondsLeft = 0;
    room.lastBroadcastSec = 0;

    if (room.bidsCount === 0 || !room.highestBidder) {
      room.lotState = "ENDED_NO_BIDS";
      room.lastWinner = null;
      broadcastRoomState(room);
      io.to(`live:${room.roomId}`).emit("live:lot_settled", {
        roomId: room.roomId,
        outcome: "ENDED_NO_BIDS",
        item: room.activeItem,
      });
      return;
    }

    const winner = room.highestBidder;
    room.lotState = "WON";
    const itemId = room.activeItem?.id;
    if (itemId && !room.wonItemIds.includes(itemId)) {
      room.wonItemIds = [...room.wonItemIds, itemId];
    }

    const winnerPayload = {
      roomId: room.roomId,
      item: room.activeItem,
      winnerUserId: winner.userId,
      winnerEmail: winner.email,
      winnerName: winner.name,
      winningAmountLocal: room.currentPriceLocal,
      shippingLocal: room.shippingLocal,
      totalLocal: Number(
        (room.currentPriceLocal + room.shippingLocal).toFixed(2)
      ),
      currencySymbol: room.currencySymbol,
      currencyCode: room.currencyCode,
      reason,
      settledAt: new Date().toISOString(),
    };

    room.lastWinner = winnerPayload;

    const systemMsg = {
      id: `sys-${Date.now()}`,
      sender: "SubastaLatam Live",
      text: `👑 ¡WINNER! ${winner.name} ganó "${room.activeItem?.title || "Lote"}" por ${room.currencySymbol} ${room.currentPriceLocal}`,
      isSystem: true,
      createdAt: new Date().toISOString(),
    };
    room.chatMessages = [...room.chatMessages.slice(-49), systemMsg];

    broadcastRoomState(room);
    io.to(`live:${room.roomId}`).emit("live:lot_settled", {
      roomId: room.roomId,
      outcome: "WON",
      winner: winnerPayload,
    });

    if (winner.userId) {
      io.to(`user:${winner.userId}`).emit("live:you_won", winnerPayload);
    }

    writeLog?.({
      eventType: "LIVE_WS_WON",
      actor: winner.email || winner.name,
      countryCode: "GT",
      detail: `Sala ${room.roomId}: ${winner.name} ganó "${room.activeItem?.title || "Lote"}" por ${room.currencyCode} ${room.currentPriceLocal}.`,
    });
  }

  // Reloj maestro calibrado por timestamp exacto en servidor (revisa cada 250ms)
  const masterTicker = setInterval(() => {
    const now = Date.now();
    for (const [roomKey, room] of rooms.entries()) {
      if (room.timerRunning && room.lotState === "LIVE") {
        if (!room.endsAtMs) {
          room.endsAtMs = now + Math.max(1, room.secondsLeft) * 1000;
        }
        const remainingMs = room.endsAtMs - now;
        if (remainingMs <= 0) {
          settleRoomLot(room, "TIMER_ZERO");
        } else {
          const secLeft = Math.ceil(remainingMs / 1000);
          room.secondsLeft = secLeft;
          if (secLeft !== room.lastBroadcastSec) {
            room.lastBroadcastSec = secLeft;
            io.to(`live:${room.roomId}`).emit("live:tick", {
              roomId: room.roomId,
              secondsLeft: secLeft,
              endsAtMs: room.endsAtMs,
              serverTime: now,
              timerRunning: room.timerRunning,
              lotState: room.lotState,
            });
          }
        }
      } else if (
        room.viewersCount === 0 &&
        !room.videoBroadcasting &&
        now - room.updatedAt > IDLE_ROOM_TTL_MS
      ) {
        rooms.delete(roomKey);
      }
    }
  }, CLOCK_TICK_MS);

  if (typeof masterTicker.unref === "function") {
    masterTicker.unref();
  }

  io.use(async (socket, next) => {
    try {
      const rawToken =
        socket.handshake.auth?.token ||
        (socket.handshake.headers?.authorization || "").replace(
          /^Bearer\s+/i,
          ""
        );

      if (rawToken) {
        const verification = verifyAuthJwt(rawToken);
        if (verification.valid && verification.payload?.sub) {
          const { rows } = await pool.query(
            "SELECT * FROM public.users WHERE id = $1 LIMIT 1",
            [Number(verification.payload.sub)]
          );
          if (rows.length > 0) {
            socket.user = rows[0];
          }
        }
      }
      next();
    } catch {
      next();
    }
  });

  io.on("connection", (socket) => {
    socket.lastChatAt = 0;
    socket.lastBidAt = 0;
    socket.reactionWindowStart = 0;
    socket.reactionWindowCount = 0;

    if (socket.user?.id) {
      socket.join(`user:${socket.user.id}`);
    }

    socket.on("live:join", ({ roomId = "main" } = {}, ack) => {
      const key = String(roomId || "main").trim() || "main";
      const targetSockets = io.sockets.adapter.rooms.get(`live:${key}`);
      const currentSize = targetSockets ? targetSockets.size : 0;

      if (
        socket.currentLiveRoom !== key &&
        currentSize >= MAX_LIVE_VIEWERS_PER_ROOM &&
        !isAdminUser(socket.user)
      ) {
        return ack?.({
          ok: false,
          error: `Esta sala Live alcanzó su capacidad máxima (${MAX_LIVE_VIEWERS_PER_ROOM} usuarios simultáneos).`,
        });
      }

      const livekitNow = getLiveKitConfig().enabled;

      if (socket.currentLiveRoom && socket.currentLiveRoom !== key) {
        const prevRoomKey = socket.currentLiveRoom;
        const prevRoom = rooms.get(prevRoomKey);
        if (prevRoom && prevRoom.hostSocketId === socket.id) {
          prevRoom.hostSocketId = null;
          prevRoom.videoBroadcasting = false;
          io.to(`live:${prevRoomKey}`).emit("live:webrtc_host_offline", {
            roomId: prevRoomKey,
          });
          broadcastRoomState(prevRoom);
        } else if (!livekitNow && prevRoom?.hostSocketId) {
          io.to(prevRoom.hostSocketId).emit("live:webrtc_viewer_left", {
            roomId: prevRoomKey,
            viewerSocketId: socket.id,
          });
        }
        socket.leave(`live:${prevRoomKey}`);
        scheduleViewerCountFlush(prevRoomKey);
      }

      socket.currentLiveRoom = key;
      socket.join(`live:${key}`);
      const room = getOrCreateRoom(key);
      scheduleViewerCountFlush(key);

      const snapshot = toPublicRoomSnapshot(room, livekitNow);
      socket.emit("live:state", snapshot);
      if (typeof ack === "function") ack({ ok: true, state: snapshot });
    });

    socket.on("live:leave", ({ roomId } = {}) => {
      const key = String(roomId || socket.currentLiveRoom || "");
      if (!key) return;
      const room = rooms.get(key);
      const livekitNow = getLiveKitConfig().enabled;

      if (room && room.hostSocketId === socket.id) {
        room.hostSocketId = null;
        room.videoBroadcasting = false;
        io.to(`live:${key}`).emit("live:webrtc_host_offline", { roomId: key });
        broadcastRoomState(room);
      } else if (!livekitNow && room?.hostSocketId) {
        io.to(room.hostSocketId).emit("live:webrtc_viewer_left", {
          roomId: key,
          viewerSocketId: socket.id,
        });
      }
      socket.leave(`live:${key}`);
      if (socket.currentLiveRoom === key) socket.currentLiveRoom = null;
      scheduleViewerCountFlush(key);
    });

    // =======================================================================
    // MOTOR MASIVO SFU (LIVEKIT) PARA HASTA 1,000+ USUARIOS SIMULTÁNEOS
    // =======================================================================
    socket.on("live:request_sfu_token", (payload = {}, ack) => {
      const cfg = getLiveKitConfig();
      if (!cfg.enabled) {
        return ack?.({
          ok: false,
          sfuEnabled: false,
          reason: "LIVEKIT_NOT_CONFIGURED",
        });
      }

      const roomKey = String(
        payload.roomId || socket.currentLiveRoom || "main"
      ).trim();
      const room = getOrCreateRoom(roomKey);
      const wantsPublish = String(payload.role || "viewer") === "host";
      const canPublish = wantsPublish && canControlRoom(socket.user, room);

      if (wantsPublish && !canPublish) {
        return ack?.({
          ok: false,
          sfuEnabled: true,
          error:
            "Solo el vendedor autorizado (Live Pro o Admin) puede publicar video en el SFU.",
        });
      }

      const shortNonce = crypto.randomBytes(4).toString("hex");
      const identity = canPublish
        ? `host_u${socket.user?.id || "admin"}_${shortNonce}`
        : socket.user?.id
          ? `viewer_u${socket.user.id}_${shortNonce}`
          : `guest_${socket.id.slice(0, 10)}_${shortNonce}`;

      const roomName = sanitizeLiveKitRoomName(roomKey);
      const token = createLiveKitAccessToken({
        apiKey: cfg.apiKey,
        apiSecret: cfg.apiSecret,
        identity,
        roomName,
        canPublish,
      });

      ack?.({
        ok: true,
        sfuEnabled: true,
        url: cfg.url,
        token,
        roomName,
        identity,
        canPublish,
      });
    });

    // =======================================================================
    // SEÑALIZACIÓN DE TRANSMISIÓN (SFU + FALLBACK WEBRTC P2P)
    // =======================================================================
    socket.on("live:webrtc_host_start", (payload = {}, ack) => {
      const room = getOrCreateRoom(payload.roomId || socket.currentLiveRoom);
      if (!canControlRoom(socket.user, room)) {
        return ack?.({
          ok: false,
          error:
            "Solo el vendedor anfitrión puede transmitir video en esta sala.",
        });
      }

      if (!room.hostUserId && socket.user?.id) {
        room.hostUserId = socket.user.id;
        room.hostName =
          socket.user.full_name || socket.user.email || room.hostName;
      }
      room.hostSocketId = socket.id;
      room.videoBroadcasting = true;

      const livekitNow = getLiveKitConfig().enabled;
      broadcastRoomState(room);

      socket.to(`live:${room.roomId}`).emit("live:webrtc_host_online", {
        roomId: room.roomId,
        hostSocketId: socket.id,
        sfuEnabled: livekitNow,
      });
      ack?.({
        ok: true,
        hostSocketId: socket.id,
        sfuEnabled: livekitNow,
      });
    });

    socket.on("live:webrtc_host_stop", (payload = {}, ack) => {
      const room = getOrCreateRoom(payload.roomId || socket.currentLiveRoom);
      if (room.hostSocketId === socket.id || canControlRoom(socket.user, room)) {
        room.hostSocketId = null;
        room.videoBroadcasting = false;
        io.to(`live:${room.roomId}`).emit("live:webrtc_host_offline", {
          roomId: room.roomId,
        });
        broadcastRoomState(room);
      }
      ack?.({ ok: true });
    });

    socket.on("live:webrtc_viewer_ready", (payload = {}, ack) => {
      const room = getOrCreateRoom(payload.roomId || socket.currentLiveRoom);
      if (!room.hostSocketId || !room.videoBroadcasting) {
        return ack?.({ ok: false, reason: "NO_HOST_BROADCASTING" });
      }
      if (room.hostSocketId === socket.id) {
        return ack?.({ ok: false, reason: "IS_HOST" });
      }

      const livekitNow = getLiveKitConfig().enabled;
      if (livekitNow) {
        return ack?.({
          ok: true,
          sfuEnabled: true,
          hostSocketId: room.hostSocketId,
        });
      }

      io.to(room.hostSocketId).emit("live:webrtc_viewer_joined", {
        roomId: room.roomId,
        viewerSocketId: socket.id,
      });
      ack?.({ ok: true, sfuEnabled: false, hostSocketId: room.hostSocketId });
    });

    socket.on("live:webrtc_offer", ({ targetSocketId, roomId, sdp } = {}) => {
      if (!targetSocketId || !sdp || getLiveKitConfig().enabled) return;
      io.to(targetSocketId).emit("live:webrtc_offer", {
        fromSocketId: socket.id,
        roomId: roomId || socket.currentLiveRoom,
        sdp,
      });
    });

    socket.on("live:webrtc_answer", ({ targetSocketId, roomId, sdp } = {}) => {
      if (!targetSocketId || !sdp || getLiveKitConfig().enabled) return;
      io.to(targetSocketId).emit("live:webrtc_answer", {
        fromSocketId: socket.id,
        roomId: roomId || socket.currentLiveRoom,
        sdp,
      });
    });

    socket.on("live:webrtc_ice", ({ targetSocketId, roomId, candidate } = {}) => {
      if (!targetSocketId || !candidate || getLiveKitConfig().enabled) return;
      io.to(targetSocketId).emit("live:webrtc_ice", {
        fromSocketId: socket.id,
        roomId: roomId || socket.currentLiveRoom,
        candidate,
      });
    });

    // =======================================================================
    // CONTROLES DEL VENDEDOR (LOTE, RELOJ CALIBRADO, REINICIO DIRECTO, CC)
    // =======================================================================
    socket.on("live:host_launch_lot", (payload = {}, ack) => {
      const room = getOrCreateRoom(payload.roomId || socket.currentLiveRoom);
      if (!canControlRoom(socket.user, room)) {
        return ack?.({
          ok: false,
          error: "Solo el vendedor anfitrión puede controlar el Live.",
        });
      }

      if (!room.hostUserId && socket.user?.id) {
        room.hostUserId = socket.user.id;
        room.hostName =
          socket.user.full_name || socket.user.email || room.hostName;
      }

      const minPrice = Math.max(1, Number(payload.minAuctionPriceLocal) || 10);
      const increment = Math.max(1, Number(payload.bidIncrementLocal) || 1);
      const duration = clampTimerSeconds(payload.durationSeconds, 20, 3, 300);
      const resetSec = clampTimerSeconds(payload.resetSeconds, room.resetSeconds || 10, 3, 300);
      const shipping = Math.max(0, Number(payload.shippingLocal) || 0);

      room.activeItem = payload.item || room.activeItem;
      room.minAuctionPriceLocal = Number(minPrice.toFixed(2));
      room.bidIncrementLocal = Number(increment.toFixed(2));
      room.shippingLocal = Number(shipping.toFixed(2));
      if (payload.currencySymbol)
        room.currencySymbol = String(payload.currencySymbol);
      if (payload.currencyCode) room.currencyCode = String(payload.currencyCode);
      if (
        typeof payload.streamBannerText === "string" &&
        payload.streamBannerText.trim()
      ) {
        room.streamBannerText = payload.streamBannerText.trim().slice(0, 220);
      }
      if (typeof payload.antiSniping === "boolean") {
        room.antiSniping = payload.antiSniping;
      }

      room.defaultDuration = duration;
      room.resetSeconds = resetSec;
      room.currentPriceLocal = room.minAuctionPriceLocal;
      room.bidsCount = 0;
      room.highestBidder = null;
      room.highestMaxProxy = null;
      room.lastWinner = null;
      room.auctionOverlayVisible = true;

      if (payload.autoStartClock) {
        setRoomClockRunning(room, duration);
      } else {
        room.secondsLeft = duration;
        room.endsAtMs = null;
        room.lastBroadcastSec = duration;
        room.lotState = "STANDBY";
        room.timerRunning = false;
      }

      broadcastRoomState(room);
      ack?.({
        ok: true,
        state: toPublicRoomSnapshot(room, getLiveKitConfig().enabled),
      });
    });

    socket.on("live:host_toggle_overlay", (payload = {}, ack) => {
      const room = getOrCreateRoom(payload.roomId || socket.currentLiveRoom);
      if (!canControlRoom(socket.user, room)) {
        return ack?.({ ok: false, error: "No autorizado." });
      }
      room.auctionOverlayVisible = Boolean(payload.visible);
      broadcastRoomState(room);
      ack?.({ ok: true });
    });

    socket.on("live:stream-config", (payload = {}, ack) => {
      const room = getOrCreateRoom(payload.roomId || socket.currentLiveRoom);
      if (!canControlRoom(socket.user, room)) {
        return ack?.({ ok: false, error: "No autorizado para configurar el stream de respaldo." });
      }
      if (typeof payload.fallbackStreamUrl === "string") {
        room.fallbackStreamUrl = payload.fallbackStreamUrl.trim().slice(0, 500);
      }
      if (typeof payload.preferFallback === "boolean") {
        room.preferFallback = payload.preferFallback;
      }
      io.to(`live:${room.roomId}`).emit("live:stream-config", {
        roomId: room.roomId,
        roomName: room.roomId,
        fallbackStreamUrl: room.fallbackStreamUrl,
        preferFallback: room.preferFallback,
      });
      broadcastRoomState(room);
      ack?.({ ok: true, fallbackStreamUrl: room.fallbackStreamUrl, preferFallback: room.preferFallback });
    });

    socket.on("live:host_update_banner", (payload = {}, ack) => {
      const room = getOrCreateRoom(payload.roomId || socket.currentLiveRoom);
      if (!canControlRoom(socket.user, room)) {
        return ack?.({ ok: false, error: "No autorizado." });
      }
      room.streamBannerText = String(payload.streamBannerText || "")
        .trim()
        .slice(0, 220);
      broadcastRoomState(room);
      ack?.({ ok: true });
    });

    function handleSellerResetTimer(room, requestedSeconds) {
      const sec = clampTimerSeconds(
        requestedSeconds,
        room.resetSeconds || room.defaultDuration || 10,
        3,
        300
      );
      room.resetSeconds = sec;
      setRoomClockRunning(room, sec);

      const sysMsg = {
        id: `sys-${Date.now()}`,
        sender: "SubastaLatam Live",
        text: `⏱️ El vendedor reinició el contador a ${sec}s`,
        isSystem: true,
        createdAt: new Date().toISOString(),
      };
      room.chatMessages = [...room.chatMessages.slice(-49), sysMsg];
      broadcastRoomState(room);
      return sec;
    }

    // Evento dedicado para reinicio manual del reloj por el vendedor (5s, 10s, 15s, 20s, 30s o personalizado)
    socket.on("live:seller_reset_timer", (payload = {}, ack) => {
      const room = getOrCreateRoom(payload.roomId || socket.currentLiveRoom);
      if (!canControlRoom(socket.user, room)) {
        return ack?.({
          ok: false,
          error: "Solo el vendedor anfitrión puede reiniciar el reloj.",
        });
      }
      const sec = handleSellerResetTimer(room, payload.seconds);
      ack?.({
        ok: true,
        seconds: sec,
        state: toPublicRoomSnapshot(room, getLiveKitConfig().enabled),
      });
    });

    socket.on("live:host_timer_control", (payload = {}, ack) => {
      const room = getOrCreateRoom(payload.roomId || socket.currentLiveRoom);
      if (!canControlRoom(socket.user, room)) {
        return ack?.({
          ok: false,
          error: "No autorizado para controlar el reloj.",
        });
      }

      const action = String(payload.action || "").toUpperCase();
      if (action === "START") {
        room.auctionOverlayVisible = true;
        const currentRemaining = getRemainingSeconds(room);
        if (
          currentRemaining <= 0 ||
          room.lotState === "WON" ||
          room.lotState === "ENDED_NO_BIDS"
        ) {
          room.bidsCount = 0;
          room.highestBidder = null;
          room.highestMaxProxy = null;
          room.currentPriceLocal = room.minAuctionPriceLocal;
          room.lastWinner = null;
          setRoomClockRunning(room, room.defaultDuration);
        } else {
          setRoomClockRunning(room, currentRemaining);
        }
      } else if (action === "PAUSE") {
        room.secondsLeft = getRemainingSeconds(room);
        room.endsAtMs = null;
        room.timerRunning = false;
      } else if (action === "ADD_TIME") {
        const extra = clampTimerSeconds(payload.seconds, 10, 3, 120);
        const baseSec = getRemainingSeconds(room);
        setRoomClockRunning(room, Math.min(300, baseSec + extra));
      } else if (action === "RESTART" || action === "RESET_TIMER") {
        handleSellerResetTimer(room, payload.seconds);
        return ack?.({
          ok: true,
          state: toPublicRoomSnapshot(room, getLiveKitConfig().enabled),
        });
      } else if (action === "SET_PRESET") {
        const sec = clampTimerSeconds(payload.seconds, 20, 3, 300);
        room.defaultDuration = sec;
        room.resetSeconds = sec;
        if (!room.timerRunning) {
          room.secondsLeft = sec;
          room.lastBroadcastSec = sec;
        }
      } else if (action === "SET_RESET_SECONDS") {
        room.resetSeconds = clampTimerSeconds(payload.seconds, 10, 3, 300);
      } else if (action === "ANTI_SNIPING") {
        room.antiSniping = Boolean(payload.enabled);
        if (payload.resetSeconds !== undefined) {
          room.resetSeconds = clampTimerSeconds(payload.resetSeconds, 10, 3, 300);
        }
      }

      broadcastRoomState(room);
      ack?.({
        ok: true,
        state: toPublicRoomSnapshot(room, getLiveKitConfig().enabled),
      });
    });

    socket.on("live:host_close_now", (payload = {}, ack) => {
      const room = getOrCreateRoom(payload.roomId || socket.currentLiveRoom);
      if (!canControlRoom(socket.user, room)) {
        return ack?.({ ok: false, error: "No autorizado." });
      }
      settleRoomLot(room, "HOST_MANUAL_CLOSE");
      ack?.({ ok: true });
    });

    socket.on("live:host_caption", (payload = {}) => {
      const room = getOrCreateRoom(payload.roomId || socket.currentLiveRoom);
      if (!canControlRoom(socket.user, room)) return;
      room.liveCaptionText = String(payload.text || "").trim().slice(0, 160);
      io.to(`live:${room.roomId}`).emit("live:caption", {
        roomId: room.roomId,
        text: room.liveCaptionText,
      });
    });

    // COMPRADOR: Puja en vivo (+1 exacto o Puja Máxima protegida en servidor)
    socket.on("live:place_bid", async (payload = {}, ack) => {
      const now = Date.now();
      if (now - socket.lastBidAt < 300) {
        return ack?.({
          ok: false,
          error: "Espera un instante antes de volver a pujar.",
        });
      }
      socket.lastBidAt = now;

      const room = getOrCreateRoom(payload.roomId || socket.currentLiveRoom);

      if (
        !room.auctionOverlayVisible ||
        room.lotState !== "LIVE" ||
        !room.timerRunning
      ) {
        return ack?.({
          ok: false,
          error: "Espera a que el vendedor inicie el cronómetro del lote.",
        });
      }

      // Validación atómica contra el reloj exacto del servidor
      if (room.endsAtMs && now > room.endsAtMs) {
        settleRoomLot(room, "TIMER_ZERO");
        return ack?.({
          ok: false,
          error: "El tiempo de este lote ya finalizó.",
        });
      }

      const access = await checkBuyerAllowed(socket.user, room.hostUserId);
      if (!access.ok) {
        return ack?.({ ok: false, error: access.reason });
      }

      const inc = Math.max(1, Number(room.bidIncrementLocal) || 1);
      const minRequired =
        room.bidsCount === 0
          ? room.minAuctionPriceLocal
          : Number((room.currentPriceLocal + inc).toFixed(2));

      const isMaxBid = Boolean(payload.isMaxBid);
      const offeredLocal = Number(payload.amountLocal);
      const ceilingLocal = isMaxBid
        ? Number(payload.maxCeilingLocal || offeredLocal)
        : offeredLocal;

      if (!Number.isFinite(ceilingLocal) || ceilingLocal < minRequired) {
        return ack?.({
          ok: false,
          error: `La puja mínima actual es ${room.currencySymbol} ${minRequired}.`,
        });
      }

      const bidderId = socket.user.id;
      const bidderEmail = socket.user.email || "";
      const bidderName = socket.user.full_name || bidderEmail || "Comprador";

      let outbidByAutoProxy = false;

      if (room.bidsCount === 0) {
        room.currentPriceLocal = isMaxBid
          ? room.minAuctionPriceLocal
          : Number(offeredLocal.toFixed(2));
        room.highestBidder = {
          userId: bidderId,
          email: bidderEmail,
          name: bidderName,
          amountLocal: room.currentPriceLocal,
          timestamp: now,
        };
        if (isMaxBid) {
          room.highestMaxProxy = {
            userId: bidderId,
            email: bidderEmail,
            name: bidderName,
            maxLocal: Number(ceilingLocal.toFixed(2)),
          };
        }
      } else if (
        room.highestMaxProxy &&
        Number(room.highestMaxProxy.userId) !== Number(bidderId) &&
        room.highestMaxProxy.maxLocal >= ceilingLocal
      ) {
        const defendedPrice = Math.min(
          room.highestMaxProxy.maxLocal,
          Number((ceilingLocal + inc).toFixed(2))
        );
        room.currentPriceLocal = defendedPrice;
        room.highestBidder = {
          userId: room.highestMaxProxy.userId,
          email: room.highestMaxProxy.email,
          name: room.highestMaxProxy.name,
          amountLocal: defendedPrice,
          timestamp: now,
        };
        outbidByAutoProxy = true;
      } else {
        const beatProxyPrice =
          room.highestMaxProxy &&
          Number(room.highestMaxProxy.userId) !== Number(bidderId)
            ? Math.min(
                ceilingLocal,
                Number((room.highestMaxProxy.maxLocal + inc).toFixed(2))
              )
            : minRequired;

        room.currentPriceLocal = isMaxBid
          ? Number(beatProxyPrice.toFixed(2))
          : Number(offeredLocal.toFixed(2));
        room.highestBidder = {
          userId: bidderId,
          email: bidderEmail,
          name: bidderName,
          amountLocal: room.currentPriceLocal,
          timestamp: now,
        };
        if (isMaxBid) {
          room.highestMaxProxy = {
            userId: bidderId,
            email: bidderEmail,
            name: bidderName,
            maxLocal: Number(ceilingLocal.toFixed(2)),
          };
        }
      }

      room.bidsCount += 1;

      // Solo reinicia automáticamente si el vendedor activó antiSniping explícitamente
      if (room.antiSniping && room.endsAtMs) {
        const resetSec = clampTimerSeconds(room.resetSeconds, 10, 3, 300);
        const remainingMs = room.endsAtMs - now;
        if (remainingMs > 0 && remainingMs < resetSec * 1000) {
          room.endsAtMs = now + resetSec * 1000;
          room.secondsLeft = resetSec;
          room.lastBroadcastSec = resetSec;
        }
      }

      broadcastRoomState(room);
      ack?.({
        ok: true,
        outbidByAutoProxy,
        currentPriceLocal: room.currentPriceLocal,
        leaderName: room.highestBidder?.name,
      });
    });

    // CHAT EN VIVO (con anti-spam para salas masivas de 1,000 usuarios)
    socket.on("live:send_chat", async (payload = {}, ack) => {
      const now = Date.now();
      if (now - socket.lastChatAt < 1200) {
        return ack?.({
          ok: false,
          error: "Envía mensajes con 1 segundo de separación.",
        });
      }
      socket.lastChatAt = now;

      const room = getOrCreateRoom(payload.roomId || socket.currentLiveRoom);
      const text = String(payload.text || "").trim().slice(0, 240);
      if (!text) return ack?.({ ok: false, error: "Mensaje vacío." });

      const access = await checkBuyerAllowed(socket.user, room.hostUserId);
      if (!access.ok) {
        return ack?.({ ok: false, error: access.reason });
      }

      const msg = {
        id: `chat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        sender: socket.user.full_name || socket.user.email || "Comprador",
        userId: socket.user.id,
        text,
        createdAt: new Date().toISOString(),
      };

      room.chatMessages = [...room.chatMessages.slice(-49), msg];
      io.to(`live:${room.roomId}`).emit("live:chat_message", {
        roomId: room.roomId,
        message: msg,
      });
      ack?.({ ok: true, message: msg });
    });

    // CORAZONES Y EMOTICONES FLOTANTES (agrupados cada 400 ms para soportar 1,000 usuarios)
    socket.on("live:send_reaction", (payload = {}) => {
      const now = Date.now();
      if (now - socket.reactionWindowStart > 1000) {
        socket.reactionWindowStart = now;
        socket.reactionWindowCount = 0;
      }
      socket.reactionWindowCount += 1;
      if (socket.reactionWindowCount > 4) return;

      const room = getOrCreateRoom(payload.roomId || socket.currentLiveRoom);
      const icon = String(payload.icon || "heart").slice(0, 20);
      const emoji = String(payload.emoji || "❤️").slice(0, 8);
      if (icon === "heart") {
        room.likesCount += 1;
      }
      queueReaction(room, icon, emoji);
    });

    socket.on("disconnect", () => {
      const roomKey = socket.currentLiveRoom;
      if (!roomKey) return;
      const room = rooms.get(roomKey);
      const livekitNow = getLiveKitConfig().enabled;

      if (room && room.hostSocketId === socket.id) {
        room.hostSocketId = null;
        room.videoBroadcasting = false;
        io.to(`live:${roomKey}`).emit("live:webrtc_host_offline", {
          roomId: roomKey,
        });
        broadcastRoomState(room);
      } else if (!livekitNow && room?.hostSocketId) {
        io.to(room.hostSocketId).emit("live:webrtc_viewer_left", {
          roomId: roomKey,
          viewerSocketId: socket.id,
        });
      }
      scheduleViewerCountFlush(roomKey);
    });
  });

  return io;
}
