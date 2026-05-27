import { createPublicClient, http, type Address } from "viem"
import { TRUTHBOX_CHAIN_ID, TRUTHBOX_CHAIN_NAME, TRUTHBOX_CONTRACT_ADDRESS, TRUTHBOX_DEPLOY_BLOCK, truthBoxAbi } from "@/lib/truthbox"
import {
  selectTruthBoxChain,
  truthBoxArbitrumSepolia,
  truthBoxBaseSepolia,
  truthBoxSepolia,
} from "@/lib/truthbox-networks"

export const runtime = "nodejs"

type ReadinessCheck = {
  key: string
  label: string
  ready: boolean
  detail: string
}

function shortAddress(address?: string) {
  if (!address) return "Not configured"
  return `${address.slice(0, 6)}...${address.slice(-4)}`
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

function hasPinataCredentials() {
  return Boolean(process.env.PINATA_JWT || (process.env.PINATA_API_KEY && process.env.PINATA_API_SECRET))
}

function hasCloudinaryCredentials() {
  return Boolean(process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET)
}

function storageStatus() {
  const provider = (process.env.TRUTHBOX_STORAGE_PROVIDER || "auto").toLowerCase()
  const pinata = hasPinataCredentials()
  const cloudinary = hasCloudinaryCredentials()
  const durable =
    provider === "pinata" ? pinata : provider === "cloudinary" ? cloudinary : provider === "local" ? false : pinata || cloudinary

  return {
    provider,
    durable,
    localFallbackAllowed:
      process.env.TRUTHBOX_ALLOW_LOCAL_STORAGE_FALLBACK === "true" || process.env.NODE_ENV !== "production",
    configuredProviders: {
      pinata,
      cloudinary,
    },
  }
}

function withTimeout<T>(promise: Promise<T>, milliseconds: number) {
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => {
      setTimeout(() => reject(new Error("RPC readiness check timed out")), milliseconds)
    }),
  ])
}

export async function GET() {
  const chain = selectTruthBoxChain(TRUTHBOX_CHAIN_ID)
  const storage = storageStatus()
  const contractConfigured = Boolean(TRUTHBOX_CONTRACT_ADDRESS)
  let rpcResponding = false
  let postCount: string | null = null
  let rpcError: string | undefined

  if (TRUTHBOX_CONTRACT_ADDRESS) {
    try {
      const publicClient = createPublicClient({ chain, transport: http(rpcUrl()) })
      const count = await withTimeout(
        publicClient.readContract({
          address: TRUTHBOX_CONTRACT_ADDRESS as Address,
          abi: truthBoxAbi,
          functionName: "postCount",
        } as never) as Promise<bigint>,
        7000,
      )

      rpcResponding = true
      postCount = count.toString()
    } catch (error) {
      rpcError = error instanceof Error ? error.message : "RPC readiness check failed"
    }
  }

  const productionFailClosed = process.env.NODE_ENV !== "production" || !storage.localFallbackAllowed || storage.durable
  const checks: ReadinessCheck[] = [
    {
      key: "contract",
      label: "Contract configured",
      ready: contractConfigured,
      detail: shortAddress(TRUTHBOX_CONTRACT_ADDRESS),
    },
    {
      key: "rpc",
      label: "RPC index responding",
      ready: contractConfigured && rpcResponding,
      detail: rpcResponding ? `${postCount || "0"} posts indexed` : rpcError || "Contract RPC not checked",
    },
    {
      key: "storage",
      label: "Durable encrypted storage",
      ready: storage.durable,
      detail: storage.durable ? `Provider: ${storage.provider}` : "Configure Pinata or Cloudinary",
    },
    {
      key: "storage-fail-closed",
      label: "Production storage guard",
      ready: productionFailClosed,
      detail: storage.localFallbackAllowed ? "Local fallback allowed outside production" : "Local fallback disabled",
    },
    {
      key: "ai",
      label: "AI insight route",
      ready: Boolean(process.env.OPENAI_API_KEY),
      detail: process.env.OPENAI_API_KEY
        ? `OpenAI model: ${process.env.OPENAI_MODEL || "auto"}`
        : "Set OPENAI_API_KEY for production AI",
    },
  ]

  return Response.json({
    generatedAt: new Date().toISOString(),
    chain: {
      chainId: TRUTHBOX_CHAIN_ID,
      network: TRUTHBOX_CHAIN_NAME,
      contractAddress: TRUTHBOX_CONTRACT_ADDRESS,
      contractConfigured,
      deployBlock: TRUTHBOX_DEPLOY_BLOCK.toString(),
      rpcResponding,
      postCount,
      rpcError,
    },
    storage,
    ai: {
      configured: Boolean(process.env.OPENAI_API_KEY),
      model: process.env.OPENAI_MODEL || "auto",
    },
    checks,
  })
}
