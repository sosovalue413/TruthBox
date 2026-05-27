import { createPublicClient, http, isAddress, type Address } from "viem"
import {
  TRUTHBOX_CHAIN_ID,
  TRUTHBOX_CONTRACT_ADDRESS,
  TRUTHBOX_DEPLOY_BLOCK,
  truthBoxAbi,
  type TruthBoxComment,
  type TruthBoxPost,
} from "@/lib/truthbox"
import {
  selectTruthBoxChain,
  truthBoxArbitrumSepolia,
  truthBoxBaseSepolia,
  truthBoxSepolia,
} from "@/lib/truthbox-networks"

export const runtime = "nodejs"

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

type ChainCommentResult = readonly [string, `0x${string}`, Address, number | bigint]

const INDEX_BATCH_SIZE = 12
const MAX_INDEX_SCAN_IDS = 100
const MAX_INDEX_COMMENTS = 20
const MAX_SAFE_POST_COUNT = BigInt(Number.MAX_SAFE_INTEGER)
const CHAIN_CONTENT_PLACEHOLDER = "Encrypted confession stored on-chain. Open your vault or support room for the private text."

function json(data: unknown, init?: ResponseInit) {
  return Response.json(data, init)
}

function rpcUrl() {
  if (TRUTHBOX_CHAIN_ID === truthBoxArbitrumSepolia.id) {
    return process.env.ARBITRUM_SEPOLIA_RPC_URL || truthBoxArbitrumSepolia.rpcUrls.default.http[0]
  }
  if (TRUTHBOX_CHAIN_ID === truthBoxBaseSepolia.id) {
    return process.env.BASE_SEPOLIA_RPC_URL || truthBoxBaseSepolia.rpcUrls.default.http[0]
  }

  return process.env.SEPOLIA_RPC_URL || truthBoxSepolia.rpcUrls.default.http[0]
}

async function readOptional<T>(reader: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await reader()
  } catch {
    return fallback
  }
}

async function fetchComments(publicClient: any, address: Address, postId: bigint): Promise<TruthBoxComment[]> {
  const count = await readOptional(
    () =>
      publicClient.readContract({
        address,
        abi: truthBoxAbi,
        functionName: "commentCount",
        args: [postId],
      } as never) as Promise<bigint>,
    0n,
  )

  const total = Number(count)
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
      } satisfies TruthBoxComment
    }),
  )

  return comments.filter(Boolean) as TruthBoxComment[]
}

function storageProvider(payloadURI: string) {
  if (payloadURI.startsWith("ipfs://")) return "ipfs"
  if (payloadURI.includes("cloudinary.com")) return "cloudinary"
  if (payloadURI.startsWith("truthbox-local://") || payloadURI.startsWith("/api/storage/encrypted-payload")) {
    return "local-fallback"
  }
  return "chain-uri"
}

function postMatches(post: TruthBoxPost, query: string, category: string) {
  const categoryMatch = !category || category === "Trending Confessions" || post.category === category
  const queryMatch =
    !query ||
    post.content.toLowerCase().includes(query) ||
    post.alias.toLowerCase().includes(query) ||
    post.category.toLowerCase().includes(query) ||
    post.encryptedHash.toLowerCase().includes(query)

  return categoryMatch && queryMatch
}

