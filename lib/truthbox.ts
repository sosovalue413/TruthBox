export type VisibilityMode = "public" | "group" | "ai-only"

export type MoodSignal = "sadness" | "stress" | "anxiety" | "anger" | "hope" | "neutral"

export type TruthBoxIdentity = {
  alias: string
  secret: string
  createdAt: string
  reputation: number
  wallet?: `0x${string}`
}

export type TruthBoxComment = {
  id: string
  alias: string
  content: string
  vaultCiphertext?: string
  encryptedPayload: string
  contentHash?: string
  author?: `0x${string}`
  createdAt: string
  storageProvider?: string
  txHash?: string
}

export type TruthBoxPost = {
  id: string
  alias: string
  content: string
  vaultCiphertext?: string
  encryptedPayload: string
  encryptedHash: string
  category: string
  visibility: VisibilityMode
  createdAt: string
  expiresAt?: string
  maxViews?: number
  views: number
  support: number
  relates: number
  moodScore: number
  moodSignal: MoodSignal
  aiInsight: string
  safeMode: boolean
  comments: TruthBoxComment[]
  owner?: `0x${string}`
  onChainId?: string
  txHash?: string
  reports?: number
  reported?: boolean
  supportedByViewer?: boolean
  relatedByViewer?: boolean
  viewedByViewer?: boolean
  viewerAccount?: `0x${string}`
  storageProvider?: string
  status: "local" | "pending" | "on-chain"
}

export type SupportRoomMessage = {
  id: string
  alias: string
  content: string
  vaultCiphertext?: string
  encryptedPayload: string
  createdAt: string
  txHash?: string
}

export type SupportRoom = {
  id: string
  postId: string
  name: string
  mode: "therapist" | "trusted-circle" | "ai"
  members: string[]
  memberRoles?: Record<string, string>
  inviteLinks?: string[]
  sharedKeys?: Record<string, string>
  messages: SupportRoomMessage[]
}

export type TruthBoxModerationState = {
  mutedAliases: string[]
  blockedAuthors: string[]
  reportedPostIds: string[]
}

export type TruthBoxAiState = {
  model: string
  requestsToday: number
  tokensToday: number
  lastUsedAt?: string
}

export type TruthBoxState = {
  identity: TruthBoxIdentity
  posts: TruthBoxPost[]
  rooms: SupportRoom[]
  moderation?: TruthBoxModerationState
  ai?: TruthBoxAiState
}

export type AiInsight = {
  moodSignal: MoodSignal
  moodScore: number
  safeMode: boolean
  insight: string
  model?: string
  usage?: {
    inputTokens?: number
    outputTokens?: number
    totalTokens?: number
  }
}

export const truthBoxCategories = [
  "Trending Confessions",
  "Relationship Advice",
  "Mental Health",
  "Career Struggles",
  "Anonymous Stories",
  "Founder Burnout",
]

export const visibilityCopy: Record<VisibilityMode, string> = {
  public: "Public anonymous",
  group: "Private support room",
  "ai-only": "AI-only mode",
}

const configuredTruthBoxContract = process.env.NEXT_PUBLIC_TRUTHBOX_CONTRACT?.trim()

export const TRUTHBOX_CHAIN_ID = Number(process.env.NEXT_PUBLIC_TRUTHBOX_CHAIN_ID || "11155111")
export const TRUTHBOX_CHAIN_NAME = process.env.NEXT_PUBLIC_TRUTHBOX_CHAIN_NAME || "Sepolia"
export const TRUTHBOX_CONTRACT_ADDRESS = /^0x[a-fA-F0-9]{40}$/.test(configuredTruthBoxContract || "")
  ? (configuredTruthBoxContract as `0x${string}`)
  : undefined
export const TRUTHBOX_DEPLOY_BLOCK = BigInt(process.env.NEXT_PUBLIC_TRUTHBOX_DEPLOY_BLOCK || "10933833")

