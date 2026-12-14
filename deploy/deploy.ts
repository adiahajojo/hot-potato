import { DeployFunction } from "hardhat-deploy/types";
import { HardhatRuntimeEnvironment } from "hardhat/types";

const func: DeployFunction = async function (hre: HardhatRuntimeEnvironment) {
  const { deployer } = await hre.getNamedAccounts();
  const { deploy } = hre.deployments;

  const deployedHotPotato = await deploy("HotPotato", {
    from: deployer,
    log: true,
  });

  console.log(`HotPotato contract deployed at: `, deployedHotPotato.address);
};
export default func;
func.id = "deploy_hotPotato";
func.tags = ["HotPotato"];
