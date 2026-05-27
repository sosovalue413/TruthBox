"use client"

import type { Chain } from "viem"
import {
  TRUTHBOX_CHAIN_ID,
  TRUTHBOX_CHAIN_NAME,
  TRUTHBOX_CONTRACT_ADDRESS,
  truthBoxAbi,
  type TruthBoxPost,
} from "@/lib/truthbox"
import {
  selectTruthBoxChain,
  truthBoxArbitrumSepolia,
  truthBoxBaseSepolia,
} from "@/lib/truthbox-networks"

type ChainConnection = {
  account: `0x${string}`
  chainId: number
  connected: boolean
  contractAddress?: `0x${string}`
}

type TruthBoxEventName =
  | "PostCreated"
  | "PostSupported"
  | "PostRelated"
  | "PostViewed"
  | "PostDestroyed"
  | "CommentAdded"
  | "SupportAccessGranted"
  | "PostReported"

type ChainPostResult = readonly [
  string,
  string,
  string,
  `0x${string}`,
  number | bigint,
  number | bigint,
  number | bigint,
  number | bigint,
  number | bigint,
  number | bigint,
  number | bigint,
  boolean,
  `0x${string}`,
  `0x${string}`,
]

type ChainCommentResult = readonly [string, `0x${string}`, `0x${string}`, number | bigint]

type TruthBoxParsedEvent = { args: Record<string, unknown> }

export type TruthBoxIndexResult = {
  posts: TruthBoxPost[]
  total: number
  nextCursor: string | null
}

const MAX_INDEX_COMMENTS = 20
const MAX_PREVIEW_BYTES = 280
const CHAIN_CONTENT_PLACEHOLDER = "Encrypted confession stored on-chain. Open your vault or support room for the private text."
const textEncoder = new TextEncoder()

function truncateUtf8Bytes(value: string, maxBytes: number) {
  const bytes = textEncoder.encode(value)
  if (bytes.length <= maxBytes) return value

  let output = ""
  let used = 0
  for (const char of value) {
    const size = textEncoder.encode(char).length
    if (used + size > maxBytes) break
    output += char
    used += size
  }

  return output
}

function previewForChain(post: TruthBoxPost) {
  return post.visibility === "public" ? truncateUtf8Bytes(post.content.trim(), MAX_PREVIEW_BYTES) : ""
}

type BrowserEthereum = {
  request: (args: { method: string; params?: unknown[] }) => Promise<unknown>
}

function assertBrowserWallet() {
  const ethereum = (window as typeof window & { ethereum?: unknown }).ethereum
  if (!ethereum) {
    throw new Error("Wallet extension not found. Install or enable a browser wallet to publish on-chain.")
  }

  return ethereum as BrowserEthereum
}

function toHexChainId(chainId: number) {
  return `0x${chainId.toString(16)}`
}

async function ensureTruthBoxNetwork(ethereum: BrowserEthereum, chain: Chain) {
  const targetChainId = toHexChainId(chain.id)
  const currentChainId = await ethereum.request({ method: "eth_chainId" })

  if (typeof currentChainId === "string" && currentChainId.toLowerCase() === targetChainId.toLowerCase()) {
    return
  }

  try {
    await ethereum.request({
      method: "wallet_switchEthereumChain",
      params: [{ chainId: targetChainId }],
    })
  } catch (error) {
    const code = typeof error === "object" && error !== null && "code" in error ? Number(error.code) : undefined

    if (code === 4902) {
      const rpcUrl = chain.rpcUrls.default.http[0] || chain.rpcUrls.public?.http[0]
      if (!rpcUrl) {
        throw new Error(`${chain.name} RPC URL is missing, so the wallet cannot add the network automatically.`)
      }

      await ethereum.request({
        method: "wallet_addEthereumChain",
        params: [
          {
            chainId: targetChainId,
            chainName: chain.name,
            nativeCurrency: chain.nativeCurrency,
            rpcUrls: [rpcUrl],
            blockExplorerUrls: chain.blockExplorers?.default?.url ? [chain.blockExplorers.default.url] : undefined,
          },
        ],
      })

      await ethereum.request({
        method: "wallet_switchEthereumChain",
        params: [{ chainId: targetChainId }],
      })
      return
    }

    if (code === 4001) {
      throw new Error(`Switch your wallet to ${TRUTHBOX_CHAIN_NAME} to use TruthBox on-chain actions.`)
    }

    throw error
  }
}

