import crypto from "node:crypto"
import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { isAddress, verifyMessage, type Address } from "viem"
import { buildStorageAuthMessage, type StorageUploadKind } from "@/lib/truthbox-storage-auth"

export const runtime = "nodejs"

const MAX_ENCRYPTED_PAYLOAD_BYTES = 64 * 1024
const STORAGE_AUTH_MAX_AGE_MS = 5 * 60 * 1000
const STORAGE_RATE_LIMIT_WINDOW_MS = 60 * 1000
const STORAGE_RATE_LIMIT_MAX = 30
const LOCAL_STORAGE_ROOT = process.env.TRUTHBOX_LOCAL_STORAGE_DIR
  ? path.resolve(process.env.TRUTHBOX_LOCAL_STORAGE_DIR)
  : path.join(os.tmpdir(), "truthbox", "encrypted-payloads")
const STORAGE_KINDS = new Set<StorageUploadKind>(["post", "comment", "room-message", "report"])
const STORAGE_PROVIDERS = new Set(["auto", "pinata", "cloudinary", "local"])

type StorageRequest = {
  encryptedPayload?: string
  contentHash?: string
  kind?: StorageUploadKind
  category?: string
  auth?: StorageAuthRequest
}

type StorageAuthRequest = {
  wallet?: string
  signature?: string
  timestamp?: number
  payloadDigest?: string
}

type RateLimitBucket = {
  count: number
  resetAt: number
}

function json(data: unknown, init?: ResponseInit) {
  return Response.json(data, init)
}

function sha256(value: string) {
  return crypto.createHash("sha256").update(value).digest("hex")
}

function hasPinataCredentials() {
  return Boolean(process.env.PINATA_JWT || (process.env.PINATA_API_KEY && process.env.PINATA_API_SECRET))
}

function hasCloudinaryCredentials() {
  return Boolean(process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET)
}

function hasConfiguredStorageProvider(provider: string) {
  if (provider === "pinata") return hasPinataCredentials()
  if (provider === "cloudinary") return hasCloudinaryCredentials()
  return hasPinataCredentials() || hasCloudinaryCredentials()
}

function selectedStorageProvider() {
  const provider = (process.env.TRUTHBOX_STORAGE_PROVIDER || "auto").toLowerCase()
  return STORAGE_PROVIDERS.has(provider) ? provider : null
}

function localFallbackEnabled() {
  return process.env.TRUTHBOX_ALLOW_LOCAL_STORAGE_FALLBACK === "true" || process.env.NODE_ENV !== "production"
}

function normalizeKind(kind?: string): StorageUploadKind | null {
  const value = kind || "post"
  return STORAGE_KINDS.has(value as StorageUploadKind) ? (value as StorageUploadKind) : null
}

function normalizeContentHash(contentHash?: string) {
  const value = contentHash?.trim().toLowerCase()
  return value && /^0x[a-f0-9]{64}$/.test(value) ? value : null
}

function getRateLimitStore() {
  const globalStore = globalThis as typeof globalThis & {
    __truthboxStorageRateLimits?: Map<string, RateLimitBucket>
  }
  globalStore.__truthboxStorageRateLimits ||= new Map()
  return globalStore.__truthboxStorageRateLimits
}

function clientIp(request: Request) {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim()
  return forwarded || request.headers.get("x-real-ip") || "unknown"
}

function takeUploadSlot(request: Request) {
  const now = Date.now()
  const key = `ip:${clientIp(request)}`
  const store = getRateLimitStore()
  const current = store.get(key)

  if (!current || current.resetAt <= now) {
    store.set(key, { count: 1, resetAt: now + STORAGE_RATE_LIMIT_WINDOW_MS })
    return { ok: true, retryAfterSeconds: 0 }
  }

  if (current.count >= STORAGE_RATE_LIMIT_MAX) {
    return { ok: false, retryAfterSeconds: Math.ceil((current.resetAt - now) / 1000) }
  }

  current.count += 1
  return { ok: true, retryAfterSeconds: 0 }
}

function toDataUri(data: unknown) {
  return `data:application/json;base64,${Buffer.from(JSON.stringify(data)).toString("base64")}`
}

function cloudinarySignature(params: Record<string, string>, apiSecret: string) {
  const signable = Object.entries(params)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, value]) => `${key}=${value}`)
    .join("&")

  return crypto.createHash("sha1").update(`${signable}${apiSecret}`).digest("hex")
}

