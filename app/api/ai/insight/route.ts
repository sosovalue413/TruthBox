import { type AiInsight, type MoodSignal } from "@/lib/truthbox"

export const runtime = "nodejs"

const crisisPatterns = [
  /\bkill\s+(myself|me)\b/i,
  /\bsuicid(e|al)\b/i,
  /\bself[-\s]?harm\b/i,
  /\bhurt\s+myself\b/i,
  /\bend\s+(it|my life|everything)\b/i,
  /\bno\s+reason\s+to\s+live\b/i,
  /\bcan't\s+go\s+on\b/i,
  /\bcannot\s+go\s+on\b/i,
  /\boverdose\b/i,
]
const moodSignals: MoodSignal[] = ["sadness", "stress", "anxiety", "anger", "hope", "neutral"]
const rateLimit = new Map<string, { count: number; resetAt: number }>()

function hasCrisisSignal(content: string) {
  return crisisPatterns.some((pattern) => pattern.test(content))
}

function localInsight(content: string, model = "local-fallback"): AiInsight {
  const lower = content.toLowerCase()
  const safeMode = hasCrisisSignal(content)
  const moodSignal: MoodSignal = lower.includes("angry")
    ? "anger"
    : lower.includes("anxious") || lower.includes("scared") || lower.includes("fear")
      ? "anxiety"
      : lower.includes("sad") || lower.includes("lonely") || lower.includes("failing")
        ? "sadness"
        : lower.includes("stress") || lower.includes("burnout") || lower.includes("relapse")
          ? "stress"
          : lower.includes("hope") || lower.includes("better")
            ? "hope"
            : "neutral"

  const moodScore = safeMode ? 92 : moodSignal === "neutral" ? 38 : moodSignal === "hope" ? 26 : 68
  const insight = safeMode
    ? "This sounds urgent and heavy. Please contact local emergency help, a crisis line, or a trusted person now, move away from anything you could use to hurt yourself, and focus only on the next safe few minutes."
    : moodSignal === "anxiety"
      ? "There is a lot of uncertainty in this. Name the smallest next step, keep it reversible, and avoid forcing a life-sized decision while your body is in alarm mode."
      : moodSignal === "sadness"
        ? "You are describing pain that deserves company, not judgment. Try sharing one honest sentence with a safe person and let the support be simple."
        : moodSignal === "stress"
          ? "Your system sounds overloaded. Reduce the problem to one practical action for the next hour, then come back when your body has a little more room."
          : moodSignal === "anger"
            ? "The anger is carrying a boundary. Pause before acting, write the boundary in one sentence, and choose a response that protects your future self."
            : "This is worth saying out loud. Keep the confession specific, choose one supportive reply, and let yourself be helped without proving anything."

  return { moodSignal, moodScore, safeMode, insight, model }
}

function normalizeMoodSignal(value: unknown, fallback: MoodSignal): MoodSignal {
  if (typeof value !== "string") return fallback
  const normalized = value.toLowerCase().trim()

  if (moodSignals.includes(normalized as MoodSignal)) return normalized as MoodSignal
  if (["anxious", "fear", "scared", "panic", "worried"].includes(normalized)) return "anxiety"
  if (["sad", "depressed", "lonely", "grief"].includes(normalized)) return "sadness"
  if (["stressed", "burnout", "overwhelmed"].includes(normalized)) return "stress"
  if (["angry", "rage", "frustrated"].includes(normalized)) return "anger"
  if (["hopeful", "optimistic"].includes(normalized)) return "hope"

  return fallback
}

