const Groq = require("groq-sdk");

// Only this model is ever allowed, regardless of what a client requests —
// keeps the server key from being used to call arbitrary/expensive models.
const ALLOWED_MODEL = "openai/gpt-oss-20b";
const MAX_TOKENS_CAP = 2000;

const groq = new Groq({ apiKey: process.env.GROQ_API_KEY || "" });

module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    res.status(405).json({ error: "Method not allowed" });
    return;
  }

  const { messages, max_completion_tokens } = req.body || {};

  if (!Array.isArray(messages) || messages.length === 0) {
    res.status(400).json({ error: "messages array is required" });
    return;
  }

  const cappedTokens = Math.min(Number(max_completion_tokens) || 1024, MAX_TOKENS_CAP);

  try {
    const completion = await groq.chat.completions.create({
      model: ALLOWED_MODEL,
      messages,
      max_completion_tokens: cappedTokens,
    });
    res.status(200).json(completion);
  } catch (err) {
    const status = err?.status || 500;
    res.status(status).json({ error: err?.message || "Groq request failed" });
  }
};
