# TruthBox

TruthBox is an anonymous, encrypted confession and support app built with Next.js and a Fhenix CoFHE smart contract. It lets people post something sensitive without attaching their public identity, then receive support, relate signals, private replies, AI insight, and selective support-room access.

The core idea is simple: the public app feels like a safe anonymous social space, while the sensitive identity and mood signals are protected as encrypted on-chain state.

## What The App Does

- Creates a private local TruthBox identity with an anonymous alias and encrypted vault secret.
- Lets users publish anonymous confessions with category, visibility, and self-destruct rules.
- Encrypts the confession payload locally and stores the payload reference/hash on-chain.
- Encrypts identity and mood handles with CoFHE before publishing to the deployed contract.
- Tracks support, relate, view count, encrypted comments, and burn/destroy actions on-chain.
- Builds support rooms around on-chain posts so trusted people can be granted access.
- Provides an AI companion and safe-mode emotional insight through `/api/ai/insight`.
- Shows separate pages for feed, dashboard, support rooms, AI, vault, settings, and updates.

## How It Works

1. The browser creates a local anonymous identity and vault secret.
2. The user writes a confession and chooses visibility plus an optional burn rule.
3. The app generates AI mood analysis and encrypts the confession payload locally.
4. The app hashes the content for verification.
5. The wallet signs a transaction to `createPost` on the TruthBox contract.
6. The app asks the wallet to switch or add Sepolia before any write if the user is on the wrong chain.
7. CoFHE encrypts the anonymous identity code and mood score before they are stored.
8. The frontend hydrates indexed contract events through `/api/chain/index` and merges any local vault copy.
9. Support, relate, comments, views, burn actions, and support-access grants call the contract.

## On-Chain Contract Surface

The deployed `TruthBox.sol` contract supports:

- `createPost`
- `supportPost`
- `relateToPost`
- `recordView`
- `addEncryptedComment`
- `destroyPost`
- `grantSupportAccess`
- `reportPost`
- `getPost`
- `getComment`
- `commentCount`
- `ownerOf`
- `hasSupported`
- `hasRelated`
- `hasReported`
- `reportCount`
- `hasSupportAccess`
- `isLive`

On-chain state includes the encrypted identity handle, encrypted mood handle, payload URI, public-only preview, category, content hash, visibility, burn rules, counters, comments, ownership, support-access permissions, reaction guards, view guards, and abuse report counts.

## Current Production Status

- Production URL: `https://trustbox-theta.vercel.app`
- Network: Ethereum Sepolia
- Contract: `0xC450Fa383fAD02647F8Ca41873b8864fb09e3B49`
- Deployer: `0xB3A78E23993cc416DF79c8E954e427Ef15063b20`
- Deploy block: `10933833`
- Latest Wave 5 contract: public-only previews, private visibility guards, one view/reaction/report per wallet, abuse reports, support-access state, non-empty report URI enforcement, and string size limits.
- Latest smoke test post: `0`
- Smoke readback: `views/support/relates = 1/1/1`
- Latest smoke txs: create `0x885098011927f69b307c12c1d24fc908d606758d29190a7a20982a89e6db3b56`, support `0xe2568033168df1927cd7255c0e00ad4b1d60f75be0600372a0bb991ff65ed44a`, relate `0xe887813dfd5677053692e3eaf35a3a6e0a2bfe1a17a325695b68808be059964d`, comment `0x89f076f58a27a4d7ff7427520feaf8df4958207c8c0b19774174283efc4a358a`, view `0x0de867c982c177a7f14aa9cc6ab81e07828a8844c1055ada5e8f0d2ca3372940`, grant `0xbd8991dbe09df96c187866a7b98ba2c454da381d0ce2728ab6dd4fdfecee3b24`, report `0x5c3f24574757d3873a06d6e6ab770dd87e00ab0f3d359b33944e46bae5723079`
- Latest frontend cleanup: removed the marketing/status hero and numbered roadmap blocks from the visible app.
- Latest wallet fix: all write actions now run a Sepolia network switch/add guard before sending transactions.
- Latest AI fix: model allow-listing, per-hour rate controls, usage tracking, normalized responses, local fallback, loading/error states, quick prompts, and latest-signal states.

The final smoke test created a post, supported it, related to it, added an encrypted comment, recorded a view, granted support access, and read the counters back from Sepolia successfully.

## Environment

Create `.env.local` for the frontend:

