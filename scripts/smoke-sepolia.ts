import "dotenv/config"
import { Encryptable } from "@cofhe/sdk"
import { chains } from "@cofhe/sdk/chains"
import { createCofheClient, createCofheConfig } from "@cofhe/sdk/node"
import { createPublicClient, createWalletClient, http, keccak256, parseAbi, parseEventLogs, toBytes } from "viem"
import { privateKeyToAccount } from "viem/accounts"
import { sepolia } from "viem/chains"

const abi = parseAbi([
  "function createPost(string payloadURI,string preview,bytes32 contentHash,(uint256 ctHash,uint8 securityZone,uint8 utype,bytes signature) anonCode,(uint256 ctHash,uint8 securityZone,uint8 utype,bytes signature) moodScore,uint8 visibility,uint64 expiresAt,uint32 maxViews) returns (uint256 postId)",
  "function supportPost(uint256 postId)",
  "function relateToPost(uint256 postId)",
  "function recordView(uint256 postId)",
  "function addEncryptedComment(uint256 postId,string encryptedComment,bytes32 commentHash) returns (uint256 commentId)",
  "function grantSupportAccess(uint256 postId,address supporter)",
  "function getPost(uint256 postId) view returns (string payloadURI,string preview,bytes32 contentHash,uint8 visibility,uint64 createdAt,uint64 expiresAt,uint32 maxViews,uint32 views,uint32 support,uint32 relates,bool destroyed,bytes32 anonHandle,bytes32 moodHandle)",
  "event PostCreated(uint256 indexed postId,address indexed owner,bytes32 indexed contentHash,uint8 visibility)",
  "event PostSupported(uint256 indexed postId,uint32 support)",
  "event PostRelated(uint256 indexed postId,uint32 relates)",
  "event PostViewed(uint256 indexed postId,uint32 views)",
  "event CommentAdded(uint256 indexed postId,uint256 indexed commentId,bytes32 contentHash)",
  "event SupportAccessGranted(uint256 indexed postId,address indexed supporter)",
])

async function main() {
  const privateKey = process.env.PRIVATE_KEY?.startsWith("0x")
    ? process.env.PRIVATE_KEY
    : `0x${process.env.PRIVATE_KEY || ""}`
  const contractAddress = (process.env.TRUTHBOX_CONTRACT ||
    process.env.NEXT_PUBLIC_TRUTHBOX_CONTRACT ||
    "0xE355878B2012eAB766164434a1F77fa7c01A86b7") as `0x${string}`
  const rpcUrl = process.env.SEPOLIA_RPC_URL || "https://ethereum-sepolia-rpc.publicnode.com"

  if (privateKey.length !== 66) {
    throw new Error("PRIVATE_KEY is required for Sepolia smoke test")
  }

  const account = privateKeyToAccount(privateKey as `0x${string}`)
  const publicClient = createPublicClient({ chain: sepolia, transport: http(rpcUrl) })
  const walletClient = createWalletClient({ account, chain: sepolia, transport: http(rpcUrl) })
  const cofheClient = createCofheClient(createCofheConfig({ supportedChains: [chains.sepolia] }))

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
      "TruthBox Sepolia smoke confession",
      contentHash,
      anonCode,
      moodScore,
      0,
      0n,
      3,
    ],
  })
  const createReceipt = await publicClient.waitForTransactionReceipt({ hash: createHash })
  const [created] = parseEventLogs({ abi, eventName: "PostCreated", logs: createReceipt.logs })
  const postId = created.args.postId

  const supportHash = await walletClient.writeContract({
    address: contractAddress,
    abi,
    functionName: "supportPost",
    args: [postId],
  })
  await publicClient.waitForTransactionReceipt({ hash: supportHash })

  const relateHash = await walletClient.writeContract({
    address: contractAddress,
    abi,
    functionName: "relateToPost",
    args: [postId],
  })
  await publicClient.waitForTransactionReceipt({ hash: relateHash })

  const commentHash = await walletClient.writeContract({
    address: contractAddress,
    abi,
    functionName: "addEncryptedComment",
    args: [postId, "ipfs://truthbox-smoke-encrypted-comment", keccak256(toBytes("truthbox-smoke-comment"))],
  })
  await publicClient.waitForTransactionReceipt({ hash: commentHash })

  const viewHash = await walletClient.writeContract({
    address: contractAddress,
    abi,
    functionName: "recordView",
    args: [postId],
  })
  await publicClient.waitForTransactionReceipt({ hash: viewHash })

  const grantHash = await walletClient.writeContract({
    address: contractAddress,
    abi,
    functionName: "grantSupportAccess",
    args: [postId, account.address],
  })
  await publicClient.waitForTransactionReceipt({ hash: grantHash })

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
  console.log("views/support/relates", post[7], post[8], post[9])
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