export const truthBoxAbi = [
  {
    type: "function",
    name: "createPost",
    stateMutability: "nonpayable",
    inputs: [
      { name: "payloadURI", type: "string" },
      { name: "preview", type: "string" },
      { name: "category", type: "string" },
      { name: "contentHash", type: "bytes32" },
      {
        name: "anonCode",
        type: "tuple",
        components: [
          { name: "ctHash", type: "uint256" },
          { name: "securityZone", type: "uint8" },
          { name: "utype", type: "uint8" },
          { name: "signature", type: "bytes" },
        ],
      },
      {
        name: "moodScore",
        type: "tuple",
        components: [
          { name: "ctHash", type: "uint256" },
          { name: "securityZone", type: "uint8" },
          { name: "utype", type: "uint8" },
          { name: "signature", type: "bytes" },
        ],
      },
      { name: "visibility", type: "uint8" },
      { name: "expiresAt", type: "uint64" },
      { name: "maxViews", type: "uint32" },
    ],
    outputs: [{ name: "postId", type: "uint256" }],
  },
  {
    type: "function",
    name: "addEncryptedComment",
    stateMutability: "nonpayable",
    inputs: [
      { name: "postId", type: "uint256" },
      { name: "encryptedComment", type: "string" },
      { name: "commentHash", type: "bytes32" },
    ],
    outputs: [{ name: "commentId", type: "uint256" }],
  },
  {
    type: "function",
    name: "supportPost",
    stateMutability: "nonpayable",
    inputs: [{ name: "postId", type: "uint256" }],
    outputs: [],
  },
  {
    type: "function",
    name: "relateToPost",
    stateMutability: "nonpayable",
    inputs: [{ name: "postId", type: "uint256" }],
    outputs: [],
  },
  {
    type: "function",
    name: "recordView",
    stateMutability: "nonpayable",
    inputs: [{ name: "postId", type: "uint256" }],
    outputs: [],
  },
  {
    type: "function",
    name: "destroyPost",
    stateMutability: "nonpayable",
    inputs: [{ name: "postId", type: "uint256" }],
    outputs: [],
  },
  {
    type: "function",
    name: "grantSupportAccess",
    stateMutability: "nonpayable",
    inputs: [
      { name: "postId", type: "uint256" },
      { name: "supporter", type: "address" },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "reportPost",
    stateMutability: "nonpayable",
    inputs: [
      { name: "postId", type: "uint256" },
      { name: "reasonURI", type: "string" },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "getPost",
    stateMutability: "view",
    inputs: [{ name: "postId", type: "uint256" }],
    outputs: [
      { name: "payloadURI", type: "string" },
      { name: "preview", type: "string" },
      { name: "category", type: "string" },
      { name: "contentHash", type: "bytes32" },
      { name: "visibility", type: "uint8" },
      { name: "createdAt", type: "uint64" },
      { name: "expiresAt", type: "uint64" },
      { name: "maxViews", type: "uint32" },
      { name: "views", type: "uint32" },
      { name: "support", type: "uint32" },
      { name: "relates", type: "uint32" },
      { name: "destroyed", type: "bool" },
      { name: "anonHandle", type: "bytes32" },
      { name: "moodHandle", type: "bytes32" },
    ],
  },
  {
    type: "function",
    name: "getComment",
    stateMutability: "view",
    inputs: [
      { name: "postId", type: "uint256" },
      { name: "commentId", type: "uint256" },
    ],
    outputs: [
      { name: "payloadURI", type: "string" },
      { name: "contentHash", type: "bytes32" },
      { name: "author", type: "address" },
      { name: "createdAt", type: "uint64" },
    ],
  },
  {
    type: "function",
    name: "commentCount",
    stateMutability: "view",
    inputs: [{ name: "postId", type: "uint256" }],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "ownerOf",
    stateMutability: "view",
    inputs: [{ name: "postId", type: "uint256" }],
    outputs: [{ name: "", type: "address" }],
  },
  {
    type: "function",
    name: "hasSupported",
    stateMutability: "view",
    inputs: [
      { name: "postId", type: "uint256" },
      { name: "supporter", type: "address" },
    ],
    outputs: [{ name: "", type: "bool" }],
  },
  {
    type: "function",
    name: "hasRelated",
    stateMutability: "view",
    inputs: [
      { name: "postId", type: "uint256" },
      { name: "relater", type: "address" },
    ],
    outputs: [{ name: "", type: "bool" }],
  },
  {
    type: "function",
    name: "hasReported",
    stateMutability: "view",
    inputs: [
      { name: "postId", type: "uint256" },
      { name: "reporter", type: "address" },
    ],
    outputs: [{ name: "", type: "bool" }],
  },
  {
    type: "function",
    name: "hasViewed",
    stateMutability: "view",
    inputs: [
      { name: "postId", type: "uint256" },
      { name: "viewer", type: "address" },
    ],
    outputs: [{ name: "", type: "bool" }],
  },
  {
    type: "function",
    name: "reportCount",
    stateMutability: "view",
    inputs: [{ name: "postId", type: "uint256" }],
    outputs: [{ name: "", type: "uint32" }],
  },
  {
    type: "function",
    name: "hasSupportAccess",
    stateMutability: "view",
    inputs: [
      { name: "postId", type: "uint256" },
      { name: "supporter", type: "address" },
    ],
    outputs: [{ name: "", type: "bool" }],
  },
  {
    type: "function",
    name: "postCount",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "event",
    name: "PostCreated",
    inputs: [
      { name: "postId", type: "uint256", indexed: true },
      { name: "owner", type: "address", indexed: true },
      { name: "contentHash", type: "bytes32", indexed: true },
      { name: "visibility", type: "uint8", indexed: false },
      { name: "category", type: "string", indexed: false },
    ],
  },
  {
    type: "event",
    name: "PostSupported",
    inputs: [
      { name: "postId", type: "uint256", indexed: true },
      { name: "support", type: "uint32", indexed: false },
    ],
  },
  {
    type: "event",
    name: "PostRelated",
    inputs: [
      { name: "postId", type: "uint256", indexed: true },
      { name: "relates", type: "uint32", indexed: false },
    ],
  },
  {
    type: "event",
    name: "PostViewed",
    inputs: [
      { name: "postId", type: "uint256", indexed: true },
      { name: "views", type: "uint32", indexed: false },
    ],
  },
  {
    type: "event",
    name: "PostDestroyed",
    inputs: [{ name: "postId", type: "uint256", indexed: true }],
  },
  {
    type: "event",
    name: "CommentAdded",
    inputs: [
      { name: "postId", type: "uint256", indexed: true },
      { name: "commentId", type: "uint256", indexed: true },
      { name: "contentHash", type: "bytes32", indexed: false },
    ],
  },
  {
    type: "event",
    name: "SupportAccessGranted",
    inputs: [
      { name: "postId", type: "uint256", indexed: true },
      { name: "supporter", type: "address", indexed: true },
    ],
  },
  {
    type: "event",
    name: "PostReported",
    inputs: [
      { name: "postId", type: "uint256", indexed: true },
      { name: "reporter", type: "address", indexed: true },
      { name: "reports", type: "uint32", indexed: false },
      { name: "reasonURI", type: "string", indexed: false },
    ],
  },
] as const

export const starterPosts: Omit<TruthBoxPost, "encryptedPayload" | "encryptedHash">[] = [
  {
    id: "seed-1",
    alias: "ShadowFox92",
    content: "I feel lonely even when I am surrounded by people. I want advice without someone turning it into gossip.",
    category: "Mental Health",
    visibility: "public",
    createdAt: new Date(Date.now() - 1000 * 60 * 42).toISOString(),
    maxViews: 100,
    views: 18,
    support: 42,
    relates: 15,
    moodScore: 74,
    moodSignal: "sadness",
    safeMode: false,
    aiInsight:
      "This sounds like emotional isolation, not failure. Try one small honest message to a safe person today and give yourself permission to be brief.",
    comments: [],
    status: "local",
  },
  {
    id: "seed-2",
    alias: "QuietRiver18",
    content: "I want to quit my job but I am scared I will disappoint my family. Has anyone rebuilt from zero?",
    category: "Career Struggles",
    visibility: "group",
    createdAt: new Date(Date.now() - 1000 * 60 * 95).toISOString(),
    expiresAt: new Date(Date.now() + 1000 * 60 * 60 * 22).toISOString(),
    maxViews: 64,
    views: 23,
    support: 31,
    relates: 28,
    moodScore: 62,
    moodSignal: "anxiety",
    safeMode: false,
    aiInsight:
      "The fear is understandable. A low-risk transition plan can protect your family obligations while giving your future self more room.",
    comments: [],
    status: "local",
  },
  {
    id: "seed-3",
    alias: "GlassLantern7",
    content: "I relapsed after three clean months. I do not want to tell anyone close to me yet, but I need to say it somewhere.",
    category: "Anonymous Stories",
    visibility: "ai-only",
    createdAt: new Date(Date.now() - 1000 * 60 * 150).toISOString(),
    maxViews: 40,
    views: 11,
    support: 55,
    relates: 19,
    moodScore: 88,
    moodSignal: "stress",
    safeMode: true,
    aiInsight:
      "A relapse is information, not a verdict. Please reduce immediate access to triggers, contact one support resource, and focus on the next safe hour.",
    comments: [],
    status: "local",
  },
]
