import { expect } from "chai"
import hre from "hardhat"
import { Encryptable, FheTypes } from "@cofhe/sdk"

describe("TruthBox", function () {
  async function deployFixture() {
    const [owner, supporter, viewer] = await hre.ethers.getSigners()
    const client = await (hre as any).cofhe.createClientWithBatteries(owner)
    const TruthBox = await hre.ethers.getContractFactory("TruthBox")
    const truthBox = await TruthBox.deploy()
    await truthBox.waitForDeployment()

    return { truthBox, owner, supporter, viewer, client }
  }

  it("stores encrypted identity and mood handles for a confession", async function () {
    const { truthBox, client, owner } = await deployFixture()
    const [anonCode, moodScore] = await client
      .encryptInputs([Encryptable.uint32(8172n), Encryptable.uint32(74n)])
      .execute()

    await expect(
      truthBox.createPost(
        "vault://encrypted-confession",
        "I need help but want to stay anonymous.",
        "Mental Health",
        hre.ethers.id("confession-one"),
        anonCode,
        moodScore,
        0,
        0,
        100,
      ),
    )
      .to.emit(truthBox, "PostCreated")
      .withArgs(0, owner.address, hre.ethers.id("confession-one"), 0, "Mental Health")

    expect(await truthBox.postCount()).to.equal(1n)

    const post = await truthBox.getPost(0)
    expect(post.preview).to.equal("I need help but want to stay anonymous.")
    expect(post.category).to.equal("Mental Health")
    expect(post.maxViews).to.equal(100)

    const decryptedAlias = await client.decryptForView(post.anonHandle, FheTypes.Uint32).execute()
    const decryptedMood = await client.decryptForView(post.moodHandle, FheTypes.Uint32).execute()

    expect(decryptedAlias).to.equal(8172n)
    expect(decryptedMood).to.equal(74n)
  })

  it("tracks support, comments, and self-destruct view budget", async function () {
    const { truthBox, client, owner, supporter } = await deployFixture()
    const [anonCode, moodScore] = await client
      .encryptInputs([Encryptable.uint32(1111n), Encryptable.uint32(61n)])
      .execute()

    await truthBox.createPost(
      "vault://career-confession",
      "",
      "Career Struggles",
      hre.ethers.id("career-confession"),
      anonCode,
      moodScore,
      0,
      0,
      2,
    )

    await truthBox.connect(supporter).supportPost(0)
    await truthBox.connect(supporter).relateToPost(0)
    await truthBox.connect(supporter).addEncryptedComment(0, "vault://encrypted-comment", hre.ethers.id("comment"))

    let post = await truthBox.getPost(0)
    expect(post.support).to.equal(1)
    expect(post.relates).to.equal(1)
    expect(await truthBox.commentCount(0)).to.equal(1n)
    expect(await truthBox.hasSupported(0, supporter.address)).to.equal(true)
    expect(await truthBox.hasRelated(0, supporter.address)).to.equal(true)
    await expect(truthBox.connect(supporter).supportPost(0)).to.be.revertedWithCustomError(
      truthBox,
      "AlreadySupported",
    )
    await expect(truthBox.connect(supporter).relateToPost(0)).to.be.revertedWithCustomError(truthBox, "AlreadyRelated")

    await truthBox.recordView(0)
    expect(await truthBox.hasViewed(0, owner.address)).to.equal(true)
    await expect(truthBox.recordView(0)).to.be.revertedWithCustomError(truthBox, "AlreadyViewed")
    expect(await truthBox.isLive(0)).to.equal(true)

    await truthBox.connect(supporter).recordView(0)
    post = await truthBox.getPost(0)
    expect(post.destroyed).to.equal(true)
    expect(await truthBox.isLive(0)).to.equal(false)
    await expect(truthBox.connect(supporter).supportPost(0)).to.be.revertedWithCustomError(
      truthBox,
      "PostAlreadyDestroyed",
    )
  })

  it("rejects expired burn rules and expired posts", async function () {
    const { truthBox, client, supporter } = await deployFixture()
    const [anonCode, moodScore] = await client
      .encryptInputs([Encryptable.uint32(3333n), Encryptable.uint32(80n)])
      .execute()

    await expect(
      truthBox.createPost(
        "vault://expired",
        "",
        "Mental Health",
        hre.ethers.id("expired"),
        anonCode,
        moodScore,
        0,
        1,
        0,
      ),
    ).to.be.revertedWithCustomError(truthBox, "InvalidBurnRule")

    const latest = await hre.ethers.provider.getBlock("latest")
    const expiresAt = BigInt((latest?.timestamp || 0) + 2)
    await truthBox.createPost(
      "vault://short-lived",
      "",
      "Mental Health",
      hre.ethers.id("short-lived"),
      anonCode,
      moodScore,
      0,
      expiresAt,
      0,
    )

    await hre.network.provider.send("evm_increaseTime", [3])
    await hre.network.provider.send("evm_mine")
    expect(await truthBox.isLive(0)).to.equal(false)
    await expect(truthBox.connect(supporter).addEncryptedComment(0, "vault://late", hre.ethers.id("late"))).to.be
      .revertedWithCustomError(truthBox, "PostExpired")
  })

  it("lets the author grant encrypted handle access to a support address", async function () {
    const { truthBox, client, supporter } = await deployFixture()
    const [anonCode, moodScore] = await client
      .encryptInputs([Encryptable.uint32(2222n), Encryptable.uint32(43n)])
      .execute()

    await truthBox.createPost(
      "vault://support-room",
      "",
      "Mental Health",
      hre.ethers.id("support-room"),
      anonCode,
      moodScore,
      1,
      0,
      0,
    )

    await expect(truthBox.connect(supporter).addEncryptedComment(0, "vault://blocked", hre.ethers.id("blocked")))
      .to.be.revertedWithCustomError(truthBox, "PrivatePostAccessDenied")

    await expect(truthBox.grantSupportAccess(0, supporter.address))
      .to.emit(truthBox, "SupportAccessGranted")
      .withArgs(0, supporter.address)
    expect(await truthBox.hasSupportAccess(0, supporter.address)).to.equal(true)

    await expect(truthBox.connect(supporter).addEncryptedComment(0, "vault://allowed", hre.ethers.id("allowed")))
      .to.emit(truthBox, "CommentAdded")
      .withArgs(0, 0, hre.ethers.id("allowed"))
  })

  it("limits AI-only posts to the owner", async function () {
    const { truthBox, client, supporter } = await deployFixture()
    const [anonCode, moodScore] = await client
      .encryptInputs([Encryptable.uint32(5555n), Encryptable.uint32(91n)])
      .execute()

    await truthBox.createPost(
      "vault://ai-only",
      "",
      "Mental Health",
      hre.ethers.id("ai-only"),
      anonCode,
      moodScore,
      2,
      0,
      0,
    )

    await expect(truthBox.connect(supporter).supportPost(0)).to.be.revertedWithCustomError(
      truthBox,
      "PrivatePostAccessDenied",
    )
    await expect(truthBox.supportPost(0)).to.emit(truthBox, "PostSupported").withArgs(0, 1)
  })

  it("enforces URI size limits and one report per wallet", async function () {
    const { truthBox, client, supporter } = await deployFixture()
    const [anonCode, moodScore] = await client
      .encryptInputs([Encryptable.uint32(4444n), Encryptable.uint32(55n)])
      .execute()

    await expect(
      truthBox.createPost(
        "x".repeat(513),
        "",
        "Mental Health",
        hre.ethers.id("oversized"),
        anonCode,
        moodScore,
        0,
        0,
        0,
      ),
    ).to.be.revertedWithCustomError(truthBox, "PayloadTooLarge")

    await expect(
      truthBox.createPost(
        "ipfs://truthbox-preview-leak",
        "plaintext should not be accepted",
        "Mental Health",
        hre.ethers.id("preview-leak"),
        anonCode,
        moodScore,
        1,
        0,
        0,
      ),
    ).to.be.revertedWithCustomError(truthBox, "PreviewNotAllowed")

    await truthBox.createPost(
      "ipfs://truthbox-valid-payload",
      "",
      "Mental Health",
      hre.ethers.id("reportable"),
      anonCode,
      moodScore,
      0,
      0,
      0,
    )

    await expect(truthBox.connect(supporter).addEncryptedComment(0, "x".repeat(513), hre.ethers.id("large-comment")))
      .to.be.revertedWithCustomError(truthBox, "CommentTooLarge")

    await expect(truthBox.reportPost(0, "")).to.be.revertedWithCustomError(truthBox, "EmptyPayload")

    await expect(truthBox.connect(supporter).reportPost(0, "ipfs://truthbox-report"))
      .to.emit(truthBox, "PostReported")
      .withArgs(0, supporter.address, 1, "ipfs://truthbox-report")
    expect(await truthBox.reportCount(0)).to.equal(1)
    expect(await truthBox.hasReported(0, supporter.address)).to.equal(true)
    await expect(truthBox.connect(supporter).reportPost(0, "")).to.be.revertedWithCustomError(
      truthBox,
      "AlreadyReported",
    )
  })
})
