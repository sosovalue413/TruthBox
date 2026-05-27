export type StorageUploadKind = "post" | "comment" | "room-message" | "report"

export type StorageAuthMessageInput = {
  wallet: string
  kind: StorageUploadKind
  contentHash: string
  payloadDigest: string
  timestamp: number
}

export function buildStorageAuthMessage(input: StorageAuthMessageInput) {
  return [
    "TruthBox encrypted payload upload",
    `Wallet: ${input.wallet.toLowerCase()}`,
    `Kind: ${input.kind}`,
    `Content hash: ${input.contentHash.toLowerCase()}`,
    `Payload digest: ${input.payloadDigest.toLowerCase()}`,
    `Timestamp: ${input.timestamp}`,
  ].join("\n")
}
