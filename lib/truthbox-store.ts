"use client"

import {
  TRUTHBOX_CHAIN_ID,
  TRUTHBOX_CONTRACT_ADDRESS,
  starterPosts,
  type TruthBoxAiState,
  type SupportRoom,
  type TruthBoxIdentity,
  type TruthBoxModerationState,
  type TruthBoxPost,
  type TruthBoxState,
} from "@/lib/truthbox"

const BASE_STATE_KEY = "truthbox_state_v2"
// Contract-scoped keys keep cached plaintext from crossing contract redeploys.
const STATE_KEY = TRUTHBOX_CONTRACT_ADDRESS
  ? `${BASE_STATE_KEY}:${TRUTHBOX_CHAIN_ID}:${TRUTHBOX_CONTRACT_ADDRESS.toLowerCase()}`
  : BASE_STATE_KEY
const BACKUP_VERSION = 2
const LEGACY_BACKUP_VERSION = 1

const aliases = ["ShadowFox", "QuietRiver", "GlassLantern", "NightSignal", "SoftStatic", "HiddenHarbor"]

const defaultModeration: TruthBoxModerationState = {
  mutedAliases: [],
  blockedAuthors: [],
  reportedPostIds: [],
}

const defaultAi: TruthBoxAiState = {
  model: "auto",
  requestsToday: 0,
  tokensToday: 0,
}
const LOCKED_CONTENT_COPY = "Encrypted content is locked in your local vault."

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

async function getBackupKey(passphrase: string, salt: Uint8Array) {
  const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(passphrase), "PBKDF2", false, ["deriveKey"])
  const saltBuffer = salt.buffer.slice(salt.byteOffset, salt.byteOffset + salt.byteLength) as ArrayBuffer
  return crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt: saltBuffer,
      iterations: 210000,
      hash: "SHA-256",
    },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  )
}

function normalizeBackupPassphrase(passphrase: string) {
  const normalized = passphrase.trim()
  if (normalized.length < 8) {
    throw new Error("Use a backup passphrase with at least 8 characters.")
  }
  return normalized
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
    starterPosts.map(async (post) => {
      const vaultCiphertext = await encryptForVault(identity.secret, post.content)

      return {
        ...post,
        vaultCiphertext,
        encryptedPayload: vaultCiphertext,
        encryptedHash: await sha256Hex(post.content),
      }
    }),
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
          memberRoles: {
            [identity.alias]: "owner",
            CalmGuide: "guide",
            TrustedListener: "listener",
          },
          inviteLinks: [],
          sharedKeys: {},
          messages: [
            {
              id: randomId("msg"),
              alias: "CalmGuide",
              content: "You can explore options without making a public reveal. Start with a private risk map.",
              vaultCiphertext: await encryptForVault(
                identity.secret,
                "You can explore options without making a public reveal. Start with a private risk map.",
              ),
              encryptedPayload: await encryptForVault(
                identity.secret,
                "You can explore options without making a public reveal. Start with a private risk map.",
              ),
              createdAt: new Date(Date.now() - 1000 * 60 * 34).toISOString(),
            },
          ],
        },
      ]

  return { identity, posts, rooms, moderation: defaultModeration, ai: defaultAi }
}

export function normalizeTruthBoxState(state: TruthBoxState): TruthBoxState {
  const moderation = {
    ...defaultModeration,
    ...(state.moderation || {}),
  }
  const ai = {
    ...defaultAi,
    ...(state.ai || {}),
  }

  return {
    ...state,
    moderation,
    ai,
    rooms: state.rooms.map((room) => ({
      ...room,
      memberRoles: room.memberRoles || Object.fromEntries(room.members.map((member, index) => [member, index === 0 ? "owner" : "listener"])),
      inviteLinks: room.inviteLinks || [],
      sharedKeys: room.sharedKeys || {},
    })),
    posts: state.posts.map((post) => ({
      ...post,
      reports: post.reports || 0,
      comments: post.comments || [],
    })),
  }
}

function shouldSealContent(content: string) {
  return Boolean(content && content !== LOCKED_CONTENT_COPY)
}

