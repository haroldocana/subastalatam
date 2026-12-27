import crypto from "crypto";
import express from "express";

function sha256(text) {
  return crypto.createHash("sha256").update(String(text || "")).digest("hex");
}

export function createCommunicationsAuditRouter({
  pool,
  loadUserContext,
  requireAdmin,
  isAdminUser,
  writeLog,
}) {
  const router = express.Router();

  // Abrir o recuperar sala de chat (orden, live o soporte)
  router.post("/api/chat/rooms/open", loadUserContext, async (req, res) => {
    try {
      const roomType = String(req.body?.roomType || "SUPPORT_ROOM").toUpperCase();
      const referenceCode = String(req.body?.referenceCode || "").trim();
      const listingId = req.body?.listingId ? Number(req.body.listingId) : null;
      const orderId = req.body?.orderId ? Number(req.body.orderId) : null;
      const countryCode = String(req.body?.countryCode || req.currentUser.country_code || "GT").toUpperCase();

      if (!["LIVE_ROOM", "ORDER_ROOM", "SUPPORT_ROOM"].includes(roomType)) {
        return res.status(400).json({ error: "roomType inválido." });
      }
      if (!referenceCode) {
        return res.status(400).json({ error: "referenceCode es obligatorio." });
      }

      const existing = await pool.query(
        `SELECT * FROM public.chat_rooms
         WHERE room_type = $1 AND reference_code = $2
         ORDER BY id DESC LIMIT 1`,
        [roomType, referenceCode]
      );
      if (existing.rows.length > 0) {
        return res.json({ ok: true, room: existing.rows[0] });
      }

      const { rows } = await pool.query(
        `INSERT INTO public.chat_rooms
           (room_type, reference_code, listing_id, order_id, country_code, created_by_user_id)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING *`,
        [roomType, referenceCode, listingId, orderId, countryCode, req.currentUser.id]
      );

      res.status(201).json({ ok: true, room: rows[0] });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Enviar y grabar mensaje en sala (emite por Socket.IO si está disponible)
  router.post("/api/chat/rooms/:roomId/messages", loadUserContext, async (req, res) => {
    try {
      const roomId = Number(req.params.roomId);
      const body = String(req.body?.body || "").trim();
      const attachments = Array.isArray(req.body?.attachments) ? req.body.attachments : [];

      if (!Number.isInteger(roomId) || roomId <= 0) {
        return res.status(400).json({ error: "roomId inválido." });
      }
      if (!body) {
        return res.status(400).json({ error: "El mensaje no puede estar vacío." });
      }

      const roomRes = await pool.query("SELECT * FROM public.chat_rooms WHERE id = $1", [roomId]);
      if (roomRes.rowCount === 0) {
        return res.status(404).json({ error: "Sala no encontrada." });
      }

      const senderRole = isAdminUser(req.currentUser)
        ? "ADMIN"
        : String(req.currentUser.role_type || "BUYER").toUpperCase();
      const hash = sha256(`${roomId}|${req.currentUser.email}|${Date.now()}|${body}`);

      const { rows } = await pool.query(
        `INSERT INTO public.chat_messages
           (room_id, sender_user_id, sender_email, sender_role, body, attachments_json, message_hash_sha256)
         VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7)
         RETURNING *`,
        [
          roomId,
          req.currentUser.id,
          req.currentUser.email,
          senderRole,
          body.slice(0, 4000),
          JSON.stringify(attachments.slice(0, 5)),
          hash,
        ]
      );

      const message = rows[0];
      req.app?.get("io")?.to(`chat_room_${roomId}`).emit("chat:message", message);

      res.status(201).json({ ok: true, message });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Historial de una sala (solo admin o participantes)
  router.get("/api/chat/rooms/:roomId/messages", loadUserContext, async (req, res) => {
    try {
      const roomId = Number(req.params.roomId);
      if (!Number.isInteger(roomId) || roomId <= 0) {
        return res.status(400).json({ error: "roomId inválido." });
      }

      const roomRes = await pool.query("SELECT * FROM public.chat_rooms WHERE id = $1", [roomId]);
      if (roomRes.rowCount === 0) {
        return res.status(404).json({ error: "Sala no encontrada." });
      }

      const isAdmin = isAdminUser(req.currentUser);
      if (!isAdmin) {
        const part = await pool.query(
          `SELECT 1 FROM public.chat_messages
           WHERE room_id = $1 AND sender_user_id = $2 LIMIT 1`,
          [roomId, req.currentUser.id]
        );
        const room = roomRes.rows[0];
        if (part.rowCount === 0 && Number(room.created_by_user_id) !== Number(req.currentUser.id)) {
          return res.status(403).json({ error: "Sin acceso a esta conversación." });
        }
      }

      const { rows } = await pool.query(
        `SELECT * FROM public.chat_messages
         WHERE room_id = $1 ORDER BY created_at ASC, id ASC LIMIT 300`,
        [roomId]
      );
      res.json({ room: roomRes.rows[0], messages: rows });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Registrar y despachar correo de soporte/pago vinculado a referencia
  router.post("/api/support/emails/send", loadUserContext, async (req, res) => {
    try {
      const toEmail = String(req.body?.toEmail || "soporte@subastalatam.com").trim().toLowerCase();
      const subject = String(req.body?.subject || "").trim();
      const bodyText = String(req.body?.bodyText || "").trim();
      const referenceCode = String(req.body?.referenceCode || "").trim() || null;

      if (!subject || !bodyText) {
        return res.status(400).json({ error: "Asunto y mensaje son obligatorios." });
      }

      const messageId = `msg_${crypto.randomBytes(8).toString("hex")}`;
      const { rows } = await pool.query(
        `INSERT INTO public.support_emails_log
           (direction, reference_code, user_id, from_email, to_email, subject, body_text, provider, provider_message_id, status)
         VALUES ('OUTBOUND', $1, $2, $3, $4, $5, $6, 'AUDIT_LOG', $7, 'RECORDED')
         RETURNING *`,
        [
          referenceCode,
          req.currentUser.id,
          req.currentUser.email,
          toEmail,
          subject.slice(0, 240),
          bodyText.slice(0, 8000),
          messageId,
        ]
      );

      await writeLog?.({
        eventType: "SOPORTE_EMAIL_GRABADO",
        actor: req.currentUser.email,
        countryCode: req.currentUser.country_code || "GT",
        detail: `Correo ${messageId} (${subject}) ref=${referenceCode || "N/A"}.`,
      });

      res.status(201).json({ ok: true, emailLog: rows[0] });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Consola Admin: auditoría unificada de chats y correos (con filtro CSV)
  router.get("/api/admin/communications/audit", loadUserContext, requireAdmin, async (req, res) => {
    try {
      const q = String(req.query?.q || "").trim().toLowerCase();
      const channel = String(req.query?.channel || "ALL").toUpperCase();
      const format = String(req.query?.format || "json").toLowerCase();

      const chatsRes =
        channel === "EMAIL"
          ? { rows: [] }
          : await pool.query(
              `SELECT m.id, 'CHAT' AS channel, r.room_type, r.reference_code,
                      m.sender_email AS actor, m.sender_role AS role,
                      m.body AS content, m.message_hash_sha256 AS integrity_ref,
                      m.created_at
               FROM public.chat_messages m
               JOIN public.chat_rooms r ON r.id = m.room_id
               ORDER BY m.created_at DESC LIMIT 300`
            );

      const emailsRes =
        channel === "CHAT"
          ? { rows: [] }
          : await pool.query(
              `SELECT id, 'EMAIL' AS channel, direction AS room_type, reference_code,
                      from_email AS actor, status AS role,
                      (subject || ' — ' || body_text) AS content,
                      provider_message_id AS integrity_ref, created_at
               FROM public.support_emails_log
               ORDER BY created_at DESC LIMIT 300`
            );

      let items = [...chatsRes.rows, ...emailsRes.rows].sort(
        (a, b) => new Date(b.created_at) - new Date(a.created_at)
      );

      if (q) {
        items = items.filter(
          (it) =>
            String(it.reference_code || "").toLowerCase().includes(q) ||
            String(it.actor || "").toLowerCase().includes(q) ||
            String(it.content || "").toLowerCase().includes(q)
        );
      }

      if (format === "csv") {
        const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
        const csv = [
          "id,channel,room_type,reference_code,actor,role,integrity_ref,created_at,content",
          ...items.map((i) =>
            [
              i.id,
              i.channel,
              i.room_type,
              i.reference_code,
              i.actor,
              i.role,
              i.integrity_ref,
              i.created_at,
              i.content,
            ]
              .map(esc)
              .join(",")
          ),
        ].join("\r\n");
        res.setHeader("Content-Type", "text/csv; charset=utf-8");
        res.setHeader("Content-Disposition", 'attachment; filename="comunicaciones-audit.csv"');
        return res.send(`\uFEFF${csv}`);
      }

      res.json({ total: items.length, items });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  return router;
}

export default createCommunicationsAuditRouter;