async function hydratePost({
  publicClient,
  address,
  id,
  includeDestroyed,
  viewer,
}: {
  publicClient: any
  address: Address
  id: bigint
  includeDestroyed: boolean
  viewer: Address | null
}): Promise<TruthBoxPost | null> {
  const result = await readOptional(
    () =>
      publicClient.readContract({
        address,
        abi: truthBoxAbi,
        functionName: "getPost",
        args: [id],
      } as never) as Promise<ChainPostResult>,
    null,
  )
  if (!result) return null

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

  if (destroyed && !includeDestroyed) return null

  const owner = await readOptional(
    () =>
      publicClient.readContract({
        address,
        abi: truthBoxAbi,
        functionName: "ownerOf",
        args: [id],
      } as never) as Promise<Address>,
    undefined,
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
  const [supportedByViewer, relatedByViewer, reportedByViewer, viewedByViewer, supportAccessByViewer] = viewer
    ? await Promise.all([
        readOptional(
          () =>
            publicClient.readContract({
              address,
              abi: truthBoxAbi,
              functionName: "hasSupported",
              args: [id, viewer],
            } as never) as Promise<boolean>,
          false,
        ),
        readOptional(
          () =>
            publicClient.readContract({
              address,
              abi: truthBoxAbi,
              functionName: "hasRelated",
              args: [id, viewer],
            } as never) as Promise<boolean>,
          false,
        ),
        readOptional(
          () =>
            publicClient.readContract({
              address,
              abi: truthBoxAbi,
              functionName: "hasReported",
              args: [id, viewer],
            } as never) as Promise<boolean>,
          false,
        ),
        readOptional(
          () =>
            publicClient.readContract({
              address,
              abi: truthBoxAbi,
              functionName: "hasViewed",
              args: [id, viewer],
            } as never) as Promise<boolean>,
          false,
        ),
        readOptional(
          () =>
            publicClient.readContract({
              address,
              abi: truthBoxAbi,
              functionName: "hasSupportAccess",
              args: [id, viewer],
            } as never) as Promise<boolean>,
          false,
        ),
      ])
    : [false, false, false, false, false]
  const comments = await fetchComments(publicClient, address, id)
  const visibilityCode = Number(visibility)
  const onChainId = id.toString()
  const viewerIsOwner = Boolean(viewer && owner?.toLowerCase() === viewer.toLowerCase())
  const canReadPost = visibilityCode === 0 || viewerIsOwner || (visibilityCode === 1 && supportAccessByViewer)

  if (!canReadPost) return null

  return {
    id: `chain-${onChainId}`,
    alias: `ChainAnon #${onChainId}`,
    owner,
    content: visibilityCode === 0 && _preview ? _preview : CHAIN_CONTENT_PLACEHOLDER,
    encryptedPayload: payloadURI,
    encryptedHash: contentHash,
    category: postCategory || "On-chain Feed",
    visibility: visibilityCode === 1 ? "group" : visibilityCode === 2 ? "ai-only" : "public",
    createdAt: new Date(Number(createdAt) * 1000).toISOString(),
    expiresAt: Number(expiresAt) ? new Date(Number(expiresAt) * 1000).toISOString() : undefined,
    maxViews: Number(maxViews) || undefined,
    views: Number(views),
    support: Number(support),
    relates: Number(relates),
    moodScore: 50,
    moodSignal: "neutral",
    aiInsight: "This post was hydrated from indexed TruthBox contract events and chain reads.",
    safeMode: false,
    comments,
    onChainId,
    reports: Number(reports),
    reported: reportedByViewer,
    supportedByViewer,
    relatedByViewer,
    viewedByViewer,
    viewerAccount: viewer || undefined,
    storageProvider: storageProvider(payloadURI),
    status: "on-chain",
  } satisfies TruthBoxPost
}

export async function GET(request: Request) {
  if (!TRUTHBOX_CONTRACT_ADDRESS) {
    return json({ posts: [], total: 0, nextCursor: null })
  }

  const url = new URL(request.url)
  const requestedLimit = Number(url.searchParams.get("limit") || "20")
  const requestedCursor = Number(url.searchParams.get("cursor") || "0")
  const limit = Math.min(50, Math.max(1, Number.isFinite(requestedLimit) ? Math.floor(requestedLimit) : 20))
  const cursor = Math.max(0, Number.isFinite(requestedCursor) ? Math.floor(requestedCursor) : 0)
  const query = (url.searchParams.get("query") || "").trim().toLowerCase()
  const category = (url.searchParams.get("category") || "").trim()
  const includeDestroyed = url.searchParams.get("includeDestroyed") === "true"
  const rawViewer = url.searchParams.get("viewer")
  const viewer = rawViewer && isAddress(rawViewer) ? (rawViewer as Address) : null
  const address = TRUTHBOX_CONTRACT_ADDRESS as Address
  const chain = selectTruthBoxChain(TRUTHBOX_CHAIN_ID)
  const publicClient = createPublicClient({ chain, transport: http(rpcUrl()) })

  try {
    const fromBlock = process.env.TRUTHBOX_INDEX_FROM_BLOCK
      ? BigInt(process.env.TRUTHBOX_INDEX_FROM_BLOCK)
      : TRUTHBOX_DEPLOY_BLOCK
    const [postCount, createdLogs] = await Promise.all([
      publicClient.readContract({
        address,
        abi: truthBoxAbi,
        functionName: "postCount",
      } as never) as Promise<bigint>,
      readOptional(
        () =>
          publicClient.getContractEvents({
            address,
            abi: truthBoxAbi,
            eventName: "PostCreated",
            fromBlock,
            toBlock: "latest",
          } as never),
        [],
      ),
    ])

    const postCreatedLogs = createdLogs as Array<{ args?: { postId?: bigint; category?: string } }>
    const logIds = postCreatedLogs
      .map((log) => log.args?.postId)
      .filter((postId): postId is bigint => typeof postId === "bigint")
    const logCategories = new Map(
      postCreatedLogs
        .filter((log): log is { args: { postId: bigint; category?: string } } => typeof log.args?.postId === "bigint")
        .map((log) => [log.args.postId.toString(), log.args.category || ""]),
    )
    const hasLogIds = logIds.length > 0
    const sortedLogIds = hasLogIds ? logIds.sort((left, right) => (left > right ? -1 : left < right ? 1 : 0)) : []
    const canFilterCategoryFromLogs = Boolean(category && category !== "Trending Confessions" && logCategories.size)
    const ids = canFilterCategoryFromLogs
      ? sortedLogIds.filter((id) => logCategories.get(id.toString()) === category)
      : sortedLogIds
    const fallbackCount = Number(postCount > MAX_SAFE_POST_COUNT ? MAX_SAFE_POST_COUNT : postCount)
    const candidateCount = hasLogIds ? ids.length : fallbackCount
    const idAt = (index: number) => {
      if (hasLogIds) return ids[index]
      const id = postCount - 1n - BigInt(index)
      return id >= 0n ? id : undefined
    }

    const page: TruthBoxPost[] = []
    const needsFilteredScan = Boolean(query || (!canFilterCategoryFromLogs && category && category !== "Trending Confessions"))
    const scanBudget = needsFilteredScan ? Math.max(limit, Math.min(MAX_INDEX_SCAN_IDS, limit * 8)) : limit
    const scanEnd = Math.min(candidateCount, cursor + scanBudget)
    let scanCursor = Math.min(cursor, candidateCount)

    while (scanCursor < scanEnd && page.length < limit) {
      const batchEnd = Math.min(scanEnd, scanCursor + INDEX_BATCH_SIZE)
      const batchIds: bigint[] = []
      for (let index = scanCursor; index < batchEnd; index += 1) {
        const id = idAt(index)
        if (typeof id === "bigint") batchIds.push(id)
      }
      if (!batchIds.length) break
      const batch = await Promise.all(
        batchIds.map((id) => hydratePost({ publicClient, address, id, includeDestroyed, viewer })),
      )

      let processedInBatch = 0
      for (const post of batch) {
        processedInBatch += 1
        if (post && postMatches(post, query, category)) page.push(post)
        if (page.length >= limit) break
      }

      scanCursor += processedInBatch
    }

    const nextCursor = scanCursor < candidateCount ? String(scanCursor) : null
    const total = needsFilteredScan ? cursor + page.length + (nextCursor ? 1 : 0) : candidateCount

    return json({
      posts: page,
      total,
      nextCursor,
      fromBlock: fromBlock.toString(),
    })
  } catch (error) {
    return json(
      {
        error: error instanceof Error ? error.message : "TruthBox chain index failed",
        posts: [],
        total: 0,
        nextCursor: null,
      },
      { status: 502 },
    )
  }
}
