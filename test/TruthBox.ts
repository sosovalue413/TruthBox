import { expect } from "chai"
import hre from "hardhat"
import { Encryptable, FheTypes } from "@cofhe/sdk"

describe("TruthBox", function () {
  async function deployFixture() {
    const [owner, supporter] = await hre.ethers.getSigners()
    const client = await (hre as any).cofhe.createClientWithBatteries(owner)
    const TruthBox = await hre.ethers.getContractFactory("TruthBox")
    const truthBox = await TruthBox.deploy()
    await truthBox.waitForDeployment()

    return { truthBox, owner, supporter, client }
  }

  it("stores encrypted identity and mood handles for a confession", async function () {
    const { truthBox, client, owner } = await deployFixture()
    const [anonCode, moodScore] = await client
      .encryptInputs([Encryptable.uint32(8172n), Encryptable.uint32(74n)])
      .execute()

    await expect(
      truthBox.createPost(
        "vault://encrypted-confession",
        "I feel lonely even around friends.",
        hre.ethers.id("confession-one"),
        anonCode,
        moodScore,
        0,
        0,
        100,
      ),
    )
      .to.emit(truthBox, "PostCreated")
      .withArgs(0, owner.address, hre.ethers.id("confession-one"), 0)

    expect(await truthBox.postCount()).to.equal(1n)

    const post = await truthBox.getPost(0)
    expect(post.preview).to.equal("I feel lonely even around friends.")
    expect(post.maxViews).to.equal(100)

    const decryptedAlias = await client.decryptForView(post.anonHandle, FheTypes.Uint32).execute()
    const decryptedMood = await client.decryptForView(post.moodHandle, FheTypes.Uint32).execute()

    expect(decryptedAlias).to.equal(8172n)
    expect(decryptedMood).to.equal(74n)
  })

  it("tracks support, comments, and self-destruct view budget", async function () {
    const { truthBox, client, supporter } = await deployFixture()
    const [anonCode, moodScore] = await client
      .encryptInputs([Encryptable.uint32(1111n), Encryptable.uint32(61n)])
      .execute()

    await truthBox.createPost(
      "vault://career-confession",
      "I want to quit my job.",
      hre.ethers.id("career-confession"),
      anonCode,
      moodScore,
      1,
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

    await truthBox.recordView(0)
    expect(await truthBox.isLive(0)).to.equal(true)

    await truthBox.recordView(0)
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
        "This should fail.",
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
      "This expires quickly.",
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
      "I need a therapist to see this.",
      hre.ethers.id("support-room"),
      anonCode,
      moodScore,
      1,
      0,
      0,
    )

    await expect(truthBox.grantSupportAccess(0, supporter.address))
      .to.emit(truthBox, "SupportAccessGranted")
      .withArgs(0, supporter.address)
  })
})
