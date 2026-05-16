"use client"

import Link from "next/link"
import { useEffect, useMemo, useState } from "react"
import {
  AlertCircle,
  BadgeCheck,
  Bot,
  Brain,
  Flame,
  Gauge,
  HeartHandshake,
  KeyRound,
  LockKeyhole,
  MessageCircle,
  Radio,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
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
  hashForChain,
  loadTruthBoxState,
  randomId,
  resetTruthBoxState,
  saveTruthBoxState,
} from "@/lib/truthbox-store"
import {
  commentTruthBoxPost,
  connectTruthBoxWallet,
  destroyTruthBoxPost,
  fetchTruthBoxPostsFromChain,
  grantTruthBoxSupportAccess,
  publishTruthBoxPost,
  recordTruthBoxView,
  relateTruthBoxPost,
  supportTruthBoxPost,
} from "@/lib/truthbox-chain"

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

const navItems: { href: string; label: string; view: TruthBoxView; icon: typeof ShieldCheck }[] = [
  { href: "/", label: "Feed", view: "home", icon: Radio },
  { href: "/dashboard", label: "Dashboard", view: "dashboard", icon: Gauge },
  { href: "/rooms", label: "Rooms", view: "rooms", icon: Users },
  { href: "/ai", label: "AI", view: "ai", icon: Bot },
  { href: "/vault", label: "Vault", view: "vault", icon: LockKeyhole },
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

function moodColor(score: number) {
  if (score >= 80) return "bg-rose-500"
  if (score >= 60) return "bg-amber-500"
  if (score >= 35) return "bg-cyan-500"
  return "bg-emerald-500"
}

function mergeChainPosts(localPosts: TruthBoxPost[], chainPosts: TruthBoxPost[]) {
  const localByChainId = new Map(
    localPosts.flatMap((post) => (post.onChainId ? ([[post.onChainId, post]] as const) : [])),
  )
  const pendingPosts = localPosts.filter((post) => post.status === "pending")
  const mergedPosts = chainPosts.map((post) => {
    if (!post.onChainId) return post
    const localPost = localByChainId.get(post.onChainId)
    if (!localPost) return post

    return {
      ...post,
      id: localPost.id,
      content: localPost.content || post.content,
      encryptedPayload: localPost.encryptedPayload || post.encryptedPayload,
      encryptedHash: localPost.encryptedHash || post.encryptedHash,
      category: localPost.category || post.category,
      moodScore: localPost.moodScore || post.moodScore,
      moodSignal: localPost.moodSignal || post.moodSignal,
      aiInsight: localPost.aiInsight || post.aiInsight,
      safeMode: localPost.safeMode,
      comments: localPost.comments.length ? localPost.comments : post.comments,
      txHash: localPost.txHash,
    }
  })

  return [...pendingPosts, ...mergedPosts]
}

function syncChainRooms(existingRooms: SupportRoom[], posts: TruthBoxPost[], alias: string) {
  const existingByPostId = new Map(existingRooms.map((room) => [room.postId, room]))
  const chainRooms = posts
    .filter((post) => post.onChainId)
    .map((post) => {
      const existingRoom = existingByPostId.get(post.id)
      if (existingRoom) return existingRoom

      return {
        id: `room-${post.onChainId}`,
        postId: post.id,
        name: `Support room #${post.onChainId}`,
        mode: "trusted-circle",
        members: [alias, "Trusted address"],
        messages: [],
      } satisfies SupportRoom
    })

  return chainRooms
}

async function fetchAiInsight(content: string): Promise<AiInsight> {
  const response = await fetch("/api/ai/insight", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ content }),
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
  const [aiDraft, setAiDraft] = useState("")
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

  useEffect(() => {
    let mounted = true

    loadTruthBoxState().then(async (loaded) => {
      let hydratedState = loaded

      if (TRUTHBOX_CONTRACT_ADDRESS) {
        try {
          const chainPosts = await fetchTruthBoxPostsFromChain()
          const posts = mergeChainPosts(loaded.posts, chainPosts)
          hydratedState = {
            ...loaded,
            posts,
            rooms: syncChainRooms(loaded.rooms, posts, loaded.identity.alias),
          }
          saveTruthBoxState(hydratedState)
        } catch (error) {
          setChain((current) => ({
            ...current,
            message: error instanceof Error ? `Contract read failed: ${error.message}` : "Contract read failed.",
          }))
        }
      }

      if (!mounted) return
      setState(hydratedState)
      setSelectedPostId(hydratedState.posts[0]?.id || null)
    })

    return () => {
      mounted = false
    }
  }, [])

  const livePosts = useMemo(() => {
    const posts = state?.posts.filter(isPostAlive) || []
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
  }, [activeCategory, query, state?.posts])

  const selectedPost = state?.posts.find((post) => post.id === selectedPostId) || state?.posts[0]
  const selectedRoom = state?.rooms.find((room) => room.postId === selectedPost?.id) || state?.rooms[0]
  const onChainCount = state?.posts.filter((post) => post.status === "on-chain").length || 0
  const averageMood = state?.posts.length
    ? Math.round(state.posts.reduce((sum, post) => sum + post.moodScore, 0) / state.posts.length)
    : 0

  function persist(nextState: TruthBoxState) {
    setState(nextState)
    saveTruthBoxState(nextState)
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
      const insight = await fetchAiInsight(content)
      const encryptedPayload = await encryptForVault(state.identity.secret, content)
      const encryptedHash = await hashForChain(content)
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
        content: content.trim(),
        encryptedPayload,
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

    if (post.onChainId && chain.connected) {
      setComposerMessage("Sending support transaction...")
      try {
        const receipt = await supportTruthBoxPost(post.onChainId)
        persist({
          ...state,
          posts: state.posts.map((item) =>
            item.id === post.id
              ? { ...item, support: Number(receipt.support ?? BigInt(item.support + 1)), txHash: receipt.hash }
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

    if (post.onChainId && chain.connected) {
      setComposerMessage("Sending relate transaction...")
      try {
        const receipt = await relateTruthBoxPost(post.onChainId)
        persist({
          ...state,
          posts: state.posts.map((item) =>
            item.id === post.id
              ? { ...item, relates: Number(receipt.relates ?? BigInt(item.relates + 1)), txHash: receipt.hash }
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
    const encryptedPayload = await encryptForVault(state.identity.secret, draft)
    const commentHash = await hashForChain(draft)
    const nextComment = {
      id: randomId("comment"),
      alias: state.identity.alias,
      content: draft,
      encryptedPayload,
      createdAt: new Date().toISOString(),
    }

    if (post.onChainId && !chain.connected) {
      setComposerMessage("Connect your wallet before publishing this encrypted reply on-chain.")
      return
    }

    if (post.onChainId && chain.connected) {
      setComposerMessage("Publishing encrypted reply on-chain...")
      try {
        const receipt = await commentTruthBoxPost(post.onChainId, encryptedPayload, commentHash as `0x${string}`)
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
    try {
      const receipt = await recordTruthBoxView(post.onChainId)
      persist({
        ...state,
        posts: state.posts.map((item) =>
          item.id === post.id ? { ...item, views: Number(receipt.views ?? BigInt(item.views + 1)), txHash: receipt.hash } : item,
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

    setComposerMessage("Granting encrypted support-room access...")
    try {
      await grantTruthBoxSupportAccess(selectedPost.onChainId, supporterAddress.trim() as `0x${string}`)
      setComposerMessage("Support access granted on-chain.")
      setSupporterAddress("")
    } catch (error) {
      setComposerMessage(error instanceof Error ? error.message : "Access grant failed.")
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
    const encryptedPayload = await encryptForVault(state.identity.secret, roomDraft)
    let txHash: string | undefined

    if (sourcePost?.onChainId && chain.connected) {
      setComposerMessage("Anchoring support-room message on-chain...")
      try {
        const commentHash = await hashForChain(plainMessage)
        const receipt = await commentTruthBoxPost(sourcePost.onChainId, encryptedPayload, commentHash as `0x${string}`)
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
      encryptedPayload,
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
      const insight = await fetchAiInsight(userMessage.content)
      setLastAiInsight(insight)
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
      const chainPosts = await fetchTruthBoxPostsFromChain()
      const posts = mergeChainPosts(fresh.posts, chainPosts)
      fresh = { ...fresh, posts, rooms: syncChainRooms(fresh.rooms, posts, fresh.identity.alias) }
      saveTruthBoxState(fresh)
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
                        <p className="text-sm text-slate-500">{composerMessage || chain.message}</p>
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
                      onCommentDraft={(value) => setCommentDrafts((drafts) => ({ ...drafts, [post.id]: value }))}
                      onAddComment={() => addComment(post)}
                    />
                  ))}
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
            <SectionHeading title="Dashboard" subtitle="Private activity, encrypted state, and demo readiness." />
            <div className="grid gap-4 md:grid-cols-4">
              <Metric label="Confessions" value={state.posts.length.toString()} icon={MessageCircle} />
              <Metric label="On-chain" value={onChainCount.toString()} icon={BadgeCheck} />
              <Metric label="Avg mood risk" value={`${averageMood}%`} icon={Brain} />
              <Metric label="Support rooms" value={state.rooms.length.toString()} icon={Users} />
            </div>
            <div className="mt-6 grid gap-4 lg:grid-cols-[1fr_0.8fr]">
              <div className="rounded-md border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <h2 className="text-lg font-semibold">Privacy ledger</h2>
                <div className="mt-4 space-y-3">
                  {state.posts.slice(0, 5).map((post) => (
                    <div key={post.id} className="grid gap-3 rounded-md border border-slate-100 p-3 sm:grid-cols-[1fr_auto] dark:border-slate-800">
                      <div>
                        <p className="font-medium">{post.alias}</p>
                        <p className="mt-1 text-sm text-slate-500">{post.encryptedHash.slice(0, 18)}... encrypted payload stored</p>
                      </div>
                      <Badge className={post.status === "on-chain" ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}>
                        {post.status}
                      </Badge>
                    </div>
                  ))}
                </div>
              </div>
              <div className="rounded-md border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <h2 className="text-lg font-semibold">Live status</h2>
                <div className="mt-4 space-y-3 text-sm">
                  <VaultLine label="Network" value={TRUTHBOX_CHAIN_NAME} />
                  <VaultLine label="Contract" value={TRUTHBOX_CONTRACT_ADDRESS ? shortAddress(TRUTHBOX_CONTRACT_ADDRESS) : "Not configured"} />
                  <VaultLine label="Wallet" value={shortAddress(chain.account)} />
                  <VaultLine label="Posts loaded" value={state.posts.length.toString()} />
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
                  <Button onClick={() => sendRoomMessage(selectedRoom)} className="bg-slate-950 text-white">
                    <Send className="h-4 w-4" />
                  </Button>
                </div>
                <div className="mt-4 rounded-md border border-slate-100 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950">
                  <p className="text-sm font-medium">On-chain room access</p>
                  <p className="mt-1 text-sm text-slate-500">
                    Grant a therapist or trusted address permission to decrypt this post's encrypted identity and mood handles.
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
              </div>
            )}
          </main>
        )}

        {view === "ai" && (
          <main className="mx-auto grid max-w-6xl gap-5 px-4 py-6 lg:grid-cols-[minmax(0,1fr)_300px]">
            <section className="rounded-md border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between border-b border-slate-100 p-4 dark:border-slate-800">
                <div className="flex items-center gap-3">
                  <span className="flex h-10 w-10 items-center justify-center rounded-md bg-slate-950 text-white dark:bg-white dark:text-slate-950">
                    <Bot className="h-5 w-5" />
                  </span>
                  <div>
                    <h1 className="font-semibold">AI Companion</h1>
                    <p className="text-sm text-slate-500">{isAiThinking ? "Thinking..." : "Ready"}</p>
                  </div>
                </div>
                <Badge className={lastAiInsight?.safeMode ? "bg-rose-100 text-rose-800" : "bg-emerald-100 text-emerald-800"}>
                  {lastAiInsight?.safeMode ? "Safe mode" : "Private chat"}
                </Badge>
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
                        <Button variant="ghost" size="icon" onClick={() => burnPost(post)} className="text-rose-600 hover:bg-rose-50">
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
                <VaultLine label="Network" value={TRUTHBOX_CHAIN_NAME} />
                <VaultLine label="Contract" value={TRUTHBOX_CONTRACT_ADDRESS ? shortAddress(TRUTHBOX_CONTRACT_ADDRESS) : "Not configured"} />
                <VaultLine label="Wallet" value={shortAddress(chain.account)} />
                <VaultLine label="AI" value="Enabled" />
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
          Support {post.support}
        </Button>
        <Button variant="outline" size="sm" onClick={(event) => { event.stopPropagation(); onRelate() }}>
          <Flame className="mr-2 h-4 w-4" />
          Relate {post.relates}
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={(event) => {
            event.stopPropagation()
            onRecordView()
          }}
          disabled={!post.onChainId}
        >
          <Radio className="mr-2 h-4 w-4" />
          View {post.views}
        </Button>
        <Button variant="outline" size="sm" onClick={(event) => { event.stopPropagation(); onBurn() }} className="border-rose-200 text-rose-700 hover:bg-rose-50">
          <Trash2 className="mr-2 h-4 w-4" />
          Burn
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
          <Button onClick={onAddComment} variant="outline">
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

function Metric({ label, value, icon: Icon }: { label: string; value: string; icon: typeof ShieldCheck }) {
  return (
    <div className="rounded-md border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
      <Icon className="h-5 w-5 text-emerald-700" />
      <p className="mt-4 text-3xl font-semibold">{value}</p>
      <p className="mt-1 text-sm text-slate-500">{label}</p>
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
