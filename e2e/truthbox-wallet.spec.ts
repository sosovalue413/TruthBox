import { expect, test, type Page } from "@playwright/test"

declare global {
  interface Window {
    __truthboxWalletRequests?: Array<{ method: string; params?: unknown[] }>
  }
}

const account = "0x1111111111111111111111111111111111111111"

async function waitForTruthBox(page: Page) {
  await expect(page.getByText("Opening encrypted vault")).toBeHidden({ timeout: 30_000 })
  await expect(page.getByRole("banner")).toBeVisible()
}

async function installMockWallet(page: Page) {
  await page.addInitScript(({ testAccount }) => {
    let chainId = "0x1"
    window.__truthboxWalletRequests = []
    Object.defineProperty(window, "ethereum", {
      configurable: true,
      value: {
        isMetaMask: true,
        request: async ({ method, params }: { method: string; params?: unknown[] }) => {
          window.__truthboxWalletRequests?.push({ method, params })

          if (method === "eth_chainId") return chainId
          if (method === "wallet_switchEthereumChain") {
            chainId = (params?.[0] as { chainId?: string } | undefined)?.chainId || chainId
            return null
          }
          if (method === "wallet_addEthereumChain") {
            chainId = (params?.[0] as { chainId?: string } | undefined)?.chainId || chainId
            return null
          }
          if (method === "eth_requestAccounts" || method === "eth_accounts") return [testAccount]

          return null
        },
      },
    })
  }, { testAccount: account })
}

async function mockChainIndex(page: Page) {
  await page.route("**/api/chain/index**", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        posts: [
          {
            id: "chain-0",
            alias: "ChainAnon #0",
            owner: account,
            content: "Mock encrypted confession loaded from the test chain index.",
            encryptedPayload: "ipfs://truthbox-e2e-post",
            encryptedHash: `0x${"1".repeat(64)}`,
            category: "Mental Health",
            visibility: "group",
            createdAt: new Date().toISOString(),
            views: 0,
            support: 0,
            relates: 0,
            moodScore: 50,
            moodSignal: "neutral",
            aiInsight: "Mock chain index response for stable E2E coverage.",
            safeMode: false,
            comments: [],
            onChainId: "0",
            reports: 0,
            storageProvider: "ipfs",
            status: "on-chain",
          },
        ],
        total: 1,
        nextCursor: null,
      }),
    })
  })
}

async function mockReadiness(page: Page) {
  await page.route("**/api/readiness", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        generatedAt: new Date().toISOString(),
        chain: {
          network: "Sepolia",
          contractAddress: "0x8621CE2E809686fF5AFB76723Cd38446b366ca79",
          rpcResponding: true,
          postCount: "1",
        },
        storage: {
          provider: "pinata",
          durable: true,
          localFallbackAllowed: false,
        },
        checks: [
          { key: "contract", label: "Contract configured", ready: true, detail: "0x8621...ca79" },
          { key: "rpc", label: "RPC index responding", ready: true, detail: "1 posts indexed" },
          { key: "storage", label: "Durable encrypted storage", ready: true, detail: "Provider: pinata" },
          { key: "storage-fail-closed", label: "Production storage guard", ready: true, detail: "Local fallback disabled" },
          { key: "ai", label: "AI insight route", ready: true, detail: "Local safe fallback active" },
        ],
      }),
    })
  })
}

test("wallet connect switches a wrong-chain wallet to Sepolia", async ({ page }) => {
  await installMockWallet(page)
  await mockChainIndex(page)
  await mockReadiness(page)
  await page.goto("/")
  await waitForTruthBox(page)

  await page.getByRole("button", { name: "Wallet" }).click()
  await expect(page.getByRole("button", { name: "0x1111...1111" })).toBeVisible()

  const requests = await page.evaluate(() => window.__truthboxWalletRequests || [])
  expect(requests.some((request) => request.method === "wallet_switchEthereumChain")).toBeTruthy()
  expect(JSON.stringify(requests)).toContain("0xaa36a7")
})

test("composer blocks on-chain publishing when no wallet extension is connected", async ({ page }) => {
  await mockChainIndex(page)
  await mockReadiness(page)
  await page.goto("/")
  await waitForTruthBox(page)

  await page.getByPlaceholder("Say the true thing. Your identity signal is encrypted before publishing.").fill(
    "This is an end-to-end wallet guard check.",
  )
  await page.getByRole("button", { name: "Publish" }).click()

  await expect(page.getByText("Connect your wallet first so this confession is written on-chain.")).toBeVisible()
})

test("vault recovery export and import controls are usable", async ({ page }) => {
  await mockChainIndex(page)
  await mockReadiness(page)
  await page.goto("/vault")
  await waitForTruthBox(page)

  await page.getByPlaceholder("Backup passphrase").fill("correct horse battery")
  await page.getByRole("button", { name: "Export" }).click()
  const backup = page.getByPlaceholder("Generated encrypted vault backup")
  await expect(backup).not.toHaveValue("")
  await page.getByPlaceholder("Paste an encrypted TruthBox vault backup to restore").fill(await backup.inputValue())
  await page.getByRole("button", { name: "Import backup" }).click()

  await expect(page.getByText("Encrypted vault restored locally.")).toBeVisible()
})

test("support room member roles and local encrypted key sharing can be managed", async ({ page }) => {
  await mockChainIndex(page)
  await mockReadiness(page)
  await page.goto("/rooms")
  await waitForTruthBox(page)

  await page.getByPlaceholder("wallet, email alias, or invite label").fill("listener@example.com")
  await page.locator("select").last().selectOption("trusted")
  await page.getByRole("button", { name: "Add" }).click()

  await expect(page.getByText("listener@example.com · trusted")).toBeVisible()
})

test("settings production monitor renders readiness API checks", async ({ page }) => {
  await mockChainIndex(page)
  await mockReadiness(page)
  await page.goto("/settings")
  await waitForTruthBox(page)

  await expect(page.getByText("Durable encrypted storage")).toBeVisible()
  await expect(page.getByText("Provider: pinata")).toBeVisible()
  await expect(page.getByText("Production storage guard")).toBeVisible()
})
