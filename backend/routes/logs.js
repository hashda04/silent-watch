import express from "express";
import Log from "../models/Log.js";
import { validateApiKey } from "../utils/auth.js";

const router = express.Router();

// Middleware: validate API key
router.use(validateApiKey);

// POST /api/logs
router.post("/", async (req, res) => {
  try {
    const { userId, siteUrl, events } = req.body;
    if (!userId || !siteUrl || !events) return res.status(400).json({ error: "Missing fields" });

    const log = new Log({ userId, siteUrl, events });
    await log.save();
    res.json({ status: "ok" });
  } catch (err) {
    console.error(err);
    res.status(500).json({ status: "error" });
  }
});

export default router;