export async function connectTruthBoxWallet(): Promise<ChainConnection> {
  const ethereum = assertBrowserWallet()
  const { createWalletClient, custom } = await import("viem")

  const chain = selectTruthBoxChain(TRUTHBOX_CHAIN_ID)
  await ensureTruthBoxNetwork(ethereum, chain)
  const walletClient = createWalletClient({ chain, transport: custom(ethereum) })
  const [account] = await walletClient.requestAddresses()
  const chainId = await walletClient.getChainId()

  return {
    account,
    chainId,
    connected: true,
    contractAddress: TRUTHBOX_CONTRACT_ADDRESS,
  }
}

async function createTruthBoxClients() {
  if (!TRUTHBOX_CONTRACT_ADDRESS) {
    throw new Error("NEXT_PUBLIC_TRUTHBOX_CONTRACT is not configured.")
  }

  const ethereum = assertBrowserWallet()
  const { createPublicClient, createWalletClient, custom, http, parseEventLogs } = await import("viem")
  const chain = selectTruthBoxChain(TRUTHBOX_CHAIN_ID)
  await ensureTruthBoxNetwork(ethereum, chain)
  const publicClient = createPublicClient({ chain, transport: http() })
  const walletClient = createWalletClient({ chain, transport: custom(ethereum) })
  const [account] = await walletClient.requestAddresses()

  return { account, chain, parseEventLogs, publicClient, walletClient }
}

async function createTruthBoxPublicClient() {
  const { createPublicClient, http } = await import("viem")
  const chain = selectTruthBoxChain(TRUTHBOX_CHAIN_ID)

  return createPublicClient({ chain, transport: http() })
}

async function writeTruthBox(functionName: string, args: readonly unknown[], eventName?: TruthBoxEventName) {
  const { account, chain, parseEventLogs, publicClient, walletClient } = await createTruthBoxClients()
  const hash = await walletClient.writeContract({
    account,
    address: TRUTHBOX_CONTRACT_ADDRESS!,
    abi: truthBoxAbi,
    functionName,
    chain,
    args,
  } as never)

  const receipt = await publicClient.waitForTransactionReceipt({ hash })
  const events: TruthBoxParsedEvent[] = eventName
    ? (parseEventLogs({
        abi: truthBoxAbi,
        eventName,
        logs: receipt.logs,
      }) as TruthBoxParsedEvent[])
    : []

  return { hash, receipt, events }
}

export async function publishTruthBoxPost(post: TruthBoxPost, anonCode: number) {
  if (!TRUTHBOX_CONTRACT_ADDRESS) {
    throw new Error("NEXT_PUBLIC_TRUTHBOX_CONTRACT is not configured.")
  }
  const address = TRUTHBOX_CONTRACT_ADDRESS as `0x${string}`

  const [
    { createCofheConfig, createCofheClient },
    { chains },
    { Encryptable },
  ] = await Promise.all([
    import("@cofhe/sdk/web"),
    import("@cofhe/sdk/chains"),
    import("@cofhe/sdk"),
  ])

  const chain = selectTruthBoxChain(TRUTHBOX_CHAIN_ID)
  const supportedChain =
    TRUTHBOX_CHAIN_ID === truthBoxArbitrumSepolia.id
      ? chains.arbSepolia
      : TRUTHBOX_CHAIN_ID === truthBoxBaseSepolia.id
        ? chains.baseSepolia
        : chains.sepolia

  const { account, parseEventLogs, publicClient, walletClient } = await createTruthBoxClients()
  const config = createCofheConfig({ supportedChains: [supportedChain] })
  const cofheClient = createCofheClient(config)

  await cofheClient.connect(publicClient as never, walletClient as never)

  const [encryptedAlias, encryptedMood] = await cofheClient
    .encryptInputs([Encryptable.uint32(BigInt(anonCode)), Encryptable.uint32(BigInt(post.moodScore))])
    .execute()

  const expiresAt = post.expiresAt ? Math.floor(new Date(post.expiresAt).getTime() / 1000) : 0
  const maxViews = post.maxViews || 0

  const hash = await walletClient.writeContract({
    account,
    address,
    abi: truthBoxAbi,
    functionName: "createPost",
    chain,
    args: [
      post.encryptedPayload,
      previewForChain(post),
      post.category,
      post.encryptedHash as `0x${string}`,
      encryptedAlias,
      encryptedMood,
      post.visibility === "public" ? 0 : post.visibility === "group" ? 1 : 2,
      BigInt(expiresAt),
      maxViews,
    ],
  } as never)

  const receipt = await publicClient.waitForTransactionReceipt({ hash })
  const [created] = parseEventLogs({
    abi: truthBoxAbi,
    eventName: "PostCreated",
    logs: receipt.logs,
  })

  return {
    hash,
    blockNumber: receipt.blockNumber,
    network: TRUTHBOX_CHAIN_NAME,
    postId: created?.args.postId?.toString(),
  }
}

async function readOptional<T>(reader: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await reader()
  } catch {
    return fallback
  }
}

