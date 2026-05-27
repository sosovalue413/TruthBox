import crypto from "node:crypto"
import { config } from "dotenv"
import { keccak256, toBytes } from "viem"
import { privateKeyToAccount } from "viem/accounts"
import { buildStorageAuthMessage } from "../lib/truthbox-storage-auth"

config({ path: ".env.local", quiet: true })
config({ path: ".env", quiet: true })

type SmokeResult = {
  name: string
  ok: boolean
  detail: string
}

const baseUrl = (process.env.TRUTHBOX_API_BASE_URL || "http://127.0.0.1:3106").replace(/\/$/, "")

function sha256(value: string) {
  return crypto.createHash("sha256").update(value).digest("hex")
}

function privateKey() {
  const value = process.env.PRIVATE_KEY?.trim()
  if (!value) return null
  return (value.startsWith("0x") ? value : `0x${value}`) as `0x${string}`
}

async function readJson(response: Response) {
  const text = await response.text()
  if (!text) return null

  try {
    return JSON.parse(text) as unknown
  } catch {
    return text
  }
}

async function checkEndpoint(name: string, path: string, init?: RequestInit): Promise<SmokeResult> {
  const response = await fetch(`${baseUrl}${path}`, init)
  const body = await readJson(response)
  if (!response.ok) {
    throw new Error(`${name} failed with ${response.status}: ${JSON.stringify(body)}`)
  }

  return { name, ok: true, detail: `${response.status}` }
}

async function checkPinata(): Promise<SmokeResult | null> {
  const authHeaders: Array<Record<string, string>> = [
    ...(process.env.PINATA_JWT ? [{ Authorization: `Bearer ${process.env.PINATA_JWT}` }] : []),
    ...(process.env.PINATA_API_KEY && process.env.PINATA_API_SECRET
      ? [
          {
            pinata_api_key: process.env.PINATA_API_KEY,
            pinata_secret_api_key: process.env.PINATA_API_SECRET,
          },
        ]
      : []),
  ]

  if (!authHeaders.length) return null

  let lastError: Error | null = null
  for (const headers of authHeaders) {
    const response = await fetch("https://api.pinata.cloud/data/testAuthentication", { headers })
    const body = await readJson(response)
    if (response.ok) return { name: "pinata-auth", ok: true, detail: `${response.status}` }

    lastError = new Error(`Pinata auth failed with ${response.status}: ${JSON.stringify(body)}`)
  }

  throw lastError || new Error("Pinata auth failed.")
}

async function checkStorage(): Promise<SmokeResult> {
  const payload = JSON.stringify({
    app: "truthbox",
    kind: "api-smoke",
    createdAt: new Date().toISOString(),
    ciphertext: crypto.randomBytes(24).toString("hex"),
  })
  const contentHash = keccak256(toBytes(payload))
  const digest = sha256(payload)
  const key = privateKey()

  if (!key) {
    throw new Error("PRIVATE_KEY is required for authenticated encrypted storage smoke tests.")
  }

  const account = privateKeyToAccount(key)
  const timestamp = Date.now()
  const message = buildStorageAuthMessage({
    wallet: account.address,
    kind: "post",
    contentHash,
    payloadDigest: digest,
    timestamp,
  })
  const signature = await account.signMessage({ message })
  const response = await fetch(`${baseUrl}/api/storage/encrypted-payload`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      encryptedPayload: payload,
      contentHash,
      kind: "post",
      category: "Smoke Test",
      auth: {
        wallet: account.address,
        signature,
        timestamp,
        payloadDigest: digest,
      },
    }),
  })
  const body = (await readJson(response)) as { durable?: boolean; provider?: string; uri?: string; error?: string } | null
  if (!response.ok || !body?.uri) {
    throw new Error(`Encrypted storage failed with ${response.status}: ${JSON.stringify(body)}`)
  }

  if (!body.durable) {
    throw new Error(`Encrypted storage used non-durable provider: ${body.provider || "unknown"}`)
  }

  return { name: "storage-upload", ok: true, detail: `${body.provider || "durable"} ${response.status}` }
}

async function main() {
  const checks: SmokeResult[] = []

  const pinata = await checkPinata()
  if (pinata) checks.push(pinata)

  checks.push(await checkEndpoint("readiness", "/api/readiness"))
  checks.push(await checkEndpoint("chain-index", "/api/chain/index?limit=1"))
  checks.push(
    await checkEndpoint("ai-insight", "/api/ai/insight", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: "I feel anxious and need one small next step.", model: "auto" }),
    }),
  )
  checks.push(await checkStorage())

  for (const check of checks) {
    console.log(`${check.name}: ok (${check.detail})`)
  }
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
