"use client"

import { buildStorageAuthMessage, type StorageUploadKind } from "@/lib/truthbox-storage-auth"

type StoreEncryptedPayloadInput = {
  encryptedPayload: string
  contentHash: string
  kind: StorageUploadKind
  category?: string
  wallet?: `0x${string}`
}

type StoreEncryptedPayloadResult = {
  uri: string
  provider: string
  storageId?: string
  durable: boolean
  warning?: string
}

type StoragePostBody = Omit<StoreEncryptedPayloadInput, "wallet"> & {
  auth?: {
    wallet: `0x${string}`
    signature: string
    timestamp: number
    payloadDigest: string
  }
}

type BrowserEthereum = {
  request: (args: { method: string; params?: unknown[] }) => Promise<unknown>
}

async function sha256Hex(value: string) {
  const bytes = new TextEncoder().encode(value)
  const digest = await crypto.subtle.digest("SHA-256", bytes)
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("")
}

function browserEthereum() {
  return (window as typeof window & { ethereum?: BrowserEthereum }).ethereum
}

async function signedStorageBody(input: StoreEncryptedPayloadInput): Promise<StoragePostBody> {
  if (!input.wallet) {
    throw new Error("Connect your wallet before using the production encrypted storage provider.")
  }

  const ethereum = browserEthereum()
  if (!ethereum) {
    throw new Error("Wallet extension not found. Enable a browser wallet to authorize encrypted storage.")
  }

  const { wallet, ...body } = input
  const payloadDigest = await sha256Hex(input.encryptedPayload)
  const timestamp = Date.now()
  const message = buildStorageAuthMessage({
    wallet,
    kind: input.kind,
    contentHash: input.contentHash,
    payloadDigest,
    timestamp,
  })
  const signature = await ethereum.request({ method: "personal_sign", params: [message, wallet] })

  if (typeof signature !== "string" || !signature.startsWith("0x")) {
    throw new Error("Wallet did not return a valid encrypted storage signature.")
  }

  return {
    ...body,
    auth: {
      wallet,
      signature,
      timestamp,
      payloadDigest,
    },
  }
}

async function postEncryptedPayload(
  body: StoragePostBody,
  options: { allowAuthChallenge?: boolean } = {},
): Promise<StoreEncryptedPayloadResult & { error?: string; requiresAuth?: boolean }> {
  const response = await fetch("/api/storage/encrypted-payload", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })

  const result = (await response.json()) as StoreEncryptedPayloadResult & { error?: string; requiresAuth?: boolean }
  if (!response.ok || !result.uri) {
    if (options.allowAuthChallenge && response.status === 401 && result.requiresAuth) return result
    throw new Error(result.error || "Encrypted payload storage failed")
  }

  return result
}

export async function storeEncryptedPayload(input: StoreEncryptedPayloadInput): Promise<StoreEncryptedPayloadResult> {
  const body: StoragePostBody = {
    encryptedPayload: input.encryptedPayload,
    contentHash: input.contentHash,
    kind: input.kind,
    category: input.category,
  }
  const initial = await postEncryptedPayload(body, { allowAuthChallenge: true })
  if (!initial.requiresAuth) return initial

  return postEncryptedPayload(await signedStorageBody(input))
}
