import { type AiInsight, type MoodSignal } from "@/lib/truthbox"

export const runtime = "edge"

const riskWords = ["kill myself", "suicide", "self harm", "hurt myself", "end it"]
const moodSignals: MoodSignal[] = ["sadness", "stress", "anxiety", "anger", "hope", "neutral"]

function localInsight(content: string): AiInsight {
  const lower = content.toLowerCase()
  const safeMode = riskWords.some((word) => lower.includes(word))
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
    ? "This sounds urgent and heavy. Please contact a local crisis line or a trusted person now, move away from anything you could use to hurt yourself, and focus only on the next safe few minutes."
    : moodSignal === "anxiety"
      ? "There is a lot of uncertainty in this. Name the smallest next step, keep it reversible, and avoid forcing a life-sized decision while your body is in alarm mode."
      : moodSignal === "sadness"
        ? "You are describing pain that deserves company, not judgment. Try sharing one honest sentence with a safe person and let the support be simple."
        : moodSignal === "stress"
          ? "Your system sounds overloaded. Reduce the problem to one practical action for the next hour, then come back when your body has a little more room."
          : moodSignal === "anger"
            ? "The anger is carrying a boundary. Pause before acting, write the boundary in one sentence, and choose a response that protects your future self."
            : "This is worth saying out loud. Keep the confession specific, choose one supportive reply, and let yourself be helped without proving anything."

  return { moodSignal, moodScore, safeMode, insight }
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

function normalizeInsight(value: unknown, content: string): AiInsight {
  const fallback = localInsight(content)
  const parsed = typeof value === "object" && value !== null ? (value as Partial<AiInsight>) : {}
  const moodScore = Number(parsed.moodScore)
  const lower = content.toLowerCase()
  const highRisk = riskWords.some((word) => lower.includes(word))

  return {
    moodSignal: normalizeMoodSignal(parsed.moodSignal, fallback.moodSignal),
    moodScore: Number.isFinite(moodScore) ? Math.max(0, Math.min(100, Math.round(moodScore))) : fallback.moodScore,
    safeMode: highRisk || (parsed.safeMode === true && Number.isFinite(moodScore) && moodScore >= 80),
    insight: typeof parsed.insight === "string" && parsed.insight.trim() ? parsed.insight.trim() : fallback.insight,
  }
}

export async function POST(request: Request) {
  const { content } = (await request.json()) as { content?: string }
  const text = content?.trim()

  if (!text) {
    return Response.json({ error: "Content is required" }, { status: 400 })
  }

  const apiKey = process.env.OPENAI_API_KEY
  if (!apiKey) {
    return Response.json(localInsight(text))
  }

  try {
    const response = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: process.env.OPENAI_MODEL || "gpt-4.1-mini",
        input: [
          {
            role: "system",
            content:
              "Return JSON only. Use exactly this schema: moodSignal is one of sadness, stress, anxiety, anger, hope, neutral; moodScore is 0-100 where higher means more emotional risk; safeMode is true only for self-harm, crisis, or immediate danger; insight is supportive, brief, and nonjudgmental.",
          },
          {
            role: "user",
            content: text,
          },
        ],
      }),
    })

    if (!response.ok) {
      return Response.json(localInsight(text))
    }

    const data = await response.json()
    const outputText =
      data.output_text ||
      data.output?.flatMap((item: { content?: { text?: string }[] }) => item.content || []).find((item: { text?: string }) => item.text)?.text

    if (!outputText) {
      return Response.json(localInsight(text))
    }

    return Response.json(normalizeInsight(JSON.parse(outputText), text))
  } catch {
    return Response.json(localInsight(text))
  }
}