async function hydrateVaultContent(state: TruthBoxState): Promise<TruthBoxState> {
  const normalized = normalizeTruthBoxState(state)
  let needsResave = false

  const posts = await Promise.all(
    normalized.posts.map(async (post) => {
      let vaultCiphertext = post.vaultCiphertext
      let content = post.content

      if (!vaultCiphertext && shouldSealContent(content)) {
        vaultCiphertext = await encryptForVault(normalized.identity.secret, content)
        needsResave = true
      }

      if (vaultCiphertext) {
        try {
          content = await decryptFromVault(normalized.identity.secret, vaultCiphertext)
        } catch {
          content = content || LOCKED_CONTENT_COPY
        }
      }

      const comments = await Promise.all(
        post.comments.map(async (comment) => {
          let commentCiphertext = comment.vaultCiphertext
          let commentContent = comment.content

          if (!commentCiphertext && shouldSealContent(commentContent)) {
            commentCiphertext = await encryptForVault(normalized.identity.secret, commentContent)
            needsResave = true
          }

          if (commentCiphertext) {
            try {
              commentContent = await decryptFromVault(normalized.identity.secret, commentCiphertext)
            } catch {
              commentContent = commentContent || LOCKED_CONTENT_COPY
            }
          }

          return { ...comment, content: commentContent, vaultCiphertext: commentCiphertext }
        }),
      )

      return { ...post, content, vaultCiphertext, comments }
    }),
  )

  const rooms = await Promise.all(
    normalized.rooms.map(async (room) => ({
      ...room,
      messages: await Promise.all(
        room.messages.map(async (message) => {
          let vaultCiphertext = message.vaultCiphertext
          let content = message.content

          if (!vaultCiphertext && shouldSealContent(content)) {
            vaultCiphertext = await encryptForVault(normalized.identity.secret, content)
            needsResave = true
          }

          if (vaultCiphertext) {
            try {
              content = await decryptFromVault(normalized.identity.secret, vaultCiphertext)
            } catch {
              content = content || LOCKED_CONTENT_COPY
            }
          }

          return { ...message, content, vaultCiphertext }
        }),
      ),
    })),
  )

  const hydrated = normalizeTruthBoxState({ ...normalized, posts, rooms })
  if (needsResave) saveTruthBoxState(hydrated)
  return hydrated
}

function stripVaultPlaintextForStorage(state: TruthBoxState): TruthBoxState {
  const normalized = normalizeTruthBoxState(state)

  return {
    ...normalized,
    posts: normalized.posts.map((post) => ({
      ...post,
      content: post.vaultCiphertext ? "" : post.content,
      comments: post.comments.map((comment) => ({
        ...comment,
        content: comment.vaultCiphertext ? "" : comment.content,
      })),
    })),
    rooms: normalized.rooms.map((room) => ({
      ...room,
      messages: room.messages.map((message) => ({
        ...message,
        content: message.vaultCiphertext ? "" : message.content,
      })),
    })),
  }
}

export async function loadTruthBoxState(): Promise<TruthBoxState> {
  const stored = localStorage.getItem(STATE_KEY)

  if (stored) {
    return hydrateVaultContent(JSON.parse(stored) as TruthBoxState)
  }

  const state = await createInitialTruthBoxState()
  saveTruthBoxState(state)
  return state
}

export function saveTruthBoxState(state: TruthBoxState) {
  localStorage.setItem(STATE_KEY, JSON.stringify(stripVaultPlaintextForStorage(state)))
}

export function resetTruthBoxState() {
  localStorage.removeItem(STATE_KEY)
}

function encodeBackup(value: string) {
  return btoa(unescape(encodeURIComponent(value)))
}

function decodeBackup(value: string) {
  return decodeURIComponent(escape(atob(value)))
}

export async function exportTruthBoxVault(state: TruthBoxState, passphrase: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const key = await getBackupKey(normalizeBackupPassphrase(passphrase), salt)
  const plaintext = JSON.stringify({
    version: LEGACY_BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    state: normalizeTruthBoxState(state),
  })
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(plaintext))

  return encodeBackup(
    JSON.stringify({
      version: BACKUP_VERSION,
      exportedAt: new Date().toISOString(),
      cipher: "AES-GCM",
      kdf: "PBKDF2-SHA256",
      salt: Array.from(salt),
      iv: Array.from(iv),
      data: Array.from(new Uint8Array(encrypted)),
    }),
  )
}

export async function importTruthBoxVault(payload: string, passphrase: string): Promise<TruthBoxState> {
  const parsed = JSON.parse(decodeBackup(payload.trim())) as {
    version?: number
    state?: TruthBoxState
    salt?: number[]
    iv?: number[]
    data?: number[]
  }

  if (parsed.version === BACKUP_VERSION) {
    if (!Array.isArray(parsed.salt) || !Array.isArray(parsed.iv) || !Array.isArray(parsed.data)) {
      throw new Error("This encrypted TruthBox backup is invalid.")
    }

    const key = await getBackupKey(normalizeBackupPassphrase(passphrase), new Uint8Array(parsed.salt))
    const decrypted = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: new Uint8Array(parsed.iv) },
      key,
      new Uint8Array(parsed.data),
    )
    const decryptedPayload = JSON.parse(new TextDecoder().decode(decrypted)) as { version?: number; state?: TruthBoxState }

    if (decryptedPayload.version !== LEGACY_BACKUP_VERSION || !decryptedPayload.state?.identity?.secret || !Array.isArray(decryptedPayload.state.posts)) {
      throw new Error("This TruthBox vault backup is invalid or from an unsupported version.")
    }

    const state = await hydrateVaultContent(decryptedPayload.state)
    saveTruthBoxState(state)
    return state
  }

  if (parsed.version !== LEGACY_BACKUP_VERSION || !parsed.state?.identity?.secret || !Array.isArray(parsed.state.posts)) {
    throw new Error("This TruthBox vault backup is invalid or from an unsupported version.")
  }

  const state = await hydrateVaultContent(parsed.state)
  saveTruthBoxState(state)
  return state
}

export { randomId }
