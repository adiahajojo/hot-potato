export const CONTRACT_ADDRESS = "0xDb725483bF4Ae5977b17ee69e4BfC80f552d7E34";
export const SEPOLIA_CHAIN_ID = 11155111;

export const HOT_POTATO_ABI = [
  "function nextRoomId() view returns (uint256)",
  "function TURN_TIMEOUT() view returns (uint256)",
  "function hasJoined(uint256, address) view returns (bool)",
  "function usernames(address) view returns (string)",
  "function setUsername(string name)",
  "function createRoom(uint256 stakePerTurn, uint256 maxPlayers) payable returns (uint256 roomId)",
  "function joinRoom(uint256 roomId) payable",
  "function startGame(uint256 roomId)",
  "function passBomb(uint256 roomId) payable",
  "function resolveTurn(uint256 roomId, bool isExploded, bytes decryptionProof)",
  "function forceDetonate(uint256 roomId)",
  "function getRoomMeta(uint256 roomId) view returns (uint256 id, uint256 stakePerTurn, uint256 pot, uint256 maxPlayers, uint256 passCount, uint256 lastActionTime, uint8 state)",
  "function getRoomStateDetails(uint256 roomId) view returns (address creator, address[] players, address currentHolder, address loser, bytes32 pendingCheckHandle, bytes32 encryptedFuseHandle)",
  "event BombExploded(uint256 indexed roomId, address indexed loser, uint256 potDistributed)"
];
