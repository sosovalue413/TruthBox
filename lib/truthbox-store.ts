"use client"

import {
  TRUTHBOX_CONTRACT_ADDRESS,
  starterPosts,
  type SupportRoom,
  type TruthBoxIdentity,
  type TruthBoxPost,
  type TruthBoxState,
} from "@/lib/truthbox"

const STATE_KEY = "truthbox_state_v2"

const aliases = ["ShadowFox", "QuietRiver", "GlassLantern", "NightSignal", "SoftStatic", "HiddenHarbor"]

function randomId(prefix: string) {
  return `${prefix}-${crypto.randomUUID()}`
}

function randomAlias() {
  const name = aliases[Math.floor(Math.random() * aliases.length)]
  const suffix = Math.floor(10 + Math.random() * 90)
  return `${name}${suffix}`
}

async function sha256Hex(value: string) {
  const bytes = new TextEncoder().encode(value)
  const digest = await crypto.subtle.digest("SHA-256", bytes)
  return `0x${Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("")}`
}

async function getAesKey(secret: string) {
  const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), "PBKDF2", false, ["deriveKey"])
  return crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt: new TextEncoder().encode("truthbox-local-vault"),
      iterations: 100000,
      hash: "SHA-256",
    },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  )
}

export async function encryptForVault(secret: string, value: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const key = await getAesKey(secret)
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(value))
  const payload = {
    iv: Array.from(iv),
    data: Array.from(new Uint8Array(encrypted)),
  }

  return btoa(JSON.stringify(payload))
}

export async function decryptFromVault(secret: string, payload: string) {
  const parsed = JSON.parse(atob(payload)) as { iv: number[]; data: number[] }
  const key = await getAesKey(secret)
  const decrypted = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: new Uint8Array(parsed.iv) },
    key,
    new Uint8Array(parsed.data),
  )

  return new TextDecoder().decode(decrypted)
}

export async function hashForChain(value: string) {
  return sha256Hex(value)
}

export function createIdentity(wallet?: `0x${string}`): TruthBoxIdentity {
  const secret = crypto.randomUUID() + crypto.randomUUID()

  return {
    alias: randomAlias(),
    secret,
    createdAt: new Date().toISOString(),
    reputation: 24,
    wallet,
  }
}

async function hydrateSeedPosts(identity: TruthBoxIdentity): Promise<TruthBoxPost[]> {
  return Promise.all(
    starterPosts.map(async (post) => ({
      ...post,
      encryptedPayload: await encryptForVault(identity.secret, post.content),
      encryptedHash: await sha256Hex(post.content),
    })),
  )
}

export async function createInitialTruthBoxState(wallet?: `0x${string}`): Promise<TruthBoxState> {
  const identity = createIdentity(wallet)
  const posts = TRUTHBOX_CONTRACT_ADDRESS ? [] : await hydrateSeedPosts(identity)
  const rooms: SupportRoom[] = TRUTHBOX_CONTRACT_ADDRESS
    ? []
    : [
        {
          id: randomId("room"),
          postId: posts[1]?.id || "seed-2",
          name: "Career reset circle",
          mode: "trusted-circle",
          members: [identity.alias, "CalmGuide", "TrustedListener"],
          messages: [
            {
              id: randomId("msg"),
              alias: "CalmGuide",
              content: "You can explore options without making a public reveal. Start with a private risk map.",
              encryptedPayload: await encryptForVault(
                identity.secret,
                "You can explore options without making a public reveal. Start with a private risk map.",
              ),
              createdAt: new Date(Date.now() - 1000 * 60 * 34).toISOString(),
            },
          ],
        },
      ]

  return { identity, posts, rooms }
}

export async function loadTruthBoxState(): Promise<TruthBoxState> {
  const stored = localStorage.getItem(STATE_KEY)

  if (stored) {
    return JSON.parse(stored) as TruthBoxState
  }

  const state = await createInitialTruthBoxState()
  saveTruthBoxState(state)
  return state
}

export function saveTruthBoxState(state: TruthBoxState) {
  localStorage.setItem(STATE_KEY, JSON.stringify(state))
}

export function resetTruthBoxState() {
  localStorage.removeItem(STATE_KEY)
}

export { randomId }
