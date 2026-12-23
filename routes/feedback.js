import express from "express";

export function createFeedbackRouter({ pool, requireAuth }) {
  const router = express.Router();

  // 1. Resumen de reputación y últimas reseñas de un vendedor
  router.get("/seller/:sellerId", async (req, res) => {
    const sellerId = Number(req.params.sellerId);
    if (!Number.isInteger(sellerId) || sellerId <= 0) {
      return res.status(400).json({ error: "sellerId inválido." });
    }

    try {
      const summaryQuery = await pool.query(
        `
        SELECT
          COUNT(*)::int AS total_count,
          COUNT(*) FILTER (WHERE rating = 'POSITIVE')::int AS positive_count,
          COUNT(*) FILTER (WHERE rating = 'NEUTRAL')::int AS neutral_count,
          COUNT(*) FILTER (WHERE rating = 'NEGATIVE')::int AS negative_count,
          ROUND(AVG(accuracy_stars)::numeric, 2) AS avg_accuracy,
          ROUND(AVG(communication_stars)::numeric, 2) AS avg_communication,
          ROUND(AVG(shipping_speed_stars)::numeric, 2) AS avg_shipping_speed,
          ROUND(AVG(packaging_stars)::numeric, 2) AS avg_packaging
        FROM public.live_feedback
        WHERE seller_user_id = $1
        `,
        [sellerId]
      );

      const reviewsQuery = await pool.query(
        `
        SELECT
          id, order_id, listing_id, live_session_id, country_code,
          rating, accuracy_stars, communication_stars,
          shipping_speed_stars, packaging_stars,
          comment, seller_reply, created_at
        FROM public.live_feedback
        WHERE seller_user_id = $1
        ORDER BY created_at DESC
        LIMIT 30
        `,
        [sellerId]
      );

      const s = summaryQuery.rows[0] || {};
      const total = Number(s.total_count || 0);
      const positive = Number(s.positive_count || 0);
      const positivePercent =
        total > 0 ? Number(((positive / total) * 100).toFixed(1)) : 100;

      return res.json({
        sellerId,
        positivePercent,
        totalCount: total,
        summary: s,
        reviews: reviewsQuery.rows,
      });
    } catch (err) {
      return res
        .status(500)
        .json({ error: `Error cargando reputación: ${err.message}` });
    }
  });

  // 2. Publicar feedback verificado (1 valoración por orden)
  router.post("/", requireAuth, async (req, res) => {
    const buyerUserId = Number(req.currentUser?.id || req.user?.id);
    if (!Number.isInteger(buyerUserId) || buyerUserId <= 0) {
      return res.status(401).json({ error: "Usuario no autenticado." });
    }

    const {
      orderId,
      listingId = null,
      liveSessionId = null,
      sellerUserId,
      countryCode = "GT",
      rating,
      accuracyStars = 5,
      communicationStars = 5,
      shippingSpeedStars = 5,
      packagingStars = 5,
      comment = "",
    } = req.body || {};

    const cleanRating = String(rating || "").toUpperCase();
    if (!["POSITIVE", "NEUTRAL", "NEGATIVE"].includes(cleanRating)) {
      return res.status(400).json({
        error: "Rating inválido. Usa POSITIVE, NEUTRAL o NEGATIVE.",
      });
    }
    if (!orderId || !sellerUserId) {
      return res
        .status(400)
        .json({ error: "orderId y sellerUserId son obligatorios." });
    }
    if (String(comment).length > 280) {
      return res
        .status(400)
        .json({ error: "El comentario no debe superar 280 caracteres." });
    }

    const clampStars = (val) => {
      const n = Number(val);
      if (!Number.isFinite(n)) return 5;
      return Math.min(5, Math.max(1, Math.round(n)));
    };

    try {
      const insert = await pool.query(
        `
        INSERT INTO public.live_feedback (
          order_id, listing_id, live_session_id, seller_user_id, buyer_user_id,
          country_code, rating, accuracy_stars, communication_stars,
          shipping_speed_stars, packaging_stars, comment
        )
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
        RETURNING *
        `,
        [
          Number(orderId),
          listingId ? Number(listingId) : null,
          liveSessionId ? String(liveSessionId) : null,
          Number(sellerUserId),
          buyerUserId,
          String(countryCode).toUpperCase().slice(0, 4),
          cleanRating,
          clampStars(accuracyStars),
          clampStars(communicationStars),
          clampStars(shippingSpeedStars),
          clampStars(packagingStars),
          String(comment || "").trim(),
        ]
      );

      return res.status(201).json({ feedback: insert.rows[0] });
    } catch (err) {
      if (err.code === "23505") {
        return res
          .status(409)
          .json({ error: "Esta orden ya tiene una calificación registrada." });
      }
      return res
        .status(500)
        .json({ error: `Error guardando feedback: ${err.message}` });
    }
  });

  // 3. Réplica única del vendedor debajo del comentario
  router.post("/:feedbackId/reply", requireAuth, async (req, res) => {
    const feedbackId = Number(req.params.feedbackId);
    const sellerUserId = Number(req.currentUser?.id || req.user?.id);
    const replyText = String(req.body?.reply || "").trim().slice(0, 280);

    if (!Number.isInteger(feedbackId) || feedbackId <= 0) {
      return res.status(400).json({ error: "feedbackId inválido." });
    }
    if (!replyText) {
      return res
        .status(400)
        .json({ error: "Escribe una respuesta antes de enviar." });
    }

    try {
      const updated = await pool.query(
        `
        UPDATE public.live_feedback
        SET seller_reply = $1
        WHERE id = $2 AND seller_user_id = $3 AND seller_reply IS NULL
        RETURNING *
        `,
        [replyText, feedbackId, sellerUserId]
      );

      if (updated.rowCount === 0) {
        return res.status(404).json({
          error:
            "No se encontró el feedback, no eres el vendedor o ya respondieron.",
        });
      }
      return res.json({ feedback: updated.rows[0] });
    } catch (err) {
      return res
        .status(500)
        .json({ error: `Error guardando réplica: ${err.message}` });
    }
  });

  return router;
}

export default createFeedbackRouter;
