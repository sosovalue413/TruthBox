"use client"

import Link from "next/link"
import { useEffect, useMemo, useState } from "react"
import {
  AlertCircle,
  BadgeCheck,
  Ban,
  Bot,
  Brain,
  ChevronRight,
  Copy,
  Download,
  EyeOff,
  Flame,
  Flag,
  Gauge,
  HeartHandshake,
  KeyRound,
  LockKeyhole,
  MessageCircle,
  Radio,
  RefreshCw,
  Search,
  Send,
  Settings as SettingsIcon,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  Users,
  Wallet,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Textarea } from "@/components/ui/textarea"
import { Input } from "@/components/ui/input"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip"
import {
  TRUTHBOX_CHAIN_NAME,
  TRUTHBOX_CONTRACT_ADDRESS,
  truthBoxCategories,
  type AiInsight,
  type MoodSignal,
  type SupportRoom,
  type TruthBoxPost,
  type TruthBoxState,
  type VisibilityMode,
  visibilityCopy,
} from "@/lib/truthbox"
import {
  encryptForVault,
  exportTruthBoxVault,
  hashForChain,
  importTruthBoxVault,
  loadTruthBoxState,
  randomId,
  resetTruthBoxState,
  saveTruthBoxState,
} from "@/lib/truthbox-store"
import {
  commentTruthBoxPost,
  connectTruthBoxWallet,
  destroyTruthBoxPost,
  fetchTruthBoxIndex,
  grantTruthBoxSupportAccess,
  publishTruthBoxPost,
  recordTruthBoxView,
  relateTruthBoxPost,
  reportTruthBoxPost,
  supportTruthBoxPost,
} from "@/lib/truthbox-chain"
import { storeEncryptedPayload } from "@/lib/truthbox-storage"

type TruthBoxView = "home" | "dashboard" | "rooms" | "ai" | "vault" | "settings" | "roadmap"

type ChainState = {
  account?: `0x${string}`
  chainId?: number
  connected: boolean
  message: string
}

type AiMessage = {
  id: string
  role: "user" | "assistant"
  content: string
  createdAt: string
  moodSignal?: MoodSignal
  moodScore?: number
  safeMode?: boolean
}

type ReadinessCheck = {
  key: string
  label: string
  ready: boolean
  detail: string
}

type ReadinessState = {
  generatedAt: string
  chain: {
    network: string
    contractAddress?: `0x${string}`
    rpcResponding: boolean
    postCount: string | null
  }
  storage: {
    provider: string
    durable: boolean
    localFallbackAllowed: boolean
  }
  ai?: {
    configured: boolean
    model: string
  }
  checks: ReadinessCheck[]
}

const navItems: { href: string; label: string; view: TruthBoxView; icon: typeof ShieldCheck }[] = [
  { href: "/", label: "Feed", view: "home", icon: Radio },
  { href: "/dashboard", label: "Dashboard", view: "dashboard", icon: Gauge },
  { href: "/rooms", label: "Rooms", view: "rooms", icon: Users },
  { href: "/ai", label: "AI", view: "ai", icon: Bot },
  { href: "/vault", label: "Vault", view: "vault", icon: LockKeyhole },
  { href: "/settings", label: "Settings", view: "settings", icon: SettingsIcon },
]

const quickReplies = [
  "I feel anxious and need one small next step.",
  "Help me write a calm reply before I react.",
  "I need support without sharing my identity.",
]

function timeAgo(value: string) {
  const delta = Date.now() - new Date(value).getTime()
  const minutes = Math.max(1, Math.floor(delta / 60000))
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  return `${Math.floor(hours / 24)}d ago`
}

function isSameLocalDay(value: string | undefined, date: Date) {
  if (!value) return false
  const previous = new Date(value)
  return (
    previous.getFullYear() === date.getFullYear() &&
    previous.getMonth() === date.getMonth() &&
    previous.getDate() === date.getDate()
  )
}

function expiresLabel(post: TruthBoxPost) {
  if (post.expiresAt) {
    const minutes = Math.floor((new Date(post.expiresAt).getTime() - Date.now()) / 60000)
    if (minutes <= 0) return "Expired"
    if (minutes < 60) return `${minutes}m left`
    return `${Math.floor(minutes / 60)}h left`
  }

  if (post.maxViews) return `${Math.max(0, post.maxViews - post.views)} views left`
  return "No burn rule"
}

function isPostAlive(post: TruthBoxPost) {
  const expiredByTime = post.expiresAt ? new Date(post.expiresAt).getTime() <= Date.now() : false
  const expiredByViews = post.maxViews ? post.views >= post.maxViews : false
  return !expiredByTime && !expiredByViews
}

function shortAddress(address?: string) {
  if (!address) return "No wallet"
  return `${address.slice(0, 6)}...${address.slice(-4)}`
}

function isEthAddress(value: string): value is `0x${string}` {
  return /^0x[a-fA-F0-9]{40}$/.test(value.trim())
}

function sameAddress(left?: string, right?: string) {
  return !!left && !!right && left.toLowerCase() === right.toLowerCase()
}

function canGrantSupportAccess(post: TruthBoxPost | undefined, chain: ChainState): post is TruthBoxPost & { onChainId: string } {
  return !!post?.onChainId && chain.connected && sameAddress(post.owner, chain.account)
}

function reportVaultKey(post: TruthBoxPost, reporter?: string) {
  return post.onChainId && reporter ? `chain:${post.onChainId}:${reporter.toLowerCase()}` : post.id
}

function isReportedByCurrentViewer(post: TruthBoxPost, state: TruthBoxState, reporter?: `0x${string}`) {
  const vaultReports = state.moderation?.reportedPostIds || []
  if (!post.onChainId) return Boolean(post.reported || vaultReports.includes(post.id))

  const reportKey = reportVaultKey(post, reporter)
  return Boolean(vaultReports.includes(reportKey) || (reporter && sameAddress(post.viewerAccount, reporter) && post.reported))
}

function isViewerActionSet(
  post: TruthBoxPost,
  flag: "supportedByViewer" | "relatedByViewer" | "reported",
  viewer?: `0x${string}`,
) {
  if (!post.onChainId) return Boolean(post[flag])
  return Boolean(viewer && sameAddress(post.viewerAccount, viewer) && post[flag])
}

function moodColor(score: number) {
  if (score >= 80) return "bg-rose-500"
  if (score >= 60) return "bg-amber-500"
  if (score >= 35) return "bg-cyan-500"
  return "bg-emerald-500"
}

function mergeComments(local: TruthBoxPost["comments"], indexed: TruthBoxPost["comments"]) {
  const seen = new Set<string>()
  return [...local, ...indexed].filter((comment) => {
    const key = comment.id || comment.txHash || comment.contentHash || `${comment.createdAt}:${comment.alias}:${comment.content}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

function mergeChainPost(localPost: TruthBoxPost | undefined, post: TruthBoxPost, viewer?: `0x${string}`) {
  if (!localPost) return post

  const useCachedViewerFlags = !post.viewerAccount && sameAddress(localPost.viewerAccount, viewer)
  const viewerFlag = (flag: "reported" | "supportedByViewer" | "relatedByViewer") =>
    post.viewerAccount ? Boolean(post[flag]) : useCachedViewerFlags ? Boolean(localPost[flag]) : false

  return {
    ...post,
    id: localPost.id,
    content: localPost.content || post.content,
    vaultCiphertext: localPost.vaultCiphertext,
    encryptedPayload: localPost.encryptedPayload || post.encryptedPayload,
    encryptedHash: localPost.encryptedHash || post.encryptedHash,
    category: localPost.category || post.category,
    moodScore: localPost.moodScore || post.moodScore,
    moodSignal: localPost.moodSignal || post.moodSignal,
    aiInsight: localPost.aiInsight || post.aiInsight,
    safeMode: localPost.safeMode,
    comments: mergeComments(localPost.comments, post.comments),
    txHash: localPost.txHash,
    reports: post.reports ?? localPost.reports,
    reported: viewerFlag("reported"),
    supportedByViewer: viewerFlag("supportedByViewer"),
    relatedByViewer: viewerFlag("relatedByViewer"),
    viewedByViewer: post.viewerAccount
      ? Boolean(post.viewedByViewer)
      : useCachedViewerFlags
        ? Boolean(localPost.viewedByViewer)
        : false,
    viewerAccount: post.viewerAccount || (useCachedViewerFlags ? localPost.viewerAccount : undefined),
    storageProvider: post.storageProvider || localPost.storageProvider,
  }
}

function mergeChainPosts(
  localPosts: TruthBoxPost[],
  chainPosts: TruthBoxPost[],
  options: { pruneMissingOnChain?: boolean; viewer?: `0x${string}` } = {},
) {
  const localByChainId = new Map(
    localPosts.flatMap((post) => (post.onChainId ? ([[post.onChainId, post]] as const) : [])),
  )
  const mergedChainIds = new Set(chainPosts.flatMap((post) => (post.onChainId ? [post.onChainId] : [])))
  const mergedPosts = chainPosts.map((post) =>
    post.onChainId ? mergeChainPost(localByChainId.get(post.onChainId), post, options.viewer) : post,
  )
  const chainIds = chainPosts.flatMap((post) => (post.onChainId ? [Number(post.onChainId)] : []))
  const pruneFromId = options.pruneMissingOnChain && chainIds.length ? Math.min(...chainIds) : undefined
  const untouchedLocalPosts = localPosts.filter((post) => {
    if (!post.onChainId) return true
    if (mergedChainIds.has(post.onChainId)) return false
    if (options.pruneMissingOnChain && pruneFromId === undefined) return false
    if (pruneFromId !== undefined && Number(post.onChainId) >= pruneFromId) return false
    return true
  })

  return [...mergedPosts, ...untouchedLocalPosts]
}

function appendChainPostPage(localPosts: TruthBoxPost[], chainPosts: TruthBoxPost[], viewer?: `0x${string}`) {
  const pageByChainId = new Map(chainPosts.flatMap((post) => (post.onChainId ? ([[post.onChainId, post]] as const) : [])))
  const existingChainIds = new Set(localPosts.flatMap((post) => (post.onChainId ? [post.onChainId] : [])))
  const updatedLocalPosts = localPosts.map((post) => {
    if (!post.onChainId) return post
    const pagePost = pageByChainId.get(post.onChainId)
    return pagePost ? mergeChainPost(post, pagePost, viewer) : post
  })
  const newPagePosts = chainPosts.filter((post) => !post.onChainId || !existingChainIds.has(post.onChainId))

  return [...updatedLocalPosts, ...newPagePosts]
}

function syncChainRooms(existingRooms: SupportRoom[], posts: TruthBoxPost[], alias: string) {
  const existingByPostId = new Map(existingRooms.map((room) => [room.postId, room]))
  const chainRooms = posts
    .filter((post) => post.onChainId)
    .filter((post) => post.visibility === "group")
    .map((post) => {
      const existingRoom = existingByPostId.get(post.id)
      if (existingRoom) return existingRoom

      return {
        id: `room-${post.onChainId}`,
        postId: post.id,
        name: `Support room #${post.onChainId}`,
        mode: "trusted-circle",
        members: [alias],
        memberRoles: { [alias]: "owner" },
        inviteLinks: [],
        sharedKeys: {},
        messages: [],
      } satisfies SupportRoom
    })

  return chainRooms
}

