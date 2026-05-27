import hre from "hardhat"
import fs from "node:fs/promises"
import path from "node:path"

async function main() {
  const [deployer] = await hre.ethers.getSigners()
  const TruthBox = await hre.ethers.getContractFactory("TruthBox")
  const truthBox = await TruthBox.deploy()

  await truthBox.waitForDeployment()
  const deploymentTx = truthBox.deploymentTransaction()
  const receipt = deploymentTx ? await deploymentTx.wait() : null
  const address = await truthBox.getAddress()
  const network = await hre.ethers.provider.getNetwork()
  const deployment = {
    network: hre.network.name,
    chainId: Number(network.chainId),
    contract: address,
    deployer: deployer.address,
    deployedAt: new Date().toISOString(),
    blockNumber: receipt?.blockNumber ?? null,
    txHash: deploymentTx?.hash ?? null,
  }
  const outputPath = path.join(process.cwd(), "deployments", `${hre.network.name}.json`)
  await fs.mkdir(path.dirname(outputPath), { recursive: true })
  await fs.writeFile(outputPath, `${JSON.stringify(deployment, null, 2)}\n`)

  console.log("TruthBox deployed")
  console.log("network", deployment.network)
  console.log("chainId", deployment.chainId)
  console.log("deployer", deployment.deployer)
  console.log("contract", deployment.contract)
  console.log("blockNumber", deployment.blockNumber)
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
