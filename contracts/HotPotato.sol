// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {FHE, euint8, ebool} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

/// @title Hot Potato: Cursed Bomb
/// @notice A confidential multiplayer pass-the-bomb game where the fuse length stays encrypted onchain.
contract HotPotato is ZamaEthereumConfig {
    enum RoomState {
        Waiting,
        Active,
        PendingCheck,
        Exploded
    }

    struct Room {
        uint256 id;
        address creator;
        uint256 stakePerTurn;
        uint256 pot;
        uint256 maxPlayers;
        address[] players;
        uint256 holderIndex;
        uint256 passCount;
        uint256 lastActionTime;
        RoomState state;
        euint8 encryptedFuse;
        ebool pendingExplosionCheck;
        address loser;
    }

    uint256 public nextRoomId = 1;
    uint256 public constant TURN_TIMEOUT = 5 minutes;

    mapping(uint256 => Room) private _rooms;
    mapping(uint256 => mapping(address => bool)) public hasJoined;
    mapping(address => string) public usernames;

    event UsernameSet(address indexed player, string username);
    event RoomCreated(uint256 indexed roomId, address indexed creator, uint256 stakePerTurn, uint256 maxPlayers);
    event PlayerJoined(uint256 indexed roomId, address indexed player);
    event BombPassed(uint256 indexed roomId, address indexed from, address indexed to, uint256 passCount, bytes32 checkHandle);
    event BombSurvived(uint256 indexed roomId, address indexed nextHolder, uint256 passCount);
    event BombExploded(uint256 indexed roomId, address indexed loser, uint256 potDistributed);

    error InvalidParams();
    error WrongState();
    error AlreadyJoined();
    error RoomFull();
    error NotEnoughPlayers();
    error NotHolder();
    error WrongStake();
    error TimeoutNotReached();
    error TransferFailed();

    /// @notice Allows any player to register a public display name visible to all players.
    function setUsername(string calldata name) external {
        bytes memory b = bytes(name);
        if (b.length == 0 || b.length > 20) revert InvalidParams();
        usernames[msg.sender] = name;
        emit UsernameSet(msg.sender, name);
    }

    /// @notice Creates a new Hot Potato room (2 to 10 players) with an encrypted random fuse.
    function createRoom(uint256 stakePerTurn, uint256 maxPlayers) external payable returns (uint256 roomId) {
        if (stakePerTurn == 0 || maxPlayers < 2 || maxPlayers > 10) revert InvalidParams();
        if (msg.value != stakePerTurn) revert WrongStake();

        roomId = nextRoomId++;
        Room storage room = _rooms[roomId];
        room.id = roomId;
        room.creator = msg.sender;
        room.stakePerTurn = stakePerTurn;
        room.pot = msg.value;
        room.maxPlayers = maxPlayers;
        room.players.push(msg.sender);
        room.state = RoomState.Waiting;
        room.lastActionTime = block.timestamp;

        // Generate encrypted fuse: 2..9 for small rooms, or maxPlayers..(maxPlayers+7) for larger rooms
        uint8 baseOffset = maxPlayers > 3 ? uint8(maxPlayers) : 2;
        euint8 randOffset = FHE.randEuint8(8);
        euint8 fuse = FHE.add(randOffset, baseOffset);
        FHE.allowThis(fuse);
        room.encryptedFuse = fuse;

        hasJoined[roomId][msg.sender] = true;

        emit RoomCreated(roomId, msg.sender, stakePerTurn, maxPlayers);
        emit PlayerJoined(roomId, msg.sender);
    }

    /// @notice Join an open room by matching the initial stake.
    function joinRoom(uint256 roomId) external payable {
        Room storage room = _rooms[roomId];
        if (room.id == 0 || room.state != RoomState.Waiting) revert WrongState();
        if (hasJoined[roomId][msg.sender]) revert AlreadyJoined();
        if (room.players.length >= room.maxPlayers) revert RoomFull();
        if (msg.value != room.stakePerTurn) revert WrongStake();

        room.players.push(msg.sender);
        room.pot += msg.value;
        hasJoined[roomId][msg.sender] = true;

        emit PlayerJoined(roomId, msg.sender);

        if (room.players.length == room.maxPlayers) {
            room.state = RoomState.Active;
            room.lastActionTime = block.timestamp;
        }
    }

    /// @notice Creator can start early once at least 2 players have joined.
    function startGame(uint256 roomId) external {
        Room storage room = _rooms[roomId];
        if (room.id == 0 || room.state != RoomState.Waiting) revert WrongState();
        if (room.players.length < 2) revert NotEnoughPlayers();

        room.state = RoomState.Active;
        room.lastActionTime = block.timestamp;
    }

    /// @notice Current bomb holder pays the turn stake, decrements the encrypted fuse, and passes the bomb.
    function passBomb(uint256 roomId) external payable {
        Room storage room = _rooms[roomId];
        if (room.id == 0 || room.state != RoomState.Active) revert WrongState();
        if (msg.sender != room.players[room.holderIndex]) revert NotHolder();
        if (msg.value != room.stakePerTurn) revert WrongStake();

        room.pot += msg.value;
        room.passCount += 1;
        room.lastActionTime = block.timestamp;

        ebool isZero = FHE.le(room.encryptedFuse, 1);
        euint8 decremented = FHE.sub(room.encryptedFuse, 1);
        euint8 nextFuse = FHE.select(isZero, FHE.asEuint8(0), decremented);
        FHE.allowThis(nextFuse);
        room.encryptedFuse = nextFuse;

        ebool exploded = FHE.eq(nextFuse, 0);
        FHE.allowThis(exploded);
        FHE.makePubliclyDecryptable(exploded);
        room.pendingExplosionCheck = exploded;
        room.state = RoomState.PendingCheck;

        uint256 nextIndex = (room.holderIndex + 1) % room.players.length;
        emit BombPassed(
            roomId,
            msg.sender,
            room.players[nextIndex],
            room.passCount,
            FHE.toBytes32(exploded)
        );
    }

    /// @notice Verifies the Zama KMS decryption proof for whether the bomb exploded on the last pass.
    function resolveTurn(
        uint256 roomId,
        bool isExploded,
        bytes calldata decryptionProof
    ) external {
        Room storage room = _rooms[roomId];
        if (room.id == 0 || room.state != RoomState.PendingCheck) revert WrongState();

        bytes32[] memory handles = new bytes32[](1);
        handles[0] = FHE.toBytes32(room.pendingExplosionCheck);

        bytes memory abiEncodedCleartexts = abi.encode(isExploded);
        FHE.checkSignatures(handles, abiEncodedCleartexts, decryptionProof);

        if (isExploded) {
            address loser = room.players[room.holderIndex];
            room.loser = loser;
            room.state = RoomState.Exploded;
            _distributePot(room, loser);
        } else {
            room.holderIndex = (room.holderIndex + 1) % room.players.length;
            room.state = RoomState.Active;
            room.lastActionTime = block.timestamp;
            emit BombSurvived(roomId, room.players[room.holderIndex], room.passCount);
        }
    }

    /// @notice Prevents griefing if a player stalls past TURN_TIMEOUT.
    function forceDetonate(uint256 roomId) external {
        Room storage room = _rooms[roomId];
        if (room.id == 0 || room.state != RoomState.Active) revert WrongState();
        if (block.timestamp < room.lastActionTime + TURN_TIMEOUT) revert TimeoutNotReached();

        address loser = room.players[room.holderIndex];
        room.loser = loser;
        room.state = RoomState.Exploded;
        _distributePot(room, loser);
    }

    function _distributePot(Room storage room, address loser) internal {
        uint256 totalPot = room.pot;
        room.pot = 0;

        uint256 survivorCount = room.players.length - 1;
        uint256 share = totalPot / survivorCount;
        uint256 remainder = totalPot % survivorCount;

        bool remainderPaid = false;
        for (uint256 i = 0; i < room.players.length; i++) {
            address player = room.players[i];
            if (player != loser) {
                uint256 payout = share;
                if (!remainderPaid && remainder > 0) {
                    payout += remainder;
                    remainderPaid = true;
                }
                (bool ok, ) = payable(player).call{value: payout}("");
                if (!ok) revert TransferFailed();
            }
        }

        emit BombExploded(room.id, loser, totalPot);
    }

    /// @notice Returns core numeric and status info for a room.
    function getRoomMeta(uint256 roomId)
        external
        view
        returns (
            uint256 id,
            uint256 stakePerTurn,
            uint256 pot,
            uint256 maxPlayers,
            uint256 passCount,
            uint256 lastActionTime,
            RoomState state
        )
    {
        Room storage room = _rooms[roomId];
        return (
            room.id,
            room.stakePerTurn,
            room.pot,
            room.maxPlayers,
            room.passCount,
            room.lastActionTime,
            room.state
        );
    }

    /// @notice Returns players, current holder, loser, and encrypted ciphertext handles for UI and Etherscan verification.
    function getRoomStateDetails(uint256 roomId)
        external
        view
        returns (
            address creator,
            address[] memory players,
            address currentHolder,
            address loser,
            bytes32 pendingCheckHandle,
            bytes32 encryptedFuseHandle
        )
    {
        Room storage room = _rooms[roomId];
        address holder = room.players.length > 0 ? room.players[room.holderIndex] : address(0);
        return (
            room.creator,
            room.players,
            holder,
            room.loser,
            FHE.toBytes32(room.pendingExplosionCheck),

FHE.toBytes32(room.encryptedFuse)
);
}
}
