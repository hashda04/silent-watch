export function validateApiKey(req, res, next) {
  const apiKey = req.headers["x-api-key"];
  if (!apiKey || !process.env.API_KEY_LIST?.includes(apiKey)) {
    return res.status(403).json({ error: "Forbidden: Invalid API Key" });
  }
  next();
}
