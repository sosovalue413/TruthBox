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
8. The frontend hydrates recent posts from the contract and merges any local vault copy.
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
- `getPost`
- `getComment`
- `commentCount`
- `ownerOf`
- `isLive`

On-chain state includes the encrypted identity handle, encrypted mood handle, payload URI, preview, content hash, visibility, burn rules, counters, comments, ownership, and support-access permissions.

## Current Production Status

- Production URL: `https://trustbox-theta.vercel.app`
- Network: Ethereum Sepolia
- Contract: `0xE355878B2012eAB766164434a1F77fa7c01A86b7`
- Deployer: `0x573f08604704227A8b9A6551009Bd39C668Ff8F8`
- Latest smoke test post: `1`
- Smoke readback: `views/support/relates = 1/1/1`
- Latest frontend cleanup: removed the marketing/status hero and numbered roadmap blocks from the visible app.
- Latest wallet fix: all write actions now run a Sepolia network switch/add guard before sending transactions.
- Latest AI fix: OpenAI production env is configured, responses are normalized, and the AI page has loading, error, quick-prompt, and latest-signal states.

The final smoke test created a post, supported it, related to it, added an encrypted comment, recorded a view, granted support access, and read the counters back from Sepolia successfully.

## Environment

Create `.env.local` for the frontend:

```bash
NEXT_PUBLIC_TRUTHBOX_CONTRACT=0xE355878B2012eAB766164434a1F77fa7c01A86b7
NEXT_PUBLIC_TRUTHBOX_CHAIN_ID=11155111
NEXT_PUBLIC_TRUTHBOX_CHAIN_NAME=Sepolia
OPENAI_API_KEY=sk-...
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
corepack pnpm build
corepack pnpm exec tsc --noEmit
corepack pnpm hardhat test
corepack pnpm chain:smoke:sepolia
corepack pnpm hardhat run scripts/deploy.ts --network eth-sepolia
```

## Demo Flow

1. Open the feed and connect a Sepolia wallet.
2. Create an anonymous confession with a burn rule.
3. Confirm the wallet transaction.
4. Open the dashboard to see the on-chain post count and privacy ledger.
5. Open Rooms to grant a trusted address access.
6. Add support, relate, reply, view, and burn actions from the UI.
7. Open the AI page for the improved private chat, quick prompts, and normalized mood/risk output.

## Wave 5 - Missing Features And Next Build

These are the next issues and features found during the final app check:

- Add a real event indexer or lightweight backend so posts, comments, support counts, and room activity hydrate from events instead of reading only recent contract IDs in the browser.
- Hydrate encrypted comments from `commentCount` and `getComment`; today newly posted comments are shown locally, but full historical comment replay should come from chain data.
- Move encrypted payload storage to IPFS, Filecoin, or Cloudinary-backed encrypted assets; the contract should store durable payload URIs instead of large browser-generated payload strings.
- Add pagination, search, and category filtering backed by indexed chain data instead of local filtering over the last loaded posts.
- Prevent duplicate support/relate spam per wallet, or make repeated reactions an intentional weighted signal in the contract.
- Add abuse reporting, block/mute controls, rate limits, and stronger safe-mode crisis resources for sensitive posts.
- Add private room membership management with invite links, role labels, and encrypted key-sharing instead of a simple support address input.
- Add local vault recovery/export/import so anonymous identity secrets can survive browser resets without becoming custodial.
- Add full wallet-extension E2E tests for create, support, reply, grant access, burn, and wrong-network behavior.
- Add mobile visual QA snapshots for every page after deployment.
- Add contract-level size limits for payload URI/preview/comment strings to reduce gas surprises.
- Add a production monitoring checklist for Vercel status, RPC availability, failed wallet transactions, and AI fallback rate.
- Add optional OpenAI model selection, usage logging, and rate controls for the production AI route.

## Verification Log

- Hardhat tests: passing
- TypeScript app check: passing
- Next.js production build: passing
- Sepolia smoke: passing
- Vercel production deployment: ready
- Browser route check: `/`, `/dashboard`, `/rooms`, `/ai`, `/vault`, `/roadmap`
- Frontend cleanup check: removed hero status copy, transaction-flow panel, current-contract card, and numbered roadmap copy
