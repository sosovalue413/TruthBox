"use client"

import type { Chain } from "viem"
import {
  TRUTHBOX_CHAIN_ID,
  TRUTHBOX_CHAIN_NAME,
  TRUTHBOX_CONTRACT_ADDRESS,
  truthBoxAbi,
  type TruthBoxPost,
} from "@/lib/truthbox"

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

type ChainPostResult = readonly [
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

type TruthBoxParsedEvent = { args: Record<string, unknown> }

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

function selectTruthBoxChain(sepolia: Chain, arbitrumSepolia: Chain, baseSepolia: Chain) {
  return TRUTHBOX_CHAIN_ID === arbitrumSepolia.id ? arbitrumSepolia : TRUTHBOX_CHAIN_ID === baseSepolia.id ? baseSepolia : sepolia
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
  const [{ createWalletClient, custom }, { sepolia, arbitrumSepolia, baseSepolia }] = await Promise.all([
    import("viem"),
    import("viem/chains"),
  ])

  const chain = selectTruthBoxChain(sepolia, arbitrumSepolia, baseSepolia)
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
  const [{ createPublicClient, createWalletClient, custom, http, parseEventLogs }, { sepolia, arbitrumSepolia, baseSepolia }] =
    await Promise.all([import("viem"), import("viem/chains")])
  const chain = selectTruthBoxChain(sepolia, arbitrumSepolia, baseSepolia)
  await ensureTruthBoxNetwork(ethereum, chain)
  const publicClient = createPublicClient({ chain, transport: http() })
  const walletClient = createWalletClient({ chain, transport: custom(ethereum) })
  const [account] = await walletClient.requestAddresses()

  return { account, chain, parseEventLogs, publicClient, walletClient }
}

async function createTruthBoxPublicClient() {
  const [{ createPublicClient, http }, { sepolia, arbitrumSepolia, baseSepolia }] = await Promise.all([
    import("viem"),
    import("viem/chains"),
  ])
  const chain = selectTruthBoxChain(sepolia, arbitrumSepolia, baseSepolia)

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
    { sepolia, arbitrumSepolia, baseSepolia },
    { chains },
    { Encryptable },
  ] = await Promise.all([
    import("@cofhe/sdk/web"),
    import("viem/chains"),
    import("@cofhe/sdk/chains"),
    import("@cofhe/sdk"),
  ])

  const chain = selectTruthBoxChain(sepolia, arbitrumSepolia, baseSepolia)
  const supportedChain =
    TRUTHBOX_CHAIN_ID === arbitrumSepolia.id
      ? chains.arbSepolia
      : TRUTHBOX_CHAIN_ID === baseSepolia.id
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
      post.content.slice(0, 140),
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

export async function fetchTruthBoxPostsFromChain(limit = 30): Promise<TruthBoxPost[]> {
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
          preview,
          contentHash,
          visibility,
          createdAt,
          expiresAt,
          maxViews,
          views,
          support,
          relates,
          destroyed,
          anonHandle,
        ] = result

        if (destroyed) return null

        const visibilityCode = Number(visibility)
        const createdAtSeconds = Number(createdAt)
        const expiresAtSeconds = Number(expiresAt)
        const onChainId = id.toString()

        const post: TruthBoxPost = {
          id: `chain-${onChainId}`,
          alias: `${anonHandle.slice(0, 8)}...${anonHandle.slice(-4)}`,
          content: preview || "Encrypted confession stored on-chain.",
          encryptedPayload: payloadURI,
          encryptedHash: contentHash,
          category: "On-chain Feed",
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
          comments: [],
          onChainId,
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
