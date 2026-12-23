import { Router } from "express";

const DEFAULT_RATES_PER_LB = {
  GT: 5.5,
  SV: 5.2,
  HN: 5.4,
  NI: 5.8,
  CR: 6.0,
  PA: 5.0,
  MX: 5.5,
  CO: 6.2,
  DO: 5.3,
};

export function createUsMiamiShippingRouter({ pool, writeLog } = {}) {
  const router = Router();

  router.get("/api/shipping/us-miami/quote", (req, res) => {
    const originZip = String(req.query.originZip || "10001").trim();
    const destinationCountry = String(req.query.destinationCountry || "GT")
      .trim()
      .toUpperCase();
    const weightLb = Math.max(0.5, Number(req.query.weightLb) || 2);
    const ratePerLb = DEFAULT_RATES_PER_LB[destinationCountry] || 6.0;
    const estimatedUsd = Number((10 + weightLb * ratePerLb).toFixed(2));

    res.json({
      ok: true,
      route: "US_TO_MIAMI_HUB_33166",
      originZip,
      miamiHub: "33166",
      destinationCountry,
      weightLb,
      estimatedUsd,
      estimatedDays: "5-9 días hábiles",
    });
  });

  router.post("/api/shipping/us-miami/assign", async (req, res) => {
    try {
      const { orderId, usTrackingNumber, forwarderTrackingNumber, countryCode = "GT" } =
        req.body || {};

      if (pool && orderId && (forwarderTrackingNumber || usTrackingNumber)) {
        const primaryTrack = String(
          forwarderTrackingNumber || usTrackingNumber
        ).trim();
        await pool.query(
          `UPDATE public.dispatch_labels
           SET tracking_number = COALESCE($1, tracking_number),
               us_tracking_number = COALESCE($2, us_tracking_number),
               forwarder_tracking_number = COALESCE($3, forwarder_tracking_number)
           WHERE id = $4`,
          [
            primaryTrack,
            usTrackingNumber || null,
            forwarderTrackingNumber || null,
            Number(orderId),
          ]
        );
      }

      await writeLog?.({
        eventType: "US_MIAMI_TRACKING_ASSIGNED",
        actor: "system",
        countryCode: String(countryCode).toUpperCase(),
        detail: `Orden #${orderId || "N/A"} · US: ${usTrackingNumber || "N/A"} · Miami: ${forwarderTrackingNumber || "N/A"}`,
      });

      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  return router;
}

export default createUsMiamiShippingRouter;