function normalizeInsight(
  value: unknown,
  content: string,
  model: string,
  usage?: AiInsight["usage"],
): AiInsight {
  const fallback = localInsight(content)
  const parsed = typeof value === "object" && value !== null ? (value as Partial<AiInsight>) : {}
  const moodScore = Number(parsed.moodScore)
  const highRisk = hasCrisisSignal(content)
  const safeMode = highRisk || (parsed.safeMode === true && Number.isFinite(moodScore) && moodScore >= 80)
  const parsedInsight = typeof parsed.insight === "string" && parsed.insight.trim() ? parsed.insight.trim() : ""

  return {
    moodSignal: normalizeMoodSignal(parsed.moodSignal, fallback.moodSignal),
    moodScore: Number.isFinite(moodScore) ? Math.max(0, Math.min(100, Math.round(moodScore))) : fallback.moodScore,
    safeMode,
    insight: highRisk ? fallback.insight : parsedInsight || fallback.insight,
    model,
    usage,
  }
}

function chooseModel(requested?: string) {
  const defaultModel = "gpt-4.1-mini"
  const allowed = (process.env.OPENAI_ALLOWED_MODELS || "gpt-4.1-mini,gpt-4.1,gpt-4o-mini")
    .split(",")
    .map((model) => model.trim())
    .filter(Boolean)
  const configuredFallback = process.env.OPENAI_MODEL?.trim()
  const fallback =
    configuredFallback && allowed.includes(configuredFallback) ? configuredFallback : allowed[0] || defaultModel

  if (!requested || requested === "auto") return fallback
  return allowed.includes(requested) ? requested : fallback
}

function checkRateLimit(request: Request) {
  const limit = Number(process.env.AI_RATE_LIMIT_PER_HOUR || "30")
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local"
  const now = Date.now()
  const bucket = rateLimit.get(ip)

  if (!bucket || bucket.resetAt <= now) {
    rateLimit.set(ip, { count: 1, resetAt: now + 60 * 60 * 1000 })
    return true
  }

  if (bucket.count >= limit) return false
  bucket.count += 1
  return true
}

export async function POST(request: Request) {
  const { content, model: requestedModel } = (await request.json()) as { content?: string; model?: string }
  const text = content?.trim()

  if (!text) {
    return Response.json({ error: "Content is required" }, { status: 400 })
  }

  if (!checkRateLimit(request)) {
    return Response.json({ ...localInsight(text), rateLimited: true }, { headers: { "x-truthbox-ai-fallback": "rate-limit" } })
  }

  const apiKey = process.env.OPENAI_API_KEY
  if (!apiKey) {
    return Response.json(localInsight(text), { headers: { "x-truthbox-ai-fallback": "missing-key" } })
  }

  const model = chooseModel(requestedModel)

  try {
    const response = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        input: [
          {
            role: "system",
            content:
              "Return JSON only. Use exactly this schema: moodSignal is one of sadness, stress, anxiety, anger, hope, neutral; moodScore is 0-100 where higher means more emotional risk; safeMode is true for self-harm, crisis, coercion, abuse, or immediate danger; insight is supportive, brief, nonjudgmental, and never asks the user to keep dangerous feelings secret.",
          },
          {
            role: "user",
            content: text,
          },
        ],
      }),
    })

    if (!response.ok) {
      return Response.json(localInsight(text), { headers: { "x-truthbox-ai-fallback": "upstream" } })
    }

    const data = await response.json()
    const outputText =
      data.output_text ||
      data.output?.flatMap((item: { content?: { text?: string }[] }) => item.content || []).find((item: { text?: string }) => item.text)?.text

    if (!outputText) {
      return Response.json(localInsight(text), { headers: { "x-truthbox-ai-fallback": "empty-output" } })
    }

    const usage = data.usage
      ? {
          inputTokens: Number(data.usage.input_tokens || 0),
          outputTokens: Number(data.usage.output_tokens || 0),
          totalTokens: Number(data.usage.total_tokens || 0),
        }
      : undefined

    return Response.json(normalizeInsight(JSON.parse(outputText), text, model, usage))
  } catch {
    return Response.json(localInsight(text), { headers: { "x-truthbox-ai-fallback": "exception" } })
  }
}
