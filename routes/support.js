import express from "express";

export function createSupportRouter({
  pool,
  loadUserContext,
  requireAdmin,
  isAdminUser,
  writeLog,
}) {
  const router = express.Router();

  // 1. Crear ticket (público para recuperación de cuenta o autenticado para usuarios)
  router.post("/api/support/tickets", async (req, res) => {
    try {
      const {
        id,
        email,
        role_type = "BUYER",
        countryCode = "GT",
        countryName = "Guatemala",
        subject,
        referenceCode = "Sin referencia",
        category = "GENERAL",
        priority = "MEDIA",
        message,
      } = req.body || {};

      const cleanEmail = String(email || "").trim().toLowerCase();
      const cleanSubject = String(subject || "").trim();
      const cleanMessage = String(message || "").trim();

      if (!cleanEmail || !cleanEmail.includes("@")) {
        return res.status(400).json({ error: "Ingresa un correo electrónico válido." });
      }
      if (!cleanSubject || !cleanMessage) {
        return res.status(400).json({ error: "El asunto y el detalle del caso son obligatorios." });
      }

      const cleanCategory = String(category || "GENERAL").trim().toUpperCase();
      const isAccountRecovery = cleanCategory === "ACCOUNT_RECOVERY";
      const safeRole = ["BUYER", "SELLER", "SELLER_BASIC", "SELLER_LIVE_PRO", "LOGISTICS_PROVIDER", "ADMIN"]
        .includes(String(role_type).toUpperCase())
        ? String(role_type).toUpperCase()
        : "BUYER";

      const safePriority = isAccountRecovery
        ? "ALTA"
        : ["BAJA", "MEDIA", "ALTA"].includes(String(priority).toUpperCase())
        ? String(priority).toUpperCase()
        : "MEDIA";

      const safeStatus = isAccountRecovery ? "ESCALATED_ADMIN" : "Abierto";
      const ticketCode =
        id && String(id).trim().startsWith("TCK-")
          ? String(id).trim()
          : `TCK-${Math.floor(100000 + Math.random() * 900000)}`;

      // Intentar vincular user_id si el correo ya existe
      let matchedUserId = req.currentUser?.id || null;
      if (!matchedUserId) {
        const { rows: uRows } = await pool.query(
          "SELECT id FROM public.users WHERE LOWER(email) = $1 LIMIT 1",
          [cleanEmail]
        );
        if (uRows.length > 0) matchedUserId = uRows[0].id;
      }

      const { rows } = await pool.query(
        `INSERT INTO public.support_tickets (
           ticket_code, user_id, email, role_type, country_code, country_name,
           subject, reference_code, category, priority, message, status
         )
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
         RETURNING *, ticket_code AS id`,
        [
          ticketCode,
          matchedUserId,
          cleanEmail,
          safeRole,
          String(countryCode || "GT").toUpperCase(),
          String(countryName || countryCode || "GT").trim(),
          cleanSubject,
          String(referenceCode || "Sin referencia").trim(),
          cleanCategory,
          safePriority,
          cleanMessage,
          safeStatus,
        ]
      );

      await writeLog?.({
        eventType: isAccountRecovery ? "SOPORTE_ACCOUNT_RECOVERY" : "SOPORTE_CORREO",
        actor: cleanEmail,
        countryCode: String(countryCode || "GT").toUpperCase(),
        detail: `Ticket ${ticketCode} [${safeRole}/${cleanCategory}/${safePriority}] creado: "${cleanSubject}".`,
      });

      res.status(201).json({
        ok: true,
        ticket: rows[0],
      });
    } catch (err) {
      res.status(500).json({ error: `Error guardando ticket de soporte: ${err.message}` });
    }
  });

  // 2. Listar tickets (Admin ve todos y puede filtrar por rol/estado; usuario ve solo los suyos)
  router.get("/api/support/tickets", loadUserContext, async (req, res) => {
    try {
      const isAdmin = isAdminUser(req.currentUser);
      const roleFilter = String(req.query.role || "ALL").trim().toUpperCase();
      const statusFilter = String(req.query.status || "ALL").trim().toUpperCase();

      const conditions = [];
      const params = [];

      if (!isAdmin) {
        params.push(req.currentUser.id, req.currentUser.email.toLowerCase());
        conditions.push(`(user_id = $${params.length - 1} OR LOWER(email) = $${params.length})`);
      } else if (roleFilter && roleFilter !== "ALL") {
        params.push(roleFilter);
        conditions.push(`UPPER(role_type) = $${params.length}`);
      }

      if (statusFilter && statusFilter !== "ALL") {
        params.push(statusFilter);
        conditions.push(`UPPER(status) = $${params.length}`);
      }

      const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

      const { rows } = await pool.query(
        `SELECT id AS db_id, ticket_code AS id, user_id, email, role_type,
                country_code AS "countryCode", country_name AS "countryName",
                subject, reference_code AS "referenceCode", category, priority,
                message, status, admin_reply, assigned_to, resolved_at,
                created_at AS "createdAt", updated_at
         FROM public.support_tickets
         ${whereClause}
         ORDER BY created_at DESC
         LIMIT 100`,
        params
      );

      res.json({ tickets: rows });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // 3. Responder o cambiar estado de un ticket (solo Admin)
  router.patch("/api/support/tickets/:ticketCode", loadUserContext, requireAdmin, async (req, res) => {
    try {
      const ticketCode = String(req.params.ticketCode || "").trim();
      const { status, adminReply = "", assignedTo = null } = req.body || {};

      const allowedStatuses = ["Abierto", "EN_REVISION", "ESCALATED_ADMIN", "RESUELTO", "CERRADO"];
      const safeStatus = allowedStatuses.includes(status) ? status : "EN_REVISION";
      const isClosed = safeStatus === "RESUELTO" || safeStatus === "CERRADO";

      const { rows } = await pool.query(
        `UPDATE public.support_tickets
         SET status = $1,
             admin_reply = COALESCE(NULLIF($2, ''), admin_reply),
             assigned_to = COALESCE($3, assigned_to, $4),
             resolved_at = CASE WHEN $5 THEN now() ELSE resolved_at END,
             updated_at = now()
         WHERE ticket_code = $6
         RETURNING *, ticket_code AS id`,
        [
          safeStatus,
          String(adminReply || "").trim(),
          assignedTo,
          req.currentUser.email,
          isClosed,
          ticketCode,
        ]
      );

      if (rows.length === 0) {
        return res.status(404).json({ error: "Ticket no encontrado." });
      }

      await writeLog?.({
        eventType: "SOPORTE_TICKET_ACTUALIZADO",
        actor: req.currentUser.email,
        countryCode: rows[0].country_code || "GT",
        detail: `Ticket ${ticketCode} actualizado a ${safeStatus}.`,
      });

      res.json({ ok: true, ticket: rows[0] });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  return router;
}

export default createSupportRouter;