async function fetchTruthBoxCommentsFromChain(
  publicClient: Awaited<ReturnType<typeof createTruthBoxPublicClient>>,
  address: `0x${string}`,
  postId: bigint,
) {
  const commentTotal = await readOptional(
    () =>
      publicClient.readContract({
        address,
        abi: truthBoxAbi,
        functionName: "commentCount",
        args: [postId],
      } as never) as Promise<bigint>,
    0n,
  )
  const total = Number(commentTotal)
  const start = Math.max(0, total - MAX_INDEX_COMMENTS)
  const ids = Array.from({ length: total - start }, (_, index) => BigInt(start + index))
  const comments = await Promise.all(
    ids.map(async (commentId) => {
      const result = await readOptional(
        () =>
          publicClient.readContract({
            address,
            abi: truthBoxAbi,
            functionName: "getComment",
            args: [postId, commentId],
          } as never) as Promise<ChainCommentResult>,
        null,
      )
      if (!result) return null
      const [payloadURI, contentHash, author, createdAt] = result

      return {
        id: commentId.toString(),
        alias: `ChainReply #${commentId.toString()}`,
        author,
        content: `Encrypted reply anchored on-chain (${payloadURI.slice(0, 42)})`,
        encryptedPayload: payloadURI,
        contentHash,
        createdAt: new Date(Number(createdAt) * 1000).toISOString(),
      }
    }),
  )

  return comments.filter((comment): comment is NonNullable<(typeof comments)[number]> => Boolean(comment))
}

async function fetchTruthBoxPostsDirect(limit = 30, viewer?: `0x${string}`): Promise<TruthBoxPost[]> {
  if (!TRUTHBOX_CONTRACT_ADDRESS) return []

  const address = TRUTHBOX_CONTRACT_ADDRESS as `0x${string}`
  const publicClient = await createTruthBoxPublicClient()
  const count = (await publicClient.readContract({
    address,
    abi: truthBoxAbi,
    functionName: "postCount",
  } as never)) as bigint

  if (count === 0n) return []

  const start = count > BigInt(limit) ? count - BigInt(limit) : 0n
  const ids = Array.from({ length: Number(count - start) }, (_, index) => start + BigInt(index)).reverse()
  const posts: Array<TruthBoxPost | null> = await Promise.all(
    ids.map(async (id) => {
      try {
        const result = (await publicClient.readContract({
          address,
          abi: truthBoxAbi,
          functionName: "getPost",
          args: [id],
        } as never)) as ChainPostResult

        const [
          payloadURI,
          _preview,
          postCategory,
          contentHash,
          visibility,
          createdAt,
          expiresAt,
          maxViews,
          views,
          support,
          relates,
          destroyed,
        ] = result

        if (destroyed) return null

        const owner = await readOptional(
          () =>
            publicClient.readContract({
              address,
              abi: truthBoxAbi,
              functionName: "ownerOf",
              args: [id],
            } as never) as Promise<`0x${string}`>,
          undefined as `0x${string}` | undefined,
        )
        const reports = await readOptional(
          () =>
            publicClient.readContract({
              address,
              abi: truthBoxAbi,
              functionName: "reportCount",
              args: [id],
            } as never) as Promise<number>,
          0,
        )
        const comments = await fetchTruthBoxCommentsFromChain(publicClient, address, id)

        const visibilityCode = Number(visibility)
        const createdAtSeconds = Number(createdAt)
        const expiresAtSeconds = Number(expiresAt)
        const onChainId = id.toString()
        const supportAccess = viewer
          ? await readOptional(
              () =>
                publicClient.readContract({
                  address,
                  abi: truthBoxAbi,
                  functionName: "hasSupportAccess",
                  args: [id, viewer],
                } as never) as Promise<boolean>,
              false,
            )
          : false
        const canReadPrivate =
          visibilityCode === 0 ||
          Boolean(viewer && owner?.toLowerCase() === viewer.toLowerCase()) ||
          Boolean(visibilityCode === 1 && supportAccess)

        if (!canReadPrivate) return null

        const post: TruthBoxPost = {
          id: `chain-${onChainId}`,
          alias: `ChainAnon #${onChainId}`,
          owner,
          content: visibilityCode === 0 && _preview ? _preview : CHAIN_CONTENT_PLACEHOLDER,
          encryptedPayload: payloadURI,
          encryptedHash: contentHash,
          category: postCategory || "On-chain Feed",
          visibility: visibilityCode === 1 ? "group" : visibilityCode === 2 ? "ai-only" : "public",
          createdAt: new Date((createdAtSeconds || Math.floor(Date.now() / 1000)) * 1000).toISOString(),
          expiresAt: expiresAtSeconds ? new Date(expiresAtSeconds * 1000).toISOString() : undefined,
          maxViews: Number(maxViews) || undefined,
          views: Number(views),
          support: Number(support),
          relates: Number(relates),
          moodScore: 50,
          moodSignal: "neutral",
          aiInsight: "This post was loaded from the deployed TruthBox contract.",
          safeMode: false,
          comments,
          onChainId,
          reports: Number(reports),
          storageProvider: payloadURI.startsWith("ipfs://")
            ? "ipfs"
            : payloadURI.includes("cloudinary.com")
              ? "cloudinary"
              : payloadURI.startsWith("truthbox-local://") || payloadURI.startsWith("/api/storage/encrypted-payload")
                ? "local-fallback"
                : "chain-uri",
          status: "on-chain",
        }

        return post
      } catch {
        return null
      }
    }),
  )

  return posts.filter((post): post is TruthBoxPost => Boolean(post))
}