async function uploadToCloudinary(payload: StorageRequest & { encryptedPayload: string; contentHash: string }) {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME
  const apiKey = process.env.CLOUDINARY_API_KEY
  const apiSecret = process.env.CLOUDINARY_API_SECRET

  if (!cloudName || !apiKey || !apiSecret) return null

  const digest = sha256(payload.encryptedPayload)
  const timestamp = Math.floor(Date.now() / 1000).toString()
  const params = {
    folder: process.env.CLOUDINARY_TRUTHBOX_FOLDER || "truthbox/encrypted",
    overwrite: "false",
    public_id: `${payload.kind || "payload"}-${digest.slice(0, 32)}`,
    timestamp,
  }
  const form = new FormData()
  form.set("file", toDataUri(payload))
  form.set("api_key", apiKey)
  form.set("folder", params.folder)
  form.set("overwrite", params.overwrite)
  form.set("public_id", params.public_id)
  form.set("timestamp", timestamp)
  form.set("signature", cloudinarySignature(params, apiSecret))

  const response = await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/raw/upload`, {
    method: "POST",
    body: form,
  })

  if (!response.ok) {
    throw new Error(`Cloudinary upload failed with ${response.status}`)
  }

  const result = (await response.json()) as { secure_url?: string; public_id?: string }
  if (!result.secure_url) throw new Error("Cloudinary upload did not return a secure URL")

  return {
    uri: result.secure_url,
    provider: "cloudinary",
    storageId: result.public_id || params.public_id,
    durable: true,
  }
}

async function uploadToPinata(payload: StorageRequest & { encryptedPayload: string; contentHash: string }) {
  const jwt = process.env.PINATA_JWT
  const apiKey = process.env.PINATA_API_KEY
  const apiSecret = process.env.PINATA_API_SECRET
  const authHeaders: Array<Record<string, string>> = [
    ...(jwt ? [{ Authorization: `Bearer ${jwt}` }] : []),
    ...(apiKey && apiSecret ? [{ pinata_api_key: apiKey, pinata_secret_api_key: apiSecret }] : []),
  ]

  if (!authHeaders.length) return null

  const body = JSON.stringify({
      pinataMetadata: {
        name: `truthbox-${payload.kind || "payload"}-${sha256(payload.encryptedPayload).slice(0, 16)}`,
        keyvalues: {
          app: "truthbox",
          kind: payload.kind || "payload",
          contentHash: payload.contentHash,
          category: payload.category || "",
        },
      },
      pinataContent: payload,
  })

  let lastError: Error | null = null
  for (const authHeader of authHeaders) {
    const response = await fetch("https://api.pinata.cloud/pinning/pinJSONToIPFS", {
      method: "POST",
      headers: {
        ...authHeader,
        "Content-Type": "application/json",
      },
      body,
    })

    if (!response.ok) {
      lastError = new Error(`Pinata upload failed with ${response.status}`)
      continue
    }

    const result = (await response.json()) as { IpfsHash?: string }
    if (!result.IpfsHash) throw new Error("Pinata upload did not return an IPFS hash")

    return {
      uri: `ipfs://${result.IpfsHash}`,
      provider: "pinata",
      storageId: result.IpfsHash,
      durable: true,
    }
  }

  throw lastError || new Error("Pinata upload failed.")
}

async function uploadWithAutoProvider(payload: StorageRequest & { encryptedPayload: string; contentHash: string }) {
  try {
    const pinata = await uploadToPinata(payload)
    if (pinata) return pinata
  } catch {
    // Auto mode falls through to the next configured provider before local fallback.
  }

  try {
    const cloudinary = await uploadToCloudinary(payload)
    if (cloudinary) return cloudinary
  } catch {
    // The caller will persist to local fallback when no durable provider succeeds.
  }

  return null
}

async function verifyStorageAuth({
  auth,
  contentHash,
  digest,
  kind,
}: {
  auth?: StorageAuthRequest
  contentHash: string
  digest: string
  kind: StorageUploadKind
}) {
  if (!auth?.wallet || !auth.signature || !auth.timestamp || !auth.payloadDigest) {
    return { ok: false, error: "Storage upload requires a fresh wallet signature.", wallet: undefined }
  }

  const wallet = auth.wallet.trim()
  const timestamp = Number(auth.timestamp)
  const signature = auth.signature.trim()
  const payloadDigest = auth.payloadDigest.trim().toLowerCase()

  if (!isAddress(wallet)) {
    return { ok: false, error: "Storage upload wallet is invalid.", wallet: undefined }
  }

  if (!Number.isFinite(timestamp) || Math.abs(Date.now() - timestamp) > STORAGE_AUTH_MAX_AGE_MS) {
    return { ok: false, error: "Storage upload signature expired. Try again.", wallet }
  }

  if (payloadDigest !== digest) {
    return { ok: false, error: "Storage upload signature does not match this payload.", wallet }
  }

  if (!signature.startsWith("0x")) {
    return { ok: false, error: "Storage upload signature is invalid.", wallet }
  }

  const message = buildStorageAuthMessage({
    wallet,
    kind,
    contentHash,
    payloadDigest,
    timestamp,
  })
  const ok = await verifyMessage({
    address: wallet as Address,
    message,
    signature: signature as `0x${string}`,
  })

  return {
    ok,
    error: ok ? undefined : "Storage upload signature could not be verified.",
    wallet,
  }
}

