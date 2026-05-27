import "dotenv/config"
import { Encryptable } from "@cofhe/sdk"
import { chains } from "@cofhe/sdk/chains"
import { createCofheClient, createCofheConfig } from "@cofhe/sdk/node"
import { createPublicClient, createWalletClient, http, keccak256, parseAbi, parseEventLogs, toBytes } from "viem"
import { privateKeyToAccount } from "viem/accounts"
import { sepolia } from "viem/chains"

const abi = parseAbi([
  "function createPost(string payloadURI,string preview,string category,bytes32 contentHash,(uint256 ctHash,uint8 securityZone,uint8 utype,bytes signature) anonCode,(uint256 ctHash,uint8 securityZone,uint8 utype,bytes signature) moodScore,uint8 visibility,uint64 expiresAt,uint32 maxViews) returns (uint256 postId)",
  "function supportPost(uint256 postId)",
  "function relateToPost(uint256 postId)",
  "function recordView(uint256 postId)",
  "function addEncryptedComment(uint256 postId,string encryptedComment,bytes32 commentHash) returns (uint256 commentId)",
  "function grantSupportAccess(uint256 postId,address supporter)",
  "function reportPost(uint256 postId,string reasonURI)",
  "function getPost(uint256 postId) view returns (string payloadURI,string preview,string category,bytes32 contentHash,uint8 visibility,uint64 createdAt,uint64 expiresAt,uint32 maxViews,uint32 views,uint32 support,uint32 relates,bool destroyed,bytes32 anonHandle,bytes32 moodHandle)",
  "event PostCreated(uint256 indexed postId,address indexed owner,bytes32 indexed contentHash,uint8 visibility,string category)",
  "event PostSupported(uint256 indexed postId,uint32 support)",
  "event PostRelated(uint256 indexed postId,uint32 relates)",
  "event PostViewed(uint256 indexed postId,uint32 views)",
  "event CommentAdded(uint256 indexed postId,uint256 indexed commentId,bytes32 contentHash)",
  "event SupportAccessGranted(uint256 indexed postId,address indexed supporter)",
  "event PostReported(uint256 indexed postId,address indexed reporter,uint32 reports,string reasonURI)",
])

async function main() {
  const privateKey = process.env.PRIVATE_KEY?.startsWith("0x")
    ? process.env.PRIVATE_KEY
    : `0x${process.env.PRIVATE_KEY || ""}`
  const contractAddress = (process.env.TRUTHBOX_CONTRACT ||
    process.env.NEXT_PUBLIC_TRUTHBOX_CONTRACT ||
    "0xC450Fa383fAD02647F8Ca41873b8864fb09e3B49") as `0x${string}`
  const rpcUrl = process.env.SEPOLIA_RPC_URL || "https://ethereum-sepolia-rpc.publicnode.com"

  if (privateKey.length !== 66) {
    throw new Error("PRIVATE_KEY is required for Sepolia smoke test")
  }

  const account = privateKeyToAccount(privateKey as `0x${string}`)
  const publicClient = createPublicClient({ chain: sepolia, transport: http(rpcUrl) })
  const walletClient = createWalletClient({ account, chain: sepolia, transport: http(rpcUrl) })
  const cofheClient = createCofheClient(createCofheConfig({ supportedChains: [chains.sepolia] }))
  let nextNonce = await publicClient.getTransactionCount({ address: account.address, blockTag: "pending" })

  async function writeTruthBox(functionName: string, args: readonly unknown[]) {
    const hash = await walletClient.writeContract({
      address: contractAddress,
      abi,
      functionName,
      args,
      nonce: nextNonce,
    } as never)
    nextNonce += 1
    await publicClient.waitForTransactionReceipt({ hash })

    return hash
  }

  await cofheClient.connect(publicClient, walletClient)
  const [anonCode, moodScore] = await cofheClient
    .encryptInputs([Encryptable.uint32(9126n), Encryptable.uint32(57n)])
    .execute()

  const contentHash = keccak256(toBytes(`truthbox-smoke-${Date.now()}`))
  const createHash = await walletClient.writeContract({
    address: contractAddress,
    abi,
    functionName: "createPost",
    args: [
      "ipfs://truthbox-smoke-encrypted-payload",
      "TruthBox public smoke confession",
      "Mental Health",
      contentHash,
      anonCode,
      moodScore,
      0,
      0n,
      3,
    ],
    nonce: nextNonce,
  } as never)
  nextNonce += 1
  const createReceipt = await publicClient.waitForTransactionReceipt({ hash: createHash })
  const [created] = parseEventLogs({ abi, eventName: "PostCreated", logs: createReceipt.logs })
  const postId = created.args.postId

  const supportHash = await writeTruthBox("supportPost", [postId])

  const relateHash = await writeTruthBox("relateToPost", [postId])

  const commentHash = await writeTruthBox("addEncryptedComment", [
    postId,
    "ipfs://truthbox-smoke-encrypted-comment",
    keccak256(toBytes("truthbox-smoke-comment")),
  ])

  const viewHash = await writeTruthBox("recordView", [postId])

  const grantHash = await writeTruthBox("grantSupportAccess", [postId, account.address])

  const reportHash = await writeTruthBox("reportPost", [postId, "ipfs://truthbox-smoke-report"])

  const post = await publicClient.readContract({
    address: contractAddress,
    abi,
    functionName: "getPost",
    args: [postId],
  })

  console.log("TruthBox Sepolia smoke passed")
  console.log("contract", contractAddress)
  console.log("postId", postId.toString())
  console.log("createTx", createHash)
  console.log("supportTx", supportHash)
  console.log("relateTx", relateHash)
  console.log("commentTx", commentHash)
  console.log("viewTx", viewHash)
  console.log("grantTx", grantHash)
  console.log("reportTx", reportHash)
  console.log("views/support/relates", post[8], post[9], post[10])
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
