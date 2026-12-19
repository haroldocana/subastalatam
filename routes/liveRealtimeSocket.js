import { Server as SocketIOServer } from "socket.io";

function createInitialRoomState(roomId) {
  return {
    roomId: String(roomId),
    hostUserId: null,
    hostSocketId: null,
    videoBroadcasting: false,
    hostName: "Vendedor SubastaLatam",
    auctionOverlayVisible: false,
    activeItem: null,
    streamBannerText:
      "ENVÍO COMBINADO DISPONIBLE · VENDEDOR VERIFICADO · + ENVÍO · SIGUE PARA MÁS OFERTAS",
    minAuctionPriceLocal: 10,
    bidIncrementLocal: 1,
    shippingLocal: 0,
    currencySymbol: "Q",
    currencyCode: "GTQ",
    defaultDuration: 20,
    secondsLeft: 20,
    timerRunning: false,
    antiSniping: true,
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

function toPublicRoomSnapshot(room) {
  const nextBidLocal =
    room.bidsCount === 0
      ? Number(room.minAuctionPriceLocal)
      : Number((room.currentPriceLocal + room.bidIncrementLocal).toFixed(2));

  return {
    roomId: room.roomId,
    hostUserId: room.hostUserId,
    hostSocketId: room.hostSocketId,
    videoBroadcasting: Boolean(room.videoBroadcasting && room.hostSocketId),
    hostName: room.hostName,
    auctionOverlayVisible: room.auctionOverlayVisible,
    activeItem: room.activeItem,
    streamBannerText: room.streamBannerText,
    minAuctionPriceLocal: room.minAuctionPriceLocal,
    bidIncrementLocal: room.bidIncrementLocal,
    shippingLocal: room.shippingLocal,
    currencySymbol: room.currencySymbol,
    currencyCode: room.currencyCode,
    defaultDuration: room.defaultDuration,
    secondsLeft: room.secondsLeft,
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
    serverTime: Date.now(),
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
    transports: ["websocket", "polling"],
    pingInterval: 20000,
    pingTimeout: 20000,
  });

  // Salas activas en memoria (fuente única de verdad para reloj, pujas, chat y señalización WebRTC)
  const rooms = new Map();

  function getOrCreateRoom(roomId) {
    const key = String(roomId || "main").trim() || "main";
    if (!rooms.has(key)) {
      rooms.set(key, createInitialRoomState(key));
    }
    return rooms.get(key);
  }

  function updateRoomViewerCount(roomId) {
    const key = String(roomId || "main");
    const room = rooms.get(key);
    if (!room) return;
    const socketsInRoom = io.sockets.adapter.rooms.get(`live:${key}`);
    room.viewersCount = socketsInRoom ? socketsInRoom.size : 0;
    io.to(`live:${key}`).emit("live:viewers", {
      roomId: key,
      viewersCount: room.viewersCount,
    });
  }

  function broadcastRoomState(room) {
    room.updatedAt = Date.now();
    io.to(`live:${room.roomId}`).emit("live:state", toPublicRoomSnapshot(room));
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
        return {
          ok: false,
          reason:
            "Cuenta sancionada por superar 2 compras sin pagar (Unpaid).",
        };
      }

      if (sellerId) {
        const { rows: blocked } = await pool.query(
          `SELECT 1 FROM public.seller_blocked_buyers
           WHERE seller_user_id = $1 AND buyer_user_id = $2
           LIMIT 1`,
          [sellerId, user.id]
        );
        if (blocked.length > 0) {
          return {
            ok: false,
            reason: "El vendedor te ha bloqueado de sus transmisiones Live.",
          };
        }
      }
    } catch {
      // Continúa si la tabla aún no ha sido inicializada
    }

    return { ok: true };
  }

  function settleRoomLot(room, reason = "TIMER_ZERO") {
    room.timerRunning = false;
    room.secondsLeft = 0;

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

  // Reloj maestro en el servidor (1 tick por segundo para todas las salas activas)
  const masterTicker = setInterval(() => {
    for (const room of rooms.values()) {
      if (!room.timerRunning || room.lotState !== "LIVE") continue;

      if (room.secondsLeft <= 1) {
        settleRoomLot(room, "TIMER_ZERO");
      } else {
        room.secondsLeft -= 1;
        io.to(`live:${room.roomId}`).emit("live:tick", {
          roomId: room.roomId,
          secondsLeft: room.secondsLeft,
          timerRunning: room.timerRunning,
          lotState: room.lotState,
        });
      }
    }
  }, 1000);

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
    if (socket.user?.id) {
      socket.join(`user:${socket.user.id}`);
    }

    socket.on("live:join", ({ roomId = "main" } = {}, ack) => {
      const key = String(roomId || "main").trim() || "main";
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
        } else if (prevRoom?.hostSocketId) {
          io.to(prevRoom.hostSocketId).emit("live:webrtc_viewer_left", {
            roomId: prevRoomKey,
            viewerSocketId: socket.id,
          });
        }
        socket.leave(`live:${prevRoomKey}`);
        updateRoomViewerCount(prevRoomKey);
      }

      socket.currentLiveRoom = key;
      socket.join(`live:${key}`);
      const room = getOrCreateRoom(key);
      updateRoomViewerCount(key);

      const snapshot = toPublicRoomSnapshot(room);
      socket.emit("live:state", snapshot);
      if (typeof ack === "function") ack({ ok: true, state: snapshot });
    });

    socket.on("live:leave", ({ roomId } = {}) => {
      const key = String(roomId || socket.currentLiveRoom || "");
      if (!key) return;
      const room = rooms.get(key);
      if (room && room.hostSocketId === socket.id) {
        room.hostSocketId = null;
        room.videoBroadcasting = false;
        io.to(`live:${key}`).emit("live:webrtc_host_offline", { roomId: key });
        broadcastRoomState(room);
      } else if (room?.hostSocketId) {
        io.to(room.hostSocketId).emit("live:webrtc_viewer_left", {
          roomId: key,
          viewerSocketId: socket.id,
        });
      }
      socket.leave(`live:${key}`);
      if (socket.currentLiveRoom === key) socket.currentLiveRoom = null;
      updateRoomViewerCount(key);
    });

    // =======================================================================
    // SEÑALIZACIÓN WEBRTC: VIDEO Y AUDIO EN VIVO MULTIUSUARIO (PASO 2)
    // =======================================================================
    socket.on("live:webrtc_host_start", (payload = {}, ack) => {
      const room = getOrCreateRoom(payload.roomId || socket.currentLiveRoom);
      if (!canControlRoom(socket.user, room)) {
        return ack?.({
          ok: false,
          error: "Solo el vendedor anfitrión puede transmitir video en esta sala.",
        });
      }

      if (!room.hostUserId && socket.user?.id) {
        room.hostUserId = socket.user.id;
        room.hostName =
          socket.user.full_name || socket.user.email || room.hostName;
      }
      room.hostSocketId = socket.id;
      room.videoBroadcasting = true;

      broadcastRoomState(room);
      socket.to(`live:${room.roomId}`).emit("live:webrtc_host_online", {
        roomId: room.roomId,
        hostSocketId: socket.id,
      });
      ack?.({ ok: true, hostSocketId: socket.id });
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
      io.to(room.hostSocketId).emit("live:webrtc_viewer_joined", {
        roomId: room.roomId,
        viewerSocketId: socket.id,
      });
      ack?.({ ok: true, hostSocketId: room.hostSocketId });
    });

    socket.on("live:webrtc_offer", ({ targetSocketId, roomId, sdp } = {}) => {
      if (!targetSocketId || !sdp) return;
      io.to(targetSocketId).emit("live:webrtc_offer", {
        fromSocketId: socket.id,
        roomId: roomId || socket.currentLiveRoom,
        sdp,
      });
    });

    socket.on("live:webrtc_answer", ({ targetSocketId, roomId, sdp } = {}) => {
      if (!targetSocketId || !sdp) return;
      io.to(targetSocketId).emit("live:webrtc_answer", {
        fromSocketId: socket.id,
        roomId: roomId || socket.currentLiveRoom,
        sdp,
      });
    });

    socket.on("live:webrtc_ice", ({ targetSocketId, roomId, candidate } = {}) => {
      if (!targetSocketId || !candidate) return;
      io.to(targetSocketId).emit("live:webrtc_ice", {
        fromSocketId: socket.id,
        roomId: roomId || socket.currentLiveRoom,
        candidate,
      });
    });

    // =======================================================================
    // CONTROLES DEL VENDEDOR (LOTE, RELOJ, MARQUESINA, SUBTÍTULOS CC)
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
      const duration = Math.min(
        300,
        Math.max(5, Math.round(Number(payload.durationSeconds) || 20))
      );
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
      room.secondsLeft = duration;
      room.currentPriceLocal = room.minAuctionPriceLocal;
      room.bidsCount = 0;
      room.highestBidder = null;
      room.highestMaxProxy = null;
      room.lastWinner = null;
      room.auctionOverlayVisible = true;
      room.lotState = payload.autoStartClock ? "LIVE" : "STANDBY";
      room.timerRunning = Boolean(payload.autoStartClock);

      broadcastRoomState(room);
      ack?.({ ok: true, state: toPublicRoomSnapshot(room) });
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
        if (
          room.secondsLeft <= 0 ||
          room.lotState === "WON" ||
          room.lotState === "ENDED_NO_BIDS"
        ) {
          room.secondsLeft = room.defaultDuration;
          room.bidsCount = 0;
          room.highestBidder = null;
          room.highestMaxProxy = null;
          room.currentPriceLocal = room.minAuctionPriceLocal;
          room.lastWinner = null;
        }
        room.lotState = "LIVE";
        room.timerRunning = true;
      } else if (action === "PAUSE") {
        room.timerRunning = false;
      } else if (action === "ADD_TIME") {
        const extra = Math.min(120, Math.max(5, Number(payload.seconds) || 10));
        room.auctionOverlayVisible = true;
        room.secondsLeft = Math.min(300, room.secondsLeft + extra);
        room.lotState = "LIVE";
        room.timerRunning = true;
      } else if (action === "RESTART") {
        const sec = Math.min(
          300,
          Math.max(5, Number(payload.seconds) || room.defaultDuration)
        );
        room.defaultDuration = sec;
        room.secondsLeft = sec;
        room.auctionOverlayVisible = true;
        room.lotState = "LIVE";
        room.timerRunning = true;
      } else if (action === "SET_PRESET") {
        const sec = Math.min(
          300,
          Math.max(5, Number(payload.seconds) || 20)
        );
        room.defaultDuration = sec;
        if (!room.timerRunning) room.secondsLeft = sec;
      } else if (action === "ANTI_SNIPING") {
        room.antiSniping = Boolean(payload.enabled);
      }

      broadcastRoomState(room);
      ack?.({ ok: true, state: toPublicRoomSnapshot(room) });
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
          timestamp: Date.now(),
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
          timestamp: Date.now(),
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
          timestamp: Date.now(),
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

      if (room.antiSniping && room.secondsLeft <= 5 && room.secondsLeft > 0) {
        room.secondsLeft += 10;
      }

      broadcastRoomState(room);
      ack?.({
        ok: true,
        outbidByAutoProxy,
        currentPriceLocal: room.currentPriceLocal,
        leaderName: room.highestBidder?.name,
      });
    });

    // CHAT EN VIVO
    socket.on("live:send_chat", async (payload = {}, ack) => {
      const room = getOrCreateRoom(payload.roomId || socket.currentLiveRoom);
      const text = String(payload.text || "").trim().slice(0, 260);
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

    // CORAZONES Y EMOTICONES FLOTANTES
    socket.on("live:send_reaction", (payload = {}) => {
      const room = getOrCreateRoom(payload.roomId || socket.currentLiveRoom);
      const icon = String(payload.icon || "heart").slice(0, 20);
      const emoji = String(payload.emoji || "❤️").slice(0, 8);
      if (icon === "heart") {
        room.likesCount += 1;
      }
      io.to(`live:${room.roomId}`).emit("live:reaction", {
        roomId: room.roomId,
        icon,
        emoji,
        likesCount: room.likesCount,
      });
    });

    socket.on("disconnect", () => {
      const roomKey = socket.currentLiveRoom;
      if (!roomKey) return;
      const room = rooms.get(roomKey);
      if (room && room.hostSocketId === socket.id) {
        room.hostSocketId = null;
        room.videoBroadcasting = false;
        io.to(`live:${roomKey}`).emit("live:webrtc_host_offline", {
          roomId: roomKey,
        });
        broadcastRoomState(room);
      } else if (room?.hostSocketId) {
        io.to(room.hostSocketId).emit("live:webrtc_viewer_left", {
          roomId: roomKey,
          viewerSocketId: socket.id,
        });
      }
      updateRoomViewerCount(roomKey);
    });
  });

  return io;
}