function localPayloadPath(kind: StorageUploadKind, digest: string) {
  if (!/^[a-f0-9]{64}$/.test(digest)) {
    throw new Error("Invalid local payload digest.")
  }

  return path.join(LOCAL_STORAGE_ROOT, kind, `${digest}.json`)
}

async function persistLocalPayload(
  payload: StorageRequest & { encryptedPayload: string; contentHash: string; kind: StorageUploadKind },
  digest: string,
  bytes: number,
) {
  const filePath = localPayloadPath(payload.kind, digest)
  await fs.mkdir(path.dirname(filePath), { recursive: true })

  const record = {
    ...payload,
    provider: "local-fallback",
    storageId: digest,
    durable: false,
    bytes,
    createdAt: new Date().toISOString(),
  }

  try {
    await fs.writeFile(filePath, `${JSON.stringify(record, null, 2)}\n`, { flag: "wx", mode: 0o600 })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error
  }

  return {
    uri: `/api/storage/encrypted-payload?kind=${encodeURIComponent(payload.kind)}&id=${digest}`,
    provider: "local-fallback",
    storageId: digest,
    durable: false,
  }
}

export async function GET(request: Request) {
  const url = new URL(request.url)
  const kind = normalizeKind(url.searchParams.get("kind") || undefined)
  const id = (url.searchParams.get("id") || "").trim().toLowerCase()

  if (!kind || !/^[a-f0-9]{64}$/.test(id)) {
    return json({ error: "Valid kind and id are required." }, { status: 400 })
  }

  try {
    const payload = await fs.readFile(localPayloadPath(kind, id), "utf8")
    return json(JSON.parse(payload), { headers: { "Cache-Control": "no-store" } })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return json({ error: "Local encrypted payload was not found." }, { status: 404 })
    }

    return json({ error: "Local encrypted payload could not be read." }, { status: 500 })
  }
}

export async function POST(request: Request) {
  const body = (await request.json()) as StorageRequest
  const encryptedPayload = body.encryptedPayload?.trim()
  const contentHash = normalizeContentHash(body.contentHash)
  const kind = normalizeKind(body.kind)

  if (!encryptedPayload || !contentHash) {
    return json({ error: "encryptedPayload and contentHash are required" }, { status: 400 })
  }

  if (!kind) {
    return json({ error: "Unsupported encrypted payload kind." }, { status: 400 })
  }

  const byteLength = Buffer.byteLength(encryptedPayload, "utf8")
  if (byteLength > MAX_ENCRYPTED_PAYLOAD_BYTES) {
    return json({ error: "Encrypted payload is too large for TruthBox storage" }, { status: 413 })
  }

  const payload = {
    encryptedPayload,
    contentHash,
    kind,
    category: body.category || "",
  }

  try {
    const provider = selectedStorageProvider()
    if (!provider) {
      return json({ error: "Unsupported TRUTHBOX_STORAGE_PROVIDER value." }, { status: 500 })
    }

    const rateLimit = takeUploadSlot(request)
    if (!rateLimit.ok) {
      return json(
        { error: "Encrypted payload upload rate limit exceeded." },
        { status: 429, headers: { "Retry-After": String(rateLimit.retryAfterSeconds) } },
      )
    }

    const digest = sha256(encryptedPayload)
    const hasDurableProvider = hasConfiguredStorageProvider(provider)
    if (!hasDurableProvider && !localFallbackEnabled()) {
      return json(
        {
          error:
            "Durable encrypted storage is not configured. Set PINATA_JWT or Cloudinary credentials before accepting production uploads.",
        },
        { status: 503 },
      )
    }

    if (hasConfiguredStorageProvider(provider)) {
      const auth = await verifyStorageAuth({ auth: body.auth, contentHash, digest, kind })
      if (!auth.ok) {
        return json(
          {
            error: auth.error,
            requiresAuth: true,
          },
          { status: 401 },
        )
      }
    }

    const stored =
      provider === "cloudinary"
        ? await uploadToCloudinary(payload)
        : provider === "pinata"
          ? await uploadToPinata(payload)
          : provider === "local"
            ? null
            : await uploadWithAutoProvider(payload)

    if (stored) {
      return json({
        ...stored,
        bytes: byteLength,
      })
    }

    if (!localFallbackEnabled()) {
      return json(
        {
          error:
            "Durable encrypted storage upload failed and local fallback is disabled in production. Check provider credentials and retry.",
        },
        { status: 503 },
      )
    }

    const local = await persistLocalPayload(payload, digest, byteLength)
    return json({
      ...local,
      bytes: byteLength,
      warning:
        "Encrypted payload was saved to the local server fallback. Configure PINATA_JWT or Cloudinary credentials for production durability.",
    })
  } catch (error) {
    return json(
      {
        error: error instanceof Error ? error.message : "Encrypted payload upload failed",
      },
      { status: 502 },
    )
  }
}