```bash
NEXT_PUBLIC_TRUTHBOX_CONTRACT=0xC450Fa383fAD02647F8Ca41873b8864fb09e3B49
NEXT_PUBLIC_TRUTHBOX_CHAIN_ID=11155111
NEXT_PUBLIC_TRUTHBOX_CHAIN_NAME=Sepolia
NEXT_PUBLIC_TRUTHBOX_DEPLOY_BLOCK=10933833
OPENAI_API_KEY=sk-...
OPENAI_MODEL=gpt-4.1-mini
OPENAI_ALLOWED_MODELS=gpt-4.1-mini,gpt-4.1,gpt-4o-mini
AI_RATE_LIMIT_PER_HOUR=30
TRUTHBOX_STORAGE_PROVIDER=auto
TRUTHBOX_ALLOW_LOCAL_STORAGE_FALLBACK=false
PINATA_JWT=
PINATA_API_KEY=
PINATA_API_SECRET=
CLOUDINARY_CLOUD_NAME=
CLOUDINARY_API_KEY=
CLOUDINARY_API_SECRET=
CLOUDINARY_TRUTHBOX_FOLDER=truthbox/encrypted
TRUTHBOX_API_BASE_URL=http://127.0.0.1:3106
```

Create `.env` only for deployment scripts:

```bash
PRIVATE_KEY=0x...
SEPOLIA_RPC_URL=https://ethereum-sepolia-rpc.publicnode.com
ARBITRUM_SEPOLIA_RPC_URL=https://sepolia-rollup.arbitrum.io/rpc
BASE_SEPOLIA_RPC_URL=https://sepolia.base.org
```

Never commit `.env` files or private keys.

## Commands

```bash
corepack pnpm install
corepack pnpm dev
corepack pnpm check
corepack pnpm build
corepack pnpm typecheck
corepack pnpm chain:test
corepack pnpm e2e
corepack pnpm api:smoke
corepack pnpm chain:smoke:sepolia
corepack pnpm chain:deploy:sepolia
```

## Demo Flow

1. Open the feed and connect a Sepolia wallet.
2. Create an anonymous confession with a burn rule.
3. Confirm the wallet transaction.
4. Open the dashboard to see the on-chain post count and privacy ledger.
5. Open Rooms to grant a trusted address access.
6. Add support, relate, reply, view, report, grant access, and burn actions from the UI.
7. Open Vault to export/import the anonymous identity backup.
8. Open the AI page for model selection, quick prompts, and normalized mood/risk output.

## Wave 5 - Complete

- Added `/api/chain/index`, a lightweight event-backed indexer that reads `PostCreated` logs, hydrates posts, comments, owners, report counts, and viewer reaction state from Sepolia.
- Added historical encrypted comment replay through `commentCount` and `getComment`.
- Added `/api/storage/encrypted-payload` for encrypted payload URI storage with Pinata IPFS or Cloudinary raw upload. Production fails closed unless durable storage is configured.
- Added server-backed pagination, search, and category filtering for indexed chain posts.
- Added contract-level duplicate support/relate guards per wallet.
- Added abuse reporting on-chain plus local block/mute moderation controls.
- Added private room membership management with invite links, role labels, and encrypted local key shares.
- Added local vault export/import recovery.
- Added contract-level payload URI, preview, category, comment URI, and report URI limits.
- Added `/api/readiness` and a Settings production monitor for contract, RPC, durable storage, AI, wallet, and moderation readiness.
- Added OpenAI model selection, usage tracking, allow-listing, and per-hour AI rate controls.
- Added deterministic lint/type/build gates through `corepack pnpm check`.
- Refined the dashboard into a production command center with readiness checks, chain coverage, risk watch, and recent encrypted ledger state.

## Verification Log

- Hardhat tests: passing
- TypeScript app check: passing
- ESLint production gate: passing
- Next.js production build: passing
- Sepolia smoke: passing for deployed contract `0xC450Fa383fAD02647F8Ca41873b8864fb09e3B49`
- API/readiness smoke: `corepack pnpm api:smoke` checks Pinata auth, `/api/chain/index`, `/api/readiness`, `/api/storage/encrypted-payload`, and `/api/ai/insight`
- Wallet E2E: Chromium and mobile Chrome passing
- Production curl smoke: `/`, `/dashboard`, `/api/readiness`, `/api/chain/index`, `/api/ai/insight` all returning `200`
- Vercel production deployment: `https://trustbox-theta.vercel.app`
- Browser route check: `/`, `/dashboard`, `/rooms`, `/ai`, `/vault`, `/settings`
- Dashboard visual QA: desktop and mobile screenshots passing after readiness hydration
- Frontend cleanup check: removed hero status copy, transaction-flow panel, current-contract card, and numbered roadmap copy
