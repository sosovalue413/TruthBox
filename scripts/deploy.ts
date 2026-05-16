import hre from "hardhat"

async function main() {
  const [deployer] = await hre.ethers.getSigners()
  const TruthBox = await hre.ethers.getContractFactory("TruthBox")
  const truthBox = await TruthBox.deploy()

  await truthBox.waitForDeployment()

  console.log("TruthBox deployed")
  console.log("network", hre.network.name)
  console.log("deployer", deployer.address)
  console.log("contract", await truthBox.getAddress())
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
