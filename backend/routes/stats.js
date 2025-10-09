import express from "express";
import Log from "../models/Log.js";
import { validateApiKey } from "../utils/auth.js";

const router = express.Router();
router.use(validateApiKey);

router.get("/", async (req, res) => {
  try {
    const { userId } = req.query;
    if (!userId) return res.status(400).json({ error: "Missing userId" });

    const since = new Date(Date.now() - 5 * 60 * 1000);
    const total = await Log.countDocuments({ userId, timestamp: { $gte: since } });
    const failures = await Log.countDocuments({ userId, timestamp: { $gte: since }, "events.failureType": { $exists: true } });

    res.json({
      total,
      failures,
      failureRate: total ? (failures / total) * 100 : 0
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Internal error" });
  }
});

export default router;
