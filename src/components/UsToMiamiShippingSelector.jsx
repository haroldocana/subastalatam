import express from "express";

export function createUsMiamiShippingRouter({ pool, writeLog } = {}) {
  const router = express.Router();

  router.get("/api/shipping/us-miami/quotes", async (req, res) => {
    const destination = String(req.query?.destination || "GT").toUpperCase();
    const weightLb = Math.max(0.5, Number(req.query?.weightLb) || 2);

    res.json({
      ok: true,
      hub: {
        code: "MIA-33166",
        address: "Miami Hub 33166, FL, USA",
      },
      destination,
      weightLb,
      quotes: [
        {
          carrier: "USPS / Miami Hub",
          serviceLeg: "US_TO_MIAMI_TO_LATAM",
          estimatedDays: "5-9 días hábiles",
          estimatedUsd: Number((12 + weightLb * 4.5).toFixed(2)),
        },
      ],
    });
  });

  router.post("/api/shipping/us-miami/select", async (req, res) => {
    const destination = String(req.body?.destinationCountry || "GT").toUpperCase();
    if (typeof writeLog === "function") {
      await writeLog({
        eventType: "US_MIAMI_SHIPPING_SELECTED",
        actor: req.currentUser?.email || "sistema",
        countryCode: destination,
        detail: `Cotización Dual-Leg US -> Miami Hub (33166) -> ${destination} seleccionada.`,
      });
    }
    res.json({ ok: true, poolReady: Boolean(pool) });
  });

  return router;
}