export async function fetchTruthBoxIndex({
  limit = 30,
  cursor,
  query,
  category,
  viewer,
}: {
  limit?: number
  cursor?: string | null
  query?: string
  category?: string
  viewer?: `0x${string}`
} = {}): Promise<TruthBoxIndexResult> {
  if (!TRUTHBOX_CONTRACT_ADDRESS) return { posts: [], total: 0, nextCursor: null }

  const params = new URLSearchParams()
  params.set("limit", String(limit))
  if (cursor) params.set("cursor", cursor)
  if (query?.trim()) params.set("query", query.trim())
  if (category?.trim()) params.set("category", category.trim())
  if (viewer) params.set("viewer", viewer)

  try {
    const response = await fetch(`/api/chain/index?${params.toString()}`, { cache: "no-store" })
    const result = (await response.json()) as TruthBoxIndexResult & { error?: string }
    if (!response.ok) throw new Error(result.error || "TruthBox index failed")

    return {
      posts: result.posts || [],
      total: Number(result.total || 0),
      nextCursor: result.nextCursor || null,
    }
  } catch {
    const posts = await fetchTruthBoxPostsDirect(limit, viewer)
    const normalizedQuery = query?.trim().toLowerCase()
    const filtered = posts.filter((post) => {
      const categoryMatch = !category || category === "Trending Confessions" || post.category === category
      const queryMatch =
        !normalizedQuery ||
        post.content.toLowerCase().includes(normalizedQuery) ||
        post.alias.toLowerCase().includes(normalizedQuery) ||
        post.category.toLowerCase().includes(normalizedQuery) ||
        post.encryptedHash.toLowerCase().includes(normalizedQuery)

      return categoryMatch && queryMatch
    })

    return { posts: filtered, total: filtered.length, nextCursor: null }
  }
}

export async function fetchTruthBoxPostsFromChain(limit = 30): Promise<TruthBoxPost[]> {
  return (await fetchTruthBoxIndex({ limit })).posts
}

export async function supportTruthBoxPost(onChainId: string) {
  const { events, hash } = await writeTruthBox("supportPost", [BigInt(onChainId)], "PostSupported")
  return { hash, support: events[0]?.args.support as bigint | number | undefined }
}

export async function relateTruthBoxPost(onChainId: string) {
  const { events, hash } = await writeTruthBox("relateToPost", [BigInt(onChainId)], "PostRelated")
  return { hash, relates: events[0]?.args.relates as bigint | number | undefined }
}

export async function recordTruthBoxView(onChainId: string) {
  const { events, hash } = await writeTruthBox("recordView", [BigInt(onChainId)], "PostViewed")
  return { hash, views: events[0]?.args.views as bigint | number | undefined }
}

export async function destroyTruthBoxPost(onChainId: string) {
  const { hash } = await writeTruthBox("destroyPost", [BigInt(onChainId)], "PostDestroyed")
  return { hash }
}

export async function commentTruthBoxPost(onChainId: string, encryptedComment: string, commentHash: `0x${string}`) {
  const { events, hash } = await writeTruthBox(
    "addEncryptedComment",
    [BigInt(onChainId), encryptedComment, commentHash],
    "CommentAdded",
  )

  const commentId = events[0]?.args.commentId as bigint | number | string | undefined
  return { hash, commentId: commentId?.toString() }
}

export async function grantTruthBoxSupportAccess(onChainId: string, supporter: `0x${string}`) {
  const { hash } = await writeTruthBox("grantSupportAccess", [BigInt(onChainId), supporter], "SupportAccessGranted")
  return { hash }
}

export async function reportTruthBoxPost(onChainId: string, reasonURI: string) {
  const { events, hash } = await writeTruthBox("reportPost", [BigInt(onChainId), reasonURI], "PostReported")
  return { hash, reports: events[0]?.args.reports as bigint | number | undefined }
}