async function fetchAiInsight(content: string, model = "auto"): Promise<AiInsight> {
  const response = await fetch("/api/ai/insight", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ content, model }),
  })

  if (!response.ok) throw new Error("AI insight failed")
  return response.json()
}

export default function TruthBoxApp({ view = "home" }: { view?: TruthBoxView }) {
  const [state, setState] = useState<TruthBoxState | null>(null)
  const [chain, setChain] = useState<ChainState>({
    connected: false,
    message: TRUTHBOX_CONTRACT_ADDRESS
      ? `Ready for ${TRUTHBOX_CHAIN_NAME}`
      : "Local encrypted mode. Add NEXT_PUBLIC_TRUTHBOX_CONTRACT to publish.",
  })
  const [activeCategory, setActiveCategory] = useState("Trending Confessions")
  const [query, setQuery] = useState("")
  const [feedCursor, setFeedCursor] = useState<string | null>(null)
  const [feedNextCursor, setFeedNextCursor] = useState<string | null>(null)
  const [feedTotal, setFeedTotal] = useState(0)
  const [isHydratingFeed, setIsHydratingFeed] = useState(false)
  const [content, setContent] = useState("")
  const [category, setCategory] = useState("Mental Health")
  const [visibility, setVisibility] = useState<VisibilityMode>("public")
  const [burnRule, setBurnRule] = useState("24h")
  const [isPosting, setIsPosting] = useState(false)
  const [composerMessage, setComposerMessage] = useState("")
  const [selectedPostId, setSelectedPostId] = useState<string | null>(null)
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({})
  const [roomDraft, setRoomDraft] = useState("")
  const [supporterAddress, setSupporterAddress] = useState("")
  const [memberAddress, setMemberAddress] = useState("")
  const [memberRole, setMemberRole] = useState("listener")
  const [vaultBackup, setVaultBackup] = useState("")
  const [vaultImport, setVaultImport] = useState("")
  const [vaultPassphrase, setVaultPassphrase] = useState("")
  const [vaultMessage, setVaultMessage] = useState("")
  const [storageMessage, setStorageMessage] = useState("")
  const [aiDraft, setAiDraft] = useState("")
  const [aiModel, setAiModel] = useState("auto")
  const [aiThread, setAiThread] = useState<AiMessage[]>([
    {
      id: "ai-welcome",
      role: "assistant",
      content: "I am here. Say the true thing in whatever size feels possible.",
      createdAt: new Date().toISOString(),
    },
  ])
  const [isAiThinking, setIsAiThinking] = useState(false)
  const [aiError, setAiError] = useState("")
  const [lastAiInsight, setLastAiInsight] = useState<AiInsight | null>(null)
  const [readiness, setReadiness] = useState<ReadinessState | null>(null)

  useEffect(() => {
    let mounted = true

    loadTruthBoxState().then((loaded) => {
      if (!mounted) return

      setState(loaded)
      setAiModel(loaded.ai?.model || "auto")
      setFeedTotal(loaded.posts.length)
      setFeedNextCursor(null)
      setSelectedPostId(loaded.posts[0]?.id || null)

      if (TRUTHBOX_CONTRACT_ADDRESS) {
        setIsHydratingFeed(true)
        void (async () => {
          try {
            const index = await fetchTruthBoxIndex({ limit: 12 })
            if (!mounted) return
            setState((current) => {
              const base = current || loaded
              const posts = mergeChainPosts(base.posts, index.posts, { pruneMissingOnChain: true })
              const hydratedState = {
                ...base,
                posts,
                rooms: syncChainRooms(base.rooms, posts, base.identity.alias),
              }
              saveTruthBoxState(hydratedState)
              return hydratedState
            })
            setFeedTotal(index.total)
            setFeedNextCursor(index.nextCursor)
            setSelectedPostId((current) => current || index.posts[0]?.id || null)
          } catch (error) {
            if (!mounted) return
            setChain((current) => ({
              ...current,
              message: error instanceof Error ? `Contract read failed: ${error.message}` : "Contract read failed.",
            }))
          } finally {
            if (mounted) setIsHydratingFeed(false)
          }
        })()
      }
    })

    return () => {
      mounted = false
    }
  }, [])

  useEffect(() => {
    if (!state || !TRUTHBOX_CONTRACT_ADDRESS) return

    const handle = window.setTimeout(() => {
      refreshIndexedFeed(null)
    }, 350)

    return () => window.clearTimeout(handle)
    // This refresh is tied to feed filters; the initial load effect owns state hydration.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCategory, query, chain.account])

  useEffect(() => {
    let mounted = true

    fetch("/api/readiness", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error("Readiness check failed")
        return (await response.json()) as ReadinessState
      })
      .then((result) => {
        if (mounted) setReadiness(result)
      })
      .catch(() => {
        if (mounted) setReadiness(null)
      })

    return () => {
      mounted = false
    }
  }, [])

  const livePosts = useMemo(() => {
    const moderation = state?.moderation
    const posts =
      state?.posts.filter(
        (post) =>
          isPostAlive(post) &&
          !moderation?.mutedAliases.includes(post.alias) &&
          !(post.owner && moderation?.blockedAuthors.includes(post.owner)),
      ) || []
    const filteredByCategory =
      activeCategory === "Trending Confessions" ? posts : posts.filter((post) => post.category === activeCategory)
    const normalizedQuery = query.trim().toLowerCase()

    if (!normalizedQuery) return filteredByCategory
    return filteredByCategory.filter(
      (post) =>
        post.content.toLowerCase().includes(normalizedQuery) ||
        post.alias.toLowerCase().includes(normalizedQuery) ||
        post.category.toLowerCase().includes(normalizedQuery),
    )
  }, [activeCategory, query, state?.moderation, state?.posts])

  const selectedPost = state?.posts.find((post) => post.id === selectedPostId) || state?.posts[0]
  const selectedRoom = state?.rooms.find((room) => room.postId === selectedPost?.id) || state?.rooms[0]
  const onChainCount = state?.posts.filter((post) => post.status === "on-chain").length || 0
  const localPostCount = Math.max(0, (state?.posts.length || 0) - onChainCount)
  const highRiskCount = state?.posts.filter((post) => post.safeMode || post.moodScore >= 80).length || 0
  const latestPosts = state?.posts.slice(0, 6) || []
  const chainCoverage = state?.posts.length ? Math.round((onChainCount / state.posts.length) * 100) : 0
  const averageMood = state?.posts.length
    ? Math.round(state.posts.reduce((sum, post) => sum + post.moodScore, 0) / state.posts.length)
    : 0
  const readinessChecks: ReadinessCheck[] = [
    ...(readiness?.checks || [
      {
        key: "contract",
        label: "Contract configured",
        ready: Boolean(TRUTHBOX_CONTRACT_ADDRESS),
        detail: TRUTHBOX_CONTRACT_ADDRESS ? shortAddress(TRUTHBOX_CONTRACT_ADDRESS) : "Missing NEXT_PUBLIC_TRUTHBOX_CONTRACT",
      },
      {
        key: "rpc",
        label: "RPC index responding",
        ready: feedTotal >= 0 && !isHydratingFeed,
        detail: isHydratingFeed ? "Checking chain index" : `${feedTotal} indexed posts`,
      },
    ]),
    {
      key: "wallet",
      label: "Wallet network guard",
      ready: chain.connected,
      detail: chain.connected ? shortAddress(chain.account) : "Wallet connection required for writes",
    },
    {
      key: "moderation",
      label: "Local moderation vault",
      ready: Boolean(state?.moderation),
      detail: state?.moderation ? "Mute, block, and report state available" : "Vault not initialized",
    },
  ]
  const readyCheckCount = readinessChecks.filter((check) => check.ready).length
  const readinessLabel = readiness ? `${readyCheckCount}/${readinessChecks.length} checks ready` : "Checking readiness"
  const aiStatusLabel = isAiThinking ? "Thinking..." : readiness?.ai?.configured ? "OpenAI ready" : "Safe fallback"
  const dashboardActions = [
    {
      label: "Contract writes",
      value: TRUTHBOX_CONTRACT_ADDRESS ? shortAddress(TRUTHBOX_CONTRACT_ADDRESS) : "Missing contract",
      ready: Boolean(TRUTHBOX_CONTRACT_ADDRESS),
    },
    {
      label: "RPC reads",
      value: readiness ? (readiness.chain.rpcResponding ? `${readiness.chain.postCount || "0"} posts indexed` : "Index unavailable") : "Checking index",
      ready: readiness ? Boolean(readiness.chain.rpcResponding) : false,
    },
    {
      label: "Durable storage",
      value: readiness ? (readiness.storage.durable ? `${readiness.storage.provider} ready` : "Pinata/Cloudinary needed") : "Checking storage",
      ready: readiness ? Boolean(readiness.storage.durable) : false,
    },
    {
      label: "Wallet guard",
      value: chain.connected ? shortAddress(chain.account) : "Connect for writes",
      ready: chain.connected,
    },
  ]

  function persist(nextState: TruthBoxState) {
    setState(nextState)
    saveTruthBoxState(nextState)
  }

  async function refreshIndexedFeed(cursor: string | null = null) {
    if (!state || !TRUTHBOX_CONTRACT_ADDRESS) return

    setIsHydratingFeed(true)
    try {
      const index = await fetchTruthBoxIndex({
        limit: 12,
        cursor,
        query,
        category: activeCategory,
        viewer: chain.account,
      })
      const pruneMissingOnChain = !cursor && !query.trim() && activeCategory === "Trending Confessions"
      const posts = cursor
        ? appendChainPostPage(state.posts, index.posts, chain.account)
        : mergeChainPosts(state.posts, index.posts, { pruneMissingOnChain, viewer: chain.account })
      const nextState = { ...state, posts, rooms: syncChainRooms(state.rooms, posts, state.identity.alias) }

      persist(nextState)
      setFeedCursor(cursor)
      setFeedTotal(index.total)
      setFeedNextCursor(index.nextCursor)
    } catch (error) {
      setComposerMessage(error instanceof Error ? error.message : "Chain index refresh failed.")
    } finally {
      setIsHydratingFeed(false)
    }
  }

  function blockLocalOnlyAction(post: TruthBoxPost, action: string) {
    if (!TRUTHBOX_CONTRACT_ADDRESS || post.onChainId) return false

    setComposerMessage(`This ${action} needs a chain-backed post. Publish a new on-chain confession first.`)
    return true
  }

  async function connectWallet() {
    try {
      const connection = await connectTruthBoxWallet()
      setChain({
        account: connection.account,
        chainId: connection.chainId,
        connected: true,
        message: connection.contractAddress
          ? `Connected on ${TRUTHBOX_CHAIN_NAME}`
          : "Wallet connected. Contract env missing.",
      })

      if (state) {
        persist({
          ...state,
          identity: { ...state.identity, wallet: connection.account },
        })
      }
    } catch (error) {
      setChain({
        connected: false,
        message: error instanceof Error ? error.message : "Wallet connection failed.",
      })
    }
  }

  async function createPost() {
    if (!state || !content.trim()) return
    if (TRUTHBOX_CONTRACT_ADDRESS && !chain.connected) {
      setComposerMessage("Connect your wallet first so this confession is written on-chain.")
      return
    }

    setIsPosting(true)
    setComposerMessage("Encrypting confession and preparing private AI insight...")

    try {
      const plainContent = content.trim()
      const insight = await fetchAiInsight(plainContent, aiModel)
      const encryptedVaultPayload = await encryptForVault(state.identity.secret, plainContent)
      const encryptedHash = await hashForChain(plainContent)
      setComposerMessage("Storing encrypted payload URI...")
      const storage = await storeEncryptedPayload({
        encryptedPayload: encryptedVaultPayload,
        contentHash: encryptedHash,
        kind: "post",
        category,
        wallet: chain.account,
      })
      setStorageMessage(
        storage.durable
          ? `Encrypted payload stored with ${storage.provider}.`
          : storage.warning || "Encrypted payload stored in local fallback mode.",
      )
      if (chain.connected && TRUTHBOX_CONTRACT_ADDRESS && !storage.durable) {
        setComposerMessage("Configure Pinata or Cloudinary durable storage before publishing this confession on-chain.")
        return
      }
      const now = new Date()
      const expiresAt =
        burnRule === "24h"
          ? new Date(now.getTime() + 1000 * 60 * 60 * 24).toISOString()
          : burnRule === "7d"
            ? new Date(now.getTime() + 1000 * 60 * 60 * 24 * 7).toISOString()
            : undefined

      const post: TruthBoxPost = {
        id: randomId("post"),
        alias: state.identity.alias,
        content: plainContent,
        vaultCiphertext: encryptedVaultPayload,
        encryptedPayload: storage.uri,
        encryptedHash,
        category,
        visibility,
        createdAt: now.toISOString(),
        expiresAt,
        maxViews: burnRule === "100v" ? 100 : burnRule === "40v" ? 40 : undefined,
        views: 0,
        support: 0,
        relates: 0,
        moodScore: insight.moodScore,
        moodSignal: insight.moodSignal,
        safeMode: insight.safeMode,
        aiInsight: insight.insight,
        comments: [],
        storageProvider: storage.provider,
        status: TRUTHBOX_CONTRACT_ADDRESS ? "pending" : "local",
      }

      if (chain.connected && TRUTHBOX_CONTRACT_ADDRESS) {
        setComposerMessage("Publishing encrypted handles to CoFHE...")
        const aliasHash = await hashForChain(state.identity.alias)
        const anonCode = Number.parseInt(aliasHash.slice(2, 10), 16)
        const receipt = await publishTruthBoxPost(post, anonCode)
        const onChainPost = {
          ...post,
          txHash: receipt.hash,
          onChainId: receipt.postId,
          owner: chain.account,
          viewerAccount: chain.account,
          status: "on-chain" as const,
        }
        const posts = [onChainPost, ...state.posts]
        persist({ ...state, posts, rooms: syncChainRooms(state.rooms, posts, state.identity.alias) })
        setContent("")
        setSelectedPostId(post.id)
        setComposerMessage("Posted on-chain with encrypted identity and mood handles.")
      } else {
        persist({ ...state, posts: [post, ...state.posts] })
        setContent("")
        setSelectedPostId(post.id)
        setComposerMessage("Saved in encrypted local vault. Connect wallet and contract env to publish on-chain.")
      }
    } catch (error) {
      setComposerMessage(error instanceof Error ? error.message : "Post failed.")
    } finally {
      setIsPosting(false)
    }
  }

  async function supportPost(post: TruthBoxPost) {
    if (!state) return
    if (blockLocalOnlyAction(post, "support signal")) return
    if (post.onChainId && !chain.connected) {
      setComposerMessage("Connect your wallet before recording support on-chain.")
      return
    }
    if (post.onChainId && isViewerActionSet(post, "supportedByViewer", chain.account)) {
      setComposerMessage("This wallet has already sent support for that confession.")
      return
    }

    if (post.onChainId && chain.connected) {
      setComposerMessage("Sending support transaction...")
      try {
        const receipt = await supportTruthBoxPost(post.onChainId)
        persist({
          ...state,
          posts: state.posts.map((item) =>
            item.id === post.id
              ? {
                  ...item,
                  support: Number(receipt.support ?? BigInt(item.support + 1)),
                  supportedByViewer: true,
                  viewerAccount: chain.account,
                  txHash: receipt.hash,
                }
              : item,
          ),
        })
        setComposerMessage("Support recorded on-chain.")
      } catch (error) {
        setComposerMessage(error instanceof Error ? error.message : "Support transaction failed.")
      }
      return
    }

    persist({
      ...state,
      posts: state.posts.map((item) => (item.id === post.id ? { ...item, support: item.support + 1 } : item)),
    })
  }

  async function relateToPost(post: TruthBoxPost) {
    if (!state) return
    if (blockLocalOnlyAction(post, "relate signal")) return
    if (post.onChainId && !chain.connected) {
      setComposerMessage("Connect your wallet before recording relate on-chain.")
      return
    }
    if (post.onChainId && isViewerActionSet(post, "relatedByViewer", chain.account)) {
      setComposerMessage("This wallet has already sent a relate signal for that confession.")
      return
    }

    if (post.onChainId && chain.connected) {
      setComposerMessage("Sending relate transaction...")
      try {
        const receipt = await relateTruthBoxPost(post.onChainId)
        persist({
          ...state,
          posts: state.posts.map((item) =>
            item.id === post.id
              ? {
                  ...item,
                  relates: Number(receipt.relates ?? BigInt(item.relates + 1)),
                  relatedByViewer: true,
                  viewerAccount: chain.account,
                  txHash: receipt.hash,
                }
              : item,
          ),
        })
        setComposerMessage("Relate recorded on-chain.")
      } catch (error) {
        setComposerMessage(error instanceof Error ? error.message : "Relate transaction failed.")
      }
      return
    }

    persist({
      ...state,
      posts: state.posts.map((item) => (item.id === post.id ? { ...item, relates: item.relates + 1 } : item)),
    })
  }

  async function addComment(post: TruthBoxPost) {
    if (!state) return
    if (blockLocalOnlyAction(post, "encrypted reply")) return
    const draft = commentDrafts[post.id]?.trim()
    if (!draft) return

    if (post.onChainId && !chain.connected) {
      setComposerMessage("Connect your wallet before publishing this encrypted reply on-chain.")
      return
    }

    let commentHash: string
    let encryptedVaultPayload: string
    let storage: Awaited<ReturnType<typeof storeEncryptedPayload>>

    try {
      encryptedVaultPayload = await encryptForVault(state.identity.secret, draft)
      commentHash = await hashForChain(draft)
      storage = await storeEncryptedPayload({
        encryptedPayload: encryptedVaultPayload,
        contentHash: commentHash,
        kind: "comment",
        category: post.category,
        wallet: chain.account,
      })
    } catch (error) {
      setComposerMessage(error instanceof Error ? error.message : "Encrypted reply storage failed.")
      return
    }
    if (post.onChainId && !storage.durable) {
      setComposerMessage("Configure durable encrypted storage before publishing this reply on-chain.")
      return
    }
    const nextComment = {
      id: randomId("comment"),
      alias: state.identity.alias,
      content: draft,
      vaultCiphertext: encryptedVaultPayload,
      encryptedPayload: storage.uri,
      contentHash: commentHash,
      storageProvider: storage.provider,
      createdAt: new Date().toISOString(),
    }

    if (post.onChainId && chain.connected) {
      setComposerMessage("Publishing encrypted reply on-chain...")
      try {
        const receipt = await commentTruthBoxPost(post.onChainId, storage.uri, commentHash as `0x${string}`)
        persist({
          ...state,
          posts: state.posts.map((item) =>
            item.id === post.id
              ? {
                  ...item,
                  comments: [...item.comments, { ...nextComment, id: receipt.commentId || nextComment.id, txHash: receipt.hash }],
                  txHash: receipt.hash,
                }
              : item,
          ),
        })
        setComposerMessage("Encrypted reply stored on-chain.")
        setCommentDrafts((drafts) => ({ ...drafts, [post.id]: "" }))
      } catch (error) {
        setComposerMessage(error instanceof Error ? error.message : "Reply transaction failed.")
      }
      return
    }

    persist({
      ...state,
      posts: state.posts.map((item) =>
        item.id === post.id ? { ...item, comments: [...item.comments, nextComment] } : item,
      ),
    })
    setCommentDrafts((drafts) => ({ ...drafts, [post.id]: "" }))
  }

  async function burnPost(post: TruthBoxPost) {
    if (!state) return
    if (blockLocalOnlyAction(post, "burn action")) return
    if (post.onChainId && !chain.connected) {
      setComposerMessage("Connect your wallet before burning this post on-chain.")
      return
    }

    if (post.onChainId && chain.connected) {
      setComposerMessage("Burning post on-chain...")
      try {
        await destroyTruthBoxPost(post.onChainId)
        persist({ ...state, posts: state.posts.filter((item) => item.id !== post.id) })
        setComposerMessage("Post destroyed on-chain.")
      } catch (error) {
        setComposerMessage(error instanceof Error ? error.message : "Burn transaction failed.")
      }
      return
    }

    persist({ ...state, posts: state.posts.filter((item) => item.id !== post.id) })
  }

  async function recordPostView(post: TruthBoxPost) {
    if (!state || !post.onChainId || !chain.connected) return
    if (post.viewedByViewer && sameAddress(post.viewerAccount, chain.account)) {
      setComposerMessage("This wallet already recorded a view for that confession.")
      return
    }
    try {
      const receipt = await recordTruthBoxView(post.onChainId)
      persist({
        ...state,
        posts: state.posts.map((item) =>
          item.id === post.id
            ? {
                ...item,
                views: Number(receipt.views ?? BigInt(item.views + 1)),
                viewedByViewer: true,
                viewerAccount: chain.account,
                txHash: receipt.hash,
              }
            : item,
        ),
      })
    } catch (error) {
      setComposerMessage(error instanceof Error ? error.message : "View transaction failed.")
    }
  }

  async function grantSelectedRoomAccess() {
    if (!state || !selectedPost?.onChainId || !supporterAddress.trim()) return
    if (!chain.connected) {
      setComposerMessage("Connect a wallet before granting encrypted access.")
      return
    }

    const address = supporterAddress.trim()
    if (!isEthAddress(address)) {
      setComposerMessage("Enter a valid wallet address before granting encrypted access.")
      return
    }
    if (!canGrantSupportAccess(selectedPost, chain)) {
      setComposerMessage("Only the connected owner wallet can grant encrypted access on-chain.")
      return
    }

    setComposerMessage("Granting encrypted support-room access...")
    try {
      await grantTruthBoxSupportAccess(selectedPost.onChainId, address)
      setComposerMessage("Support access granted on-chain.")
      setSupporterAddress("")
    } catch (error) {
      setComposerMessage(error instanceof Error ? error.message : "Access grant failed.")
    }
  }

  async function reportPostAbuse(post: TruthBoxPost) {
    if (!state) return
    if (post.onChainId && (!chain.connected || !chain.account)) {
      setComposerMessage("Connect your wallet before filing an on-chain abuse report.")
      return
    }
    if (isReportedByCurrentViewer(post, state, chain.account)) {
      setComposerMessage("This confession is already marked as reported in your vault.")
      return
    }

    setComposerMessage("Encrypting abuse report...")
    try {
      const reason = `TruthBox abuse report for ${post.id} at ${new Date().toISOString()}`
      const encryptedReport = await encryptForVault(state.identity.secret, reason)
      const reportHash = await hashForChain(reason)
      const storage = await storeEncryptedPayload({
        encryptedPayload: encryptedReport,
        contentHash: reportHash,
        kind: "report",
        category: post.category,
        wallet: chain.account,
      })
      if (post.onChainId && !storage.durable) {
        setComposerMessage("Configure durable encrypted storage before filing this report on-chain.")
        return
      }
      let reports = (post.reports || 0) + 1
      let txHash = post.txHash

      if (post.onChainId) {
        const receipt = await reportTruthBoxPost(post.onChainId, storage.uri)
        reports = Number(receipt.reports ?? reports)
        txHash = receipt.hash
      }

      const reportedPostIds = Array.from(new Set([...(state.moderation?.reportedPostIds || []), reportVaultKey(post, chain.account)]))
      persist({
        ...state,
        moderation: {
          mutedAliases: state.moderation?.mutedAliases || [],
          blockedAuthors: state.moderation?.blockedAuthors || [],
          reportedPostIds,
        },
        posts: state.posts.map((item) =>
          item.id === post.id ? { ...item, reports, reported: true, viewerAccount: chain.account, txHash } : item,
        ),
      })
      setComposerMessage(post.onChainId ? "Abuse report recorded on-chain." : "Abuse report saved in your vault.")
    } catch (error) {
      setComposerMessage(error instanceof Error ? error.message : "Abuse report failed.")
    }
  }

  function mutePostAlias(post: TruthBoxPost) {
    if (!state) return
    const mutedAliases = Array.from(new Set([...(state.moderation?.mutedAliases || []), post.alias]))
    persist({
      ...state,
      moderation: {
        mutedAliases,
        blockedAuthors: state.moderation?.blockedAuthors || [],
        reportedPostIds: state.moderation?.reportedPostIds || [],
      },
    })
    setComposerMessage(`${post.alias} is muted locally.`)
  }

  function blockPostAuthor(post: TruthBoxPost) {
    if (!state || !post.owner) {
      mutePostAlias(post)
      return
    }

    const blockedAuthors = Array.from(new Set([...(state.moderation?.blockedAuthors || []), post.owner]))
    persist({
      ...state,
      moderation: {
        mutedAliases: state.moderation?.mutedAliases || [],
        blockedAuthors,
        reportedPostIds: state.moderation?.reportedPostIds || [],
      },
    })
    setComposerMessage(`${shortAddress(post.owner)} is blocked locally.`)
  }

  async function addSelectedRoomMember() {
    if (!state || !selectedRoom || !memberAddress.trim()) return
    setComposerMessage("Adding encrypted room member...")
    try {
      const address = memberAddress.trim()
      const invite = `truthbox://room/${selectedRoom.id}/invite/${randomId("invite")}`
      const sharedKey = await encryptForVault(state.identity.secret, `${selectedRoom.id}:${address}:${Date.now()}`)
      let accessGranted = false

      if (isEthAddress(address) && canGrantSupportAccess(selectedPost, chain)) {
        await grantTruthBoxSupportAccess(selectedPost.onChainId, address)
        accessGranted = true
      }

      persist({
        ...state,
        rooms: state.rooms.map((room) =>
          room.id === selectedRoom.id
            ? {
                ...room,
                members: Array.from(new Set([...room.members, address])),
                memberRoles: { ...(room.memberRoles || {}), [address]: memberRole },
                inviteLinks: Array.from(new Set([...(room.inviteLinks || []), invite])),
                sharedKeys: { ...(room.sharedKeys || {}), [address]: sharedKey },
              }
            : room,
        ),
      })
      setMemberAddress("")
      setComposerMessage(
        accessGranted ? "Member added and encrypted handle access granted on-chain." : "Member added with an encrypted local room key.",
      )
    } catch (error) {
      setComposerMessage(error instanceof Error ? error.message : "Room member update failed.")
    }
  }

  async function generateVaultBackup() {
    if (!state) return
    try {
      setVaultBackup(await exportTruthBoxVault(state, vaultPassphrase))
      setVaultMessage("Encrypted vault backup generated.")
    } catch (error) {
      setVaultMessage(error instanceof Error ? error.message : "Vault backup failed.")
    }
  }

  async function copyVaultBackup() {
    if (!vaultBackup) return
    await navigator.clipboard.writeText(vaultBackup)
    setVaultMessage("Vault backup copied to clipboard.")
  }

  async function restoreVaultBackup() {
    try {
      const imported = await importTruthBoxVault(vaultImport, vaultPassphrase)
      setState(imported)
      setSelectedPostId(imported.posts[0]?.id || null)
      setVaultImport("")
      setVaultMessage("Encrypted vault restored locally.")
    } catch (error) {
      setVaultMessage(error instanceof Error ? error.message : "Vault restore failed.")
    }
  }

  async function sendRoomMessage(room: SupportRoom) {
    if (!state || !roomDraft.trim()) return
    const sourcePost = state.posts.find((post) => post.id === room.postId)
    if (TRUTHBOX_CONTRACT_ADDRESS && !sourcePost?.onChainId) {
      setComposerMessage("This support room needs a chain-backed post before messages can be anchored.")
      return
    }
    if (TRUTHBOX_CONTRACT_ADDRESS && !chain.connected) {
      setComposerMessage("Connect your wallet before anchoring this support-room message on-chain.")
      return
    }

    const plainMessage = roomDraft.trim()
    let commentHash: string
    let encryptedVaultPayload: string
    let storage: Awaited<ReturnType<typeof storeEncryptedPayload>>

    try {
      encryptedVaultPayload = await encryptForVault(state.identity.secret, plainMessage)
      commentHash = await hashForChain(plainMessage)
      storage = await storeEncryptedPayload({
        encryptedPayload: encryptedVaultPayload,
        contentHash: commentHash,
        kind: "room-message",
        category: sourcePost?.category,
        wallet: chain.account,
      })
    } catch (error) {
      setComposerMessage(error instanceof Error ? error.message : "Support-room message storage failed.")
      return
    }
    if (sourcePost?.onChainId && !storage.durable) {
      setComposerMessage("Configure durable encrypted storage before anchoring this support-room message on-chain.")
      return
    }
    let txHash: string | undefined

    if (sourcePost?.onChainId && chain.connected) {
      setComposerMessage("Anchoring support-room message on-chain...")
      try {
        const receipt = await commentTruthBoxPost(sourcePost.onChainId, storage.uri, commentHash as `0x${string}`)
        txHash = receipt.hash
        setComposerMessage("Support-room message anchored on-chain.")
      } catch (error) {
        setComposerMessage(error instanceof Error ? error.message : "Support-room transaction failed.")
        return
      }
    }

    const message = {
      id: randomId("room-message"),
      alias: state.identity.alias,
      content: plainMessage,
      vaultCiphertext: encryptedVaultPayload,
      encryptedPayload: storage.uri,
      txHash,
      createdAt: new Date().toISOString(),
    }

    persist({
      ...state,
      rooms: state.rooms.map((item) => (item.id === room.id ? { ...item, messages: [...item.messages, message] } : item)),
    })
    setRoomDraft("")
  }

  async function sendAiMessage(prompt?: string) {
    const text = (prompt || aiDraft).trim()
    if (!text || isAiThinking) return

    const userMessage = {
      id: randomId("ai-user"),
      role: "user" as const,
      content: text,
      createdAt: new Date().toISOString(),
    }

    setAiThread((thread) => [...thread, userMessage])
    setAiDraft("")
    setAiError("")
    setIsAiThinking(true)

    try {
      const insight = await fetchAiInsight(userMessage.content, aiModel)
      setLastAiInsight(insight)
      if (state) {
        const now = new Date()
        const carryUsage = isSameLocalDay(state.ai?.lastUsedAt, now)
        const requestsToday = carryUsage ? state.ai?.requestsToday || 0 : 0
        const tokensToday = carryUsage ? state.ai?.tokensToday || 0 : 0
        persist({
          ...state,
          ai: {
            model: aiModel,
            requestsToday: requestsToday + 1,
            tokensToday: tokensToday + (insight.usage?.totalTokens || 0),
            lastUsedAt: now.toISOString(),
          },
        })
      }
      setAiThread((thread) => [
        ...thread,
        {
          id: randomId("ai-assistant"),
          role: "assistant",
          content: insight.insight,
          createdAt: new Date().toISOString(),
          moodSignal: insight.moodSignal,
          moodScore: insight.moodScore,
          safeMode: insight.safeMode,
        },
      ])
    } catch (error) {
      setAiError(error instanceof Error ? error.message : "AI response failed.")
      setAiThread((thread) => [
        ...thread,
        {
          id: randomId("ai-assistant"),
          role: "assistant",
          content: "I could not reach the AI service right now. Try again in a moment, or write one small next step here and keep it simple.",
          createdAt: new Date().toISOString(),
        },
      ])
    } finally {
      setIsAiThinking(false)
    }
  }

  async function resetLocalDemo() {
    resetTruthBoxState()
    let fresh = await loadTruthBoxState()
    if (TRUTHBOX_CONTRACT_ADDRESS) {
      const index = await fetchTruthBoxIndex({ limit: 12, query, category: activeCategory, viewer: chain.account })
      const posts = mergeChainPosts(fresh.posts, index.posts, {
        pruneMissingOnChain: !query.trim() && activeCategory === "Trending Confessions",
        viewer: chain.account,
      })
      fresh = { ...fresh, posts, rooms: syncChainRooms(fresh.rooms, posts, fresh.identity.alias) }
      saveTruthBoxState(fresh)
      setFeedTotal(index.total)
      setFeedNextCursor(index.nextCursor)
    }
    setState(fresh)
    setSelectedPostId(fresh.posts[0]?.id || null)
  }

  if (!state) {
    return (
      <main className="min-h-screen bg-[#f8fbf9] text-slate-950">
        <div className="mx-auto flex min-h-screen max-w-6xl items-center justify-center px-6">
          <div className="flex items-center gap-3 text-sm text-slate-600">
            <RefreshCw className="h-4 w-4 animate-spin" />
            Opening encrypted vault
          </div>
        </div>
      </main>
    )
  }

  return (
    <TooltipProvider>
      <div className="min-h-screen bg-[#f8fbf9] text-slate-950 dark:bg-slate-950 dark:text-slate-100">
        <header className="sticky top-0 z-50 border-b border-slate-200/80 bg-white/90 backdrop-blur dark:border-slate-800 dark:bg-slate-950/88">
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3">
            <Link href="/" className="flex min-w-0 items-center gap-2">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-slate-950 text-white dark:bg-white dark:text-slate-950">
                <LockKeyhole className="h-5 w-5" />
              </span>
              <span className="min-w-0">
                <span className="block text-lg font-semibold leading-5">TruthBox</span>
                <span className="hidden text-xs text-slate-500 sm:block">Speak freely without fear</span>
              </span>
            </Link>

            <nav className="hidden items-center rounded-md border border-slate-200 bg-slate-50 p-1 md:flex dark:border-slate-800 dark:bg-slate-900">
              {navItems.map((item) => {
                const Icon = item.icon
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`flex items-center gap-2 rounded px-3 py-2 text-sm transition ${
                      view === item.view
                        ? "bg-white text-slate-950 shadow-sm dark:bg-slate-800 dark:text-white"
                        : "text-slate-600 hover:text-slate-950 dark:text-slate-300 dark:hover:text-white"
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    {item.label}
                  </Link>
                )
              })}
            </nav>

            <div className="flex items-center gap-2">
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button variant="outline" size="sm" className="hidden border-emerald-200 text-emerald-700 sm:flex">
                    <ShieldCheck className="mr-2 h-4 w-4" />
                    {onChainCount} on-chain
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Posts with encrypted Fhenix handles</TooltipContent>
              </Tooltip>
              <Button size="sm" onClick={connectWallet} className="bg-slate-950 text-white hover:bg-slate-800">
                <Wallet className="mr-2 h-4 w-4" />
                {chain.account ? shortAddress(chain.account) : "Wallet"}
              </Button>
            </div>
          </div>

          <div className="flex gap-2 overflow-x-auto border-t border-slate-100 px-4 py-2 md:hidden dark:border-slate-800">
            {navItems.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className={`whitespace-nowrap rounded px-3 py-1.5 text-sm ${
                  view === item.view ? "bg-slate-950 text-white" : "bg-slate-100 text-slate-700 dark:bg-slate-900"
                }`}
              >
                {item.label}
              </Link>
            ))}
          </div>
        </header>

        {view === "home" && (
          <main>
            <section className="mx-auto grid max-w-7xl gap-6 px-4 py-6 lg:grid-cols-[minmax(0,1fr)_360px]">
              <div className="space-y-4">
                <div className="rounded-md border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-slate-950 text-white">
                      <KeyRound className="h-5 w-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="mb-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <div>
                          <p className="font-semibold">{state.identity.alias}</p>
                          <p className="text-sm text-slate-500">Hidden reputation {state.identity.reputation}</p>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <select
                            value={category}
                            onChange={(event) => setCategory(event.target.value)}
                            className="h-9 rounded-md border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900"
                          >
                            {truthBoxCategories.slice(1).map((item) => (
                              <option key={item} value={item}>
                                {item}
                              </option>
                            ))}
                          </select>
                          <select
                            value={visibility}
                            onChange={(event) => setVisibility(event.target.value as VisibilityMode)}
                            className="h-9 rounded-md border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900"
                          >
                            {Object.entries(visibilityCopy).map(([value, label]) => (
                              <option key={value} value={value}>
                                {label}
                              </option>
                            ))}
                          </select>
                          <select
                            value={burnRule}
                            onChange={(event) => setBurnRule(event.target.value)}
                            className="h-9 rounded-md border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900"
                          >
                            <option value="24h">Burn after 24h</option>
                            <option value="7d">Burn after 7d</option>
                            <option value="100v">Burn after 100 views</option>
                            <option value="40v">Burn after 40 views</option>
                            <option value="none">No burn rule</option>
                          </select>
                        </div>
                      </div>
                      <Textarea
                        value={content}
                        onChange={(event) => setContent(event.target.value)}
                        placeholder="Say the true thing. Your identity signal is encrypted before publishing."
                        className="min-h-28 resize-none border-slate-200 bg-slate-50 focus-visible:ring-emerald-500 dark:border-slate-700 dark:bg-slate-950"
                      />
                      <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <p className="text-sm text-slate-500">{composerMessage || storageMessage || chain.message}</p>
                        <Button
                          onClick={createPost}
                          disabled={!content.trim() || isPosting}
                          className="bg-emerald-700 text-white hover:bg-emerald-800"
                        >
                          {isPosting ? <RefreshCw className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}
                          Publish
                        </Button>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <Tabs value={activeCategory} onValueChange={setActiveCategory} className="w-full">
                    <TabsList className="flex h-auto flex-wrap justify-start gap-2 bg-transparent p-0">
                      {truthBoxCategories.map((item) => (
                        <TabsTrigger
                          key={item}
                          value={item}
                          className="rounded-md border border-slate-200 bg-white px-3 py-2 text-sm data-[state=active]:border-slate-950 data-[state=active]:bg-slate-950 data-[state=active]:text-white dark:border-slate-800 dark:bg-slate-900"
                        >
                          {item}
                        </TabsTrigger>
                      ))}
                    </TabsList>
                  </Tabs>
                  <div className="relative w-full sm:w-72">
                    <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                    <Input
                      value={query}
                      onChange={(event) => setQuery(event.target.value)}
                      placeholder="Search confessions"
                      className="pl-9"
                    />
                  </div>
                </div>

                <div className="flex flex-col gap-2 rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-500 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800 dark:bg-slate-900">
                  <span>
                    {isHydratingFeed ? "Refreshing indexed chain data..." : `${feedTotal || livePosts.length} indexed results`}
                    {feedCursor ? " · paged" : ""}
                  </span>
                  <Button variant="outline" size="sm" onClick={() => refreshIndexedFeed(null)} disabled={isHydratingFeed}>
                    {isHydratingFeed ? <RefreshCw className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
                    Refresh index
                  </Button>
                </div>

                <div className="space-y-4">
                  {livePosts.map((post) => (
                    <PostCard
                      key={post.id}
                      post={post}
                      selected={post.id === selectedPost?.id}
                      commentDraft={commentDrafts[post.id] || ""}
                      onSelect={() => setSelectedPostId(post.id)}
                      onSupport={() => supportPost(post)}
                      onRelate={() => relateToPost(post)}
                      onRecordView={() => recordPostView(post)}
                      onBurn={() => burnPost(post)}
                      onReport={() => reportPostAbuse(post)}
                      onMute={() => mutePostAlias(post)}
                      onBlock={() => blockPostAuthor(post)}
                      onCommentDraft={(value) => setCommentDrafts((drafts) => ({ ...drafts, [post.id]: value }))}
                      onAddComment={() => addComment(post)}
                    />
                  ))}
                  {feedNextCursor && (
                    <Button
                      variant="outline"
                      onClick={() => refreshIndexedFeed(feedNextCursor)}
                      disabled={isHydratingFeed}
                      className="w-full"
                    >
                      <ChevronRight className="mr-2 h-4 w-4" />
                      Load more indexed posts
                    </Button>
                  )}
                </div>
              </div>

              <aside className="space-y-4 lg:sticky lg:top-24 lg:self-start">
                {renderSidePanel()}
              </aside>
            </section>
          </main>
        )}

        {view === "dashboard" && (
          <main className="mx-auto max-w-7xl px-4 py-6">
            <div className="mb-5 overflow-hidden rounded-md border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
              <div className="grid gap-5 p-5 lg:grid-cols-[1.4fr_0.9fr]">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge className="bg-emerald-100 text-emerald-800">Sepolia command center</Badge>
                    <Badge variant="outline">{readinessLabel}</Badge>
                  </div>
                  <h1 className="mt-4 max-w-3xl text-3xl font-semibold tracking-tight text-slate-950 dark:text-white">
                    Production dashboard
                  </h1>
                  <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-500">
                    Live contract state, encrypted storage health, wallet readiness, and moderation signals in one place.
                  </p>
                </div>
                <div className="grid gap-2 text-sm">
                  {dashboardActions.map((item) => (
                    <div key={item.label} className="flex items-center justify-between gap-3 border-b border-slate-100 py-2 last:border-0 dark:border-slate-800">
                      <span className="text-slate-500">{item.label}</span>
                      <span className={`font-medium ${item.ready ? "text-emerald-700 dark:text-emerald-300" : "text-amber-700 dark:text-amber-300"}`}>
                        {item.value}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
              <div className="grid border-t border-slate-100 bg-slate-50/80 text-sm dark:border-slate-800 dark:bg-slate-950/70 sm:grid-cols-3">
                <div className="border-b border-slate-100 px-5 py-3 dark:border-slate-800 sm:border-b-0 sm:border-r">
                  <span className="text-slate-500">Chain coverage</span>
                  <span className="ml-2 font-semibold">{chainCoverage}% on-chain</span>
                </div>
                <div className="border-b border-slate-100 px-5 py-3 dark:border-slate-800 sm:border-b-0 sm:border-r">
                  <span className="text-slate-500">Local drafts</span>
                  <span className="ml-2 font-semibold">{localPostCount}</span>
                </div>
                <div className="px-5 py-3">
                  <span className="text-slate-500">Risk watch</span>
                  <span className="ml-2 font-semibold">{highRiskCount} elevated</span>
                </div>
              </div>
            </div>

            <div className="grid gap-4 md:grid-cols-4">
              <Metric label="Confessions" value={state.posts.length.toString()} detail={`${onChainCount} anchored`} icon={MessageCircle} tone="slate" />
              <Metric label="On-chain" value={onChainCount.toString()} detail={`${chainCoverage}% coverage`} icon={BadgeCheck} tone="emerald" />
              <Metric label="Avg mood risk" value={`${averageMood}%`} detail={`${highRiskCount} elevated`} icon={Brain} tone="cyan" />
              <Metric label="Support rooms" value={state.rooms.length.toString()} detail="Selective access" icon={Users} tone="violet" />
            </div>
            <div className="mt-6 grid gap-4 lg:grid-cols-[1fr_0.8fr]">
              <div className="rounded-md border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                  <div>
                    <h2 className="text-lg font-semibold">Privacy ledger</h2>
                    <p className="mt-1 text-sm text-slate-500">Recent encrypted payloads and their chain/storage state.</p>
                  </div>
                  <Badge variant="outline">{latestPosts.length} recent</Badge>
                </div>
                <div className="mt-4 divide-y divide-slate-100 dark:divide-slate-800">
                  {latestPosts.map((post) => (
                    <div key={post.id} className="grid gap-3 py-3 sm:grid-cols-[1fr_auto] sm:items-center">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-medium">{post.alias}</p>
                          <Badge variant="outline">{post.category}</Badge>
                          {post.safeMode && <Badge className="bg-rose-100 text-rose-800">safe mode</Badge>}
                        </div>
                        <p className="mt-1 truncate text-sm text-slate-500">
                          {post.encryptedHash.slice(0, 18)}... · {post.storageProvider || "storage pending"} · {expiresLabel(post)}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 sm:justify-end">
                        <Badge className={post.status === "on-chain" ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}>
                          {post.status}
                        </Badge>
                        <span className="text-xs text-slate-400">{post.onChainId ? `#${post.onChainId}` : "local"}</span>
                      </div>
                    </div>
                  ))}
                  {!latestPosts.length && <p className="py-6 text-sm text-slate-500">No posts yet. Publish an on-chain confession to populate the ledger.</p>}
                </div>
              </div>
              <div className="rounded-md border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-lg font-semibold">Readiness checks</h2>
                    <p className="mt-1 text-sm text-slate-500">Production env and chain health.</p>
                  </div>
                  <Badge className={readyCheckCount === readinessChecks.length ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}>
                    {readiness ? `${readyCheckCount}/${readinessChecks.length}` : "Checking"}
                  </Badge>
                </div>
                <div className="mt-4 space-y-2 text-sm">
                  {readinessChecks.map((check) => (
                    <div key={check.key} className="grid grid-cols-[auto_1fr] gap-3 rounded-md border border-slate-100 p-3 dark:border-slate-800">
                      <span className={`mt-1 h-2.5 w-2.5 rounded-full ${check.ready ? "bg-emerald-500" : "bg-amber-500"}`} />
                      <span className="min-w-0">
                        <span className="block font-medium">{check.label}</span>
                        <span className="block truncate text-slate-500">{check.detail}</span>
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </main>
        )}

        {view === "rooms" && (
          <main className="mx-auto grid max-w-7xl gap-6 px-4 py-6 lg:grid-cols-[340px_1fr]">
            <div className="space-y-3">
              <SectionHeading title="Support Rooms" subtitle="Selective private spaces for trusted help." />
              {state.rooms.map((room) => (
                <button
                  key={room.id}
                  onClick={() => setSelectedPostId(room.postId)}
                  className={`w-full rounded-md border p-4 text-left transition ${
                    room.id === selectedRoom?.id
                      ? "border-slate-950 bg-white shadow-sm dark:border-white dark:bg-slate-900"
                      : "border-slate-200 bg-white/70 hover:bg-white dark:border-slate-800 dark:bg-slate-900/70"
                  }`}
                >
                  <p className="font-semibold">{room.name}</p>
                  <p className="mt-1 text-sm text-slate-500">{room.members.join(", ")}</p>
                </button>
              ))}
              {!state.rooms.length && (
                <div className="rounded-md border border-slate-200 bg-white p-4 text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900">
                  Create a private support-room confession to open a selective room.
                </div>
              )}
            </div>
            {selectedRoom && (
              <div className="rounded-md border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                <div className="flex flex-col justify-between gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-center dark:border-slate-800">
                  <div>
                    <h1 className="text-2xl font-semibold">{selectedRoom.name}</h1>
                    <p className="text-sm text-slate-500">Encrypted room linked to {selectedPost?.alias}</p>
                  </div>
                  <Badge className="w-fit bg-cyan-100 text-cyan-800">Selective access</Badge>
                </div>
                <div className="mt-4 space-y-3">
                  {selectedRoom.messages.map((message) => (
                    <div key={message.id} className="rounded-md bg-slate-50 p-3 dark:bg-slate-950">
                      <p className="text-sm font-medium">{message.alias}</p>
                      <p className="mt-1 text-slate-700 dark:text-slate-200">{message.content}</p>
                    </div>
                  ))}
                </div>
                <div className="mt-4 flex gap-2">
                  <Input
                    value={roomDraft}
                    onChange={(event) => setRoomDraft(event.target.value)}
                    placeholder="Reply privately"
                  />
                  <Button
                    onClick={() => sendRoomMessage(selectedRoom)}
                    aria-label="Send private room reply"
                    className="bg-slate-950 text-white"
                  >
                    <Send className="h-4 w-4" />
                  </Button>
                </div>
                <div className="mt-4 rounded-md border border-slate-100 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950">
                  <p className="text-sm font-medium">On-chain room access</p>
                  <p className="mt-1 text-sm text-slate-500">
                    Grant a therapist or trusted address permission to decrypt this post&apos;s encrypted identity and mood handles.
                  </p>
                  <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                    <Input
                      value={supporterAddress}
                      onChange={(event) => setSupporterAddress(event.target.value)}
                      placeholder="0x support address"
                    />
                    <Button
                      onClick={grantSelectedRoomAccess}
                      disabled={!selectedPost?.onChainId || !supporterAddress.trim()}
                      className="bg-slate-950 text-white"
                    >
                      <ShieldCheck className="mr-2 h-4 w-4" />
                      Grant
                    </Button>
                  </div>
                </div>
                <div className="mt-4 rounded-md border border-slate-100 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950">
                  <p className="text-sm font-medium">Membership and encrypted keys</p>
                  <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_160px_auto]">
                    <Input
                      value={memberAddress}
                      onChange={(event) => setMemberAddress(event.target.value)}
                      placeholder="wallet, email alias, or invite label"
                    />
                    <select
                      value={memberRole}
                      onChange={(event) => setMemberRole(event.target.value)}
                      className="h-10 rounded-md border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900"
                    >
                      <option value="listener">Listener</option>
                      <option value="therapist">Therapist</option>
                      <option value="trusted">Trusted circle</option>
                    </select>
                    <Button onClick={addSelectedRoomMember} disabled={!memberAddress.trim()} className="bg-slate-950 text-white">
                      <Users className="mr-2 h-4 w-4" />
                      Add
                    </Button>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {selectedRoom.members.map((member) => (
                      <Badge key={member} variant="outline">
                        {member} · {selectedRoom.memberRoles?.[member] || "listener"}
                      </Badge>
                    ))}
                  </div>
                  {!!selectedRoom.inviteLinks?.length && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="mt-3"
                      onClick={() => navigator.clipboard.writeText(selectedRoom.inviteLinks?.at(-1) || "")}
                    >
                      <Copy className="mr-2 h-4 w-4" />
                      Copy latest invite
                    </Button>
                  )}
                </div>
              </div>
            )}
            {!selectedRoom && (
              <div className="rounded-md border border-slate-200 bg-white p-6 text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900">
                No support room is open yet. Publish with private support-room visibility, then grant access to trusted wallets.
              </div>
            )}
          </main>
        )}

        {view === "ai" && (
          <main className="mx-auto grid max-w-6xl gap-5 px-4 py-6 lg:grid-cols-[minmax(0,1fr)_300px]">
            <section className="rounded-md border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
              <div className="flex flex-col gap-3 border-b border-slate-100 p-4 dark:border-slate-800 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-3">
                  <span className="flex h-10 w-10 items-center justify-center rounded-md bg-slate-950 text-white dark:bg-white dark:text-slate-950">
                    <Bot className="h-5 w-5" />
                  </span>
                  <div>
                    <h1 className="font-semibold">AI Companion</h1>
                    <p className="text-sm text-slate-500">{aiStatusLabel}</p>
                  </div>
                </div>
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <Badge className={lastAiInsight?.safeMode ? "w-fit bg-rose-100 text-rose-800" : "w-fit bg-emerald-100 text-emerald-800"}>
                    {lastAiInsight?.safeMode ? "Safe mode" : "Private chat"}
                  </Badge>
                  <select
                    value={aiModel}
                    onChange={(event) => setAiModel(event.target.value)}
                    className="h-9 w-full rounded-md border border-slate-200 bg-white px-2 text-sm dark:border-slate-700 dark:bg-slate-900 sm:w-auto"
                  >
                    <option value="auto">Auto model</option>
                    <option value="gpt-4.1-mini">gpt-4.1-mini</option>
                    <option value="gpt-4.1">gpt-4.1</option>
                    <option value="gpt-4o-mini">gpt-4o-mini</option>
                  </select>
                </div>
              </div>

              <div className="max-h-[58vh] min-h-[420px] space-y-3 overflow-y-auto p-4">
                {aiThread.map((message) => (
                  <div
                    key={message.id}
                    className={`max-w-[88%] rounded-md p-3 ${
                      message.role === "assistant"
                        ? "bg-emerald-50 text-emerald-950 dark:bg-emerald-950 dark:text-emerald-50"
                        : "ml-auto bg-slate-950 text-white"
                    }`}
                  >
                    <p className="leading-7">{message.content}</p>
                    {message.role === "assistant" && message.moodSignal && (
                      <div className="mt-3 flex flex-wrap gap-2 text-xs">
                        <span className="rounded bg-white/70 px-2 py-1 text-emerald-900 dark:bg-slate-900 dark:text-emerald-100">
                          {message.moodSignal}
                        </span>
                        <span className="rounded bg-white/70 px-2 py-1 text-emerald-900 dark:bg-slate-900 dark:text-emerald-100">
                          risk {message.moodScore}
                        </span>
                      </div>
                    )}
                  </div>
                ))}
                {isAiThinking && (
                  <div className="flex max-w-[180px] items-center gap-2 rounded-md bg-emerald-50 p-3 text-sm text-emerald-950 dark:bg-emerald-950 dark:text-emerald-50">
                    <RefreshCw className="h-4 w-4 animate-spin" />
                    Thinking
                  </div>
                )}
              </div>

              <div className="border-t border-slate-100 p-4 dark:border-slate-800">
                {aiError && (
                  <div className="mb-3 flex items-center gap-2 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
                    <AlertCircle className="h-4 w-4" />
                    {aiError}
                  </div>
                )}
                <div className="mb-3 flex flex-wrap gap-2">
                  {quickReplies.map((reply) => (
                    <Button key={reply} variant="outline" size="sm" onClick={() => sendAiMessage(reply)} disabled={isAiThinking}>
                      <Sparkles className="mr-2 h-3.5 w-3.5" />
                      {reply}
                    </Button>
                  ))}
                </div>
                <div className="flex gap-2">
                  <Input
                    value={aiDraft}
                    onChange={(event) => setAiDraft(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault()
                        sendAiMessage()
                      }
                    }}
                    placeholder="Talk privately"
                  />
                  <Button
                    aria-label="Send AI message"
                    onClick={() => sendAiMessage()}
                    disabled={!aiDraft.trim() || isAiThinking}
                    className="bg-emerald-700 text-white hover:bg-emerald-800"
                  >
                    {isAiThinking ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                  </Button>
                </div>
              </div>
            </section>

            <aside className="space-y-4">
              <div className="rounded-md border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                <h2 className="font-semibold">Latest signal</h2>
                <div className="mt-4 space-y-3 text-sm">
                  <VaultLine label="Mood" value={lastAiInsight?.moodSignal || "Waiting"} />
                  <VaultLine label="Risk" value={lastAiInsight ? `${lastAiInsight.moodScore}/100` : "Waiting"} />
                  <VaultLine label="Mode" value={lastAiInsight?.safeMode ? "Safe mode" : "Standard"} />
                  <VaultLine label="Model" value={lastAiInsight?.model || aiModel} />
                  <VaultLine label="Tokens today" value={(state.ai?.tokensToday || 0).toString()} />
                </div>
              </div>
              <div className="rounded-md border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                <h2 className="font-semibold">Recent confessions</h2>
                <div className="mt-3 space-y-2">
                  {state.posts.slice(0, 3).map((post) => (
                    <button
                      key={post.id}
                      onClick={() => sendAiMessage(`Help me think through this confession: ${post.content}`)}
                      className="w-full rounded-md bg-slate-50 px-3 py-2 text-left text-sm hover:bg-slate-100 dark:bg-slate-950 dark:hover:bg-slate-800"
                    >
                      {post.content.slice(0, 72)}
                    </button>
                  ))}
                </div>
              </div>
            </aside>
          </main>
        )}

        {view === "vault" && (
          <main className="mx-auto max-w-7xl px-4 py-6">
            <SectionHeading title="Encrypted Vault" subtitle="Identity, payload hashes, burn rules, and chain readiness." />
            <div className="grid gap-4 lg:grid-cols-[0.8fr_1.2fr]">
              <div className="rounded-md border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <h2 className="text-lg font-semibold">Anonymous identity</h2>
                <div className="mt-4 space-y-3 text-sm">
                  <VaultLine label="Alias" value={state.identity.alias} />
                  <VaultLine label="Wallet" value={shortAddress(state.identity.wallet)} />
                  <VaultLine label="Created" value={new Date(state.identity.createdAt).toLocaleDateString()} />
                  <VaultLine label="Reputation" value={`${state.identity.reputation} hidden points`} />
                  <VaultLine label="Contract" value={TRUTHBOX_CONTRACT_ADDRESS ? shortAddress(TRUTHBOX_CONTRACT_ADDRESS) : "Not configured"} />
                </div>
                <Button onClick={resetLocalDemo} variant="outline" className="mt-5 w-full border-rose-200 text-rose-700 hover:bg-rose-50">
                  <RefreshCw className="mr-2 h-4 w-4" />
                  Reset local vault
                </Button>
                <div className="mt-5 space-y-3 rounded-md border border-slate-100 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950">
                  <p className="text-sm font-medium">Recovery backup</p>
                  <Input
                    value={vaultPassphrase}
                    onChange={(event) => setVaultPassphrase(event.target.value)}
                    placeholder="Backup passphrase"
                    type="password"
                  />
                  <div className="flex gap-2">
                    <Button onClick={generateVaultBackup} variant="outline" disabled={vaultPassphrase.trim().length < 8} className="flex-1">
                      <Download className="mr-2 h-4 w-4" />
                      Export
                    </Button>
                    <Button aria-label="Copy vault backup" onClick={copyVaultBackup} variant="outline" disabled={!vaultBackup}>
                      <Copy className="h-4 w-4" />
                    </Button>
                  </div>
                  <Textarea
                    value={vaultBackup}
                    onChange={(event) => setVaultBackup(event.target.value)}
                    placeholder="Generated encrypted vault backup"
                    className="min-h-20 text-xs"
                  />
                  <Textarea
                    value={vaultImport}
                    onChange={(event) => setVaultImport(event.target.value)}
                    placeholder="Paste an encrypted TruthBox vault backup to restore"
                    className="min-h-20 text-xs"
                  />
                  <Button onClick={restoreVaultBackup} disabled={!vaultImport.trim() || vaultPassphrase.trim().length < 8} variant="outline" className="w-full">
                    <Upload className="mr-2 h-4 w-4" />
                    Import backup
                  </Button>
                  {vaultMessage && <p className="text-xs text-slate-500">{vaultMessage}</p>}
                </div>
              </div>
              <div className="rounded-md border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <h2 className="text-lg font-semibold">Self-destruct queue</h2>
                <div className="mt-4 space-y-3">
                  {state.posts.map((post) => (
                    <div key={post.id} className="grid gap-3 rounded-md border border-slate-100 p-3 sm:grid-cols-[1fr_auto] dark:border-slate-800">
                      <div>
                        <p className="font-medium">{post.alias}</p>
                        <p className="mt-1 text-sm text-slate-500">{post.encryptedHash.slice(0, 24)}...</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge variant="outline">{expiresLabel(post)}</Badge>
                        <Button
                          aria-label={`Burn ${post.alias} post`}
                          variant="ghost"
                          size="icon"
                          onClick={() => burnPost(post)}
                          className="text-rose-600 hover:bg-rose-50"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </main>
        )}

        {(view === "settings" || view === "roadmap") && (
          <main className="mx-auto max-w-5xl px-4 py-6">
            <SectionHeading title={view === "settings" ? "Settings" : "Updates"} subtitle="Current production configuration." />
            <div className="rounded-md border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <h2 className="text-lg font-semibold">Configuration</h2>
              <div className="mt-4 space-y-3 text-sm">
                <VaultLine label="Network" value={readiness?.chain.network || TRUTHBOX_CHAIN_NAME} />
                <VaultLine
                  label="Contract"
                  value={
                    readiness?.chain.contractAddress
                      ? shortAddress(readiness.chain.contractAddress)
                      : TRUTHBOX_CONTRACT_ADDRESS
                        ? shortAddress(TRUTHBOX_CONTRACT_ADDRESS)
                        : "Not configured"
                  }
                />
                <VaultLine label="Wallet" value={shortAddress(chain.account)} />
                <VaultLine label="AI" value={aiModel === "auto" ? "Auto" : aiModel} />
                <VaultLine label="Indexed posts" value={feedTotal.toString()} />
                <VaultLine
                  label="Storage"
                  value={
                    readiness
                      ? `${readiness.storage.provider}${readiness.storage.durable ? " durable" : " needs durable env"}`
                      : storageMessage || "Checking provider"
                  }
                />
              </div>
              <h2 className="mt-6 text-lg font-semibold">Production monitor</h2>
              <div className="mt-4 grid gap-2 text-sm">
                {readinessChecks.map((check) => (
                  <div key={check.key} className="flex items-center justify-between gap-3 rounded-md bg-slate-50 px-3 py-2 dark:bg-slate-950">
                    <span className="min-w-0">
                      <span className="block font-medium">{check.label}</span>
                      <span className="block truncate text-xs text-slate-500">{check.detail}</span>
                    </span>
                    <Badge className={check.ready ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}>
                      {check.ready ? "Ready" : "Needs env"}
                    </Badge>
                  </div>
                ))}
              </div>
            </div>
          </main>
        )}
      </div>
    </TooltipProvider>
  )

  function renderSidePanel() {
    return (
      <>
        <div className="rounded-md border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">Chain status</h2>
            <Badge className={chain.connected ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}>
              {chain.connected ? "Wallet ready" : "Demo mode"}
            </Badge>
          </div>
          <div className="mt-4 space-y-3 text-sm">
            <VaultLine label="Network" value={TRUTHBOX_CHAIN_NAME} />
            <VaultLine label="Account" value={shortAddress(chain.account)} />
            <VaultLine label="Contract" value={TRUTHBOX_CONTRACT_ADDRESS ? shortAddress(TRUTHBOX_CONTRACT_ADDRESS) : "Pending deploy"} />
          </div>
          <p className="mt-4 text-sm text-slate-500">{chain.message}</p>
        </div>

        <div className="rounded-md border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <h2 className="font-semibold">Feature pages</h2>
          <div className="mt-3 grid gap-2">
            {[
              ["/dashboard", "Privacy dashboard", Gauge],
              ["/rooms", "Support rooms", Users],
              ["/ai", "AI companion", Bot],
              ["/vault", "Encrypted vault", LockKeyhole],
            ].map(([href, label, Icon]) => (
              <Link
                key={href as string}
                href={href as string}
                className="flex items-center justify-between rounded-md bg-slate-50 px-3 py-2 text-sm hover:bg-slate-100 dark:bg-slate-950 dark:hover:bg-slate-900"
              >
                <span className="flex items-center gap-2">
                  <Icon className="h-4 w-4 text-emerald-700" />
                  {label as string}
                </span>
                <span className="text-slate-400">Open</span>
              </Link>
            ))}
          </div>
        </div>
      </>
    )
  }
}

function PostCard({
  post,
  selected,
  commentDraft,
  onSelect,
  onSupport,
  onRelate,
  onRecordView,
  onBurn,
  onReport,
  onMute,
  onBlock,
  onCommentDraft,
  onAddComment,
}: {
  post: TruthBoxPost
  selected: boolean
  commentDraft: string
  onSelect: () => void
  onSupport: () => void
  onRelate: () => void
  onRecordView: () => void
  onBurn: () => void
  onReport: () => void
  onMute: () => void
  onBlock: () => void
  onCommentDraft: (value: string) => void
  onAddComment: () => void
}) {
  return (
    <article
      className={`rounded-md border bg-white p-4 shadow-sm transition hover:shadow-md dark:bg-slate-900 ${
        selected ? "border-slate-950 dark:border-white" : "border-slate-200 dark:border-slate-800"
      }`}
      onClick={onSelect}
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold">{post.alias}</span>
            <Badge variant="outline">{post.category}</Badge>
            <Badge className="bg-slate-100 text-slate-700 hover:bg-slate-100">{visibilityCopy[post.visibility]}</Badge>
            {post.status === "on-chain" && <Badge className="bg-emerald-100 text-emerald-800">on-chain</Badge>}
            {!!post.reports && <Badge className="bg-rose-100 text-rose-800">{post.reports} reports</Badge>}
          </div>
          <p className="mt-1 text-sm text-slate-500">
            {timeAgo(post.createdAt)} · {expiresLabel(post)}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className={`h-2.5 w-2.5 rounded-full ${moodColor(post.moodScore)}`} />
          <span className="text-sm text-slate-500">{post.moodSignal}</span>
        </div>
      </div>

      <p className="mt-4 whitespace-pre-wrap text-[15px] leading-7 text-slate-800 dark:text-slate-100">{post.content}</p>

      <div className="mt-4 rounded-md border border-slate-100 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950">
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
          <LockKeyhole className="h-3.5 w-3.5" />
          <span>{post.encryptedHash.slice(0, 22)}...</span>
          {post.txHash && <span>tx {post.txHash.slice(0, 14)}...</span>}
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button variant="outline" size="sm" onClick={(event) => { event.stopPropagation(); onSupport() }}>
          <HeartHandshake className="mr-2 h-4 w-4" />
          {post.supportedByViewer ? "Supported" : "Support"} {post.support}
        </Button>
        <Button variant="outline" size="sm" onClick={(event) => { event.stopPropagation(); onRelate() }}>
          <Flame className="mr-2 h-4 w-4" />
          {post.relatedByViewer ? "Related" : "Relate"} {post.relates}
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={(event) => {
            event.stopPropagation()
            onRecordView()
          }}
          disabled={!post.onChainId || Boolean(post.viewedByViewer)}
        >
          <Radio className="mr-2 h-4 w-4" />
          {post.viewedByViewer ? "Viewed" : "View"} {post.views}
        </Button>
        <Button variant="outline" size="sm" onClick={(event) => { event.stopPropagation(); onBurn() }} className="border-rose-200 text-rose-700 hover:bg-rose-50">
          <Trash2 className="mr-2 h-4 w-4" />
          Burn
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={(event) => {
            event.stopPropagation()
            onReport()
          }}
          className="border-amber-200 text-amber-700 hover:bg-amber-50"
        >
          <Flag className="mr-2 h-4 w-4" />
          {post.reported ? "Reported" : "Report"}
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={(event) => {
            event.stopPropagation()
            onMute()
          }}
        >
          <EyeOff className="mr-2 h-4 w-4" />
          Mute
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={(event) => {
            event.stopPropagation()
            onBlock()
          }}
        >
          <Ban className="mr-2 h-4 w-4" />
          Block
        </Button>
      </div>

      <div className="mt-4 border-t border-slate-100 pt-4 dark:border-slate-800">
        <div className="space-y-2">
          {post.comments.map((comment) => (
            <div key={comment.id} className="rounded-md bg-slate-50 p-3 text-sm dark:bg-slate-950">
              <p className="font-medium">{comment.alias}</p>
              <p className="mt-1 text-slate-700 dark:text-slate-200">{comment.content}</p>
            </div>
          ))}
        </div>
        <div className="mt-3 flex gap-2" onClick={(event) => event.stopPropagation()}>
          <Input
            value={commentDraft}
            onChange={(event) => onCommentDraft(event.target.value)}
            placeholder="Reply anonymously"
          />
          <Button aria-label={`Send reply to ${post.alias}`} onClick={onAddComment} variant="outline">
            <Send className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </article>
  )
}

function SectionHeading({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <div className="mb-5">
      <h1 className="text-3xl font-semibold text-slate-950 dark:text-white">{title}</h1>
      <p className="mt-2 text-slate-500">{subtitle}</p>
    </div>
  )
}

function Metric({
  label,
  value,
  icon: Icon,
  detail,
  tone = "emerald",
}: {
  label: string
  value: string
  icon: typeof ShieldCheck
  detail?: string
  tone?: "slate" | "emerald" | "cyan" | "violet"
}) {
  const toneClass = {
    slate: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200",
    emerald: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200",
    cyan: "bg-cyan-100 text-cyan-800 dark:bg-cyan-950 dark:text-cyan-200",
    violet: "bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-200",
  }[tone]

  return (
    <div className="rounded-md border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
      <div className={`flex h-9 w-9 items-center justify-center rounded-md ${toneClass}`}>
        <Icon className="h-5 w-5" />
      </div>
      <p className="mt-4 text-3xl font-semibold tracking-tight">{value}</p>
      <div className="mt-1 flex flex-wrap items-center gap-2 text-sm">
        <span className="text-slate-500">{label}</span>
        {detail && <span className="text-xs font-medium text-slate-400">{detail}</span>}
      </div>
    </div>
  )
}

function VaultLine({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-4 rounded-md bg-slate-50 px-3 py-2 dark:bg-slate-950">
      <span className="text-slate-500">{label}</span>
      <span className="truncate font-medium">{value}</span>
    </div>
  )
}
