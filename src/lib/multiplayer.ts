import { doc, getDoc, setDoc, updateDoc, arrayUnion } from 'firebase/firestore';
import { db } from '../firebase';
import { GameRoom, Player, Card, Suit, createDeck, shuffleDeck, BidEntry, ChatMessage, HandHistoryItem, evaluateMarriage, SUIT_SYMBOLS } from '../types';

// Helper to generate a nice uppercase 6-letter room code
export function generateRoomId(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // Avoid ambiguous chars
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return code;
}

// Create a Room
export async function createMultiplayerRoom(
  creatorId: string,
  creatorName: string,
  creatorAvatar: string
): Promise<string> {
  const roomId = generateRoomId();
  const roomRef = doc(db, 'rooms', roomId);

  const creatorPlayer: Player = {
    id: creatorId,
    name: creatorName,
    avatar: creatorAvatar,
    ready: true,
    team: 'NS',
    seatIndex: 0,
    isBot: false,
  };

  const initialRoom: GameRoom = {
    roomId,
    createdAt: Date.now(),
    status: 'waiting',
    creatorId,
    players: [creatorPlayer],
    dealerIndex: 0,
    currentPlayerIndex: 1, // Bidding starts to dealer's left (0's left is 1)
    currentBid: 15, // Under bidding standard, min actual bid starts at 16
    highestBidderId: null,
    highestBidderIndex: null,
    trumpSuit: null,
    trumpRevealed: false,
    trumpRevealedBySeat: null,
    firstDealDone: false,
    secondDealDone: false,
    bids: [],
    consecutivePassCount: 0,
    biddingOrder: [],
    bidIndex: 0,
    hands: {},
    currentTrick: [],
    trickLeaderIndex: 0,
    tricksWon: { NS: 0, EW: 0 },
    cardPointsWon: { NS: 0, EW: 0 },
    lastTrickWinnerIndex: null,
    matchPoints: { NS: 0, EW: 0 },
    handHistory: [],
    isSingleHand: false,
    singleHandPlayerId: null,
    messages: [
      {
        id: 'system-init',
        senderId: 'system',
        senderName: 'System',
        text: `${creatorName} created the room! Invite friends to join using code: ${roomId}`,
        timestamp: Date.now(),
      },
    ],
  };

  await setDoc(roomRef, initialRoom);
  return roomId;
}

// Join a Room
export async function joinMultiplayerRoom(
  roomId: string,
  playerId: string,
  playerName: string,
  playerAvatar: string
): Promise<{ success: boolean; error?: string }> {
  const roomRef = doc(db, 'rooms', roomId.toUpperCase());
  const snap = await getDoc(roomRef);

  if (!snap.exists()) {
    return { success: false, error: 'Room not found! Check the room code and try again.' };
  }

  const room = snap.data() as GameRoom;

  if (room.status !== 'waiting') {
    return { success: false, error: 'Game has already started in this room!' };
  }

  if (room.players.length >= 4) {
    return { success: false, error: 'Room is already full! Maximum 4 players allowed.' };
  }

  if (room.players.some(p => p.id === playerId)) {
    return { success: true }; // Already joined
  }

  // Assign the next vacant seat index
  const usedSeats = room.players.map(p => p.seatIndex);
  let seatIndex = 0;
  for (let i = 0; i < 4; i++) {
    if (!usedSeats.includes(i)) {
      seatIndex = i;
      break;
    }
  }

  const newPlayer: Player = {
    id: playerId,
    name: playerName,
    avatar: playerAvatar,
    ready: false,
    team: seatIndex % 2 === 0 ? 'NS' : 'EW',
    seatIndex,
    isBot: false,
  };

  const updatedPlayers = [...room.players, newPlayer].sort((a, b) => a.seatIndex - b.seatIndex);

  const systemMessage: ChatMessage = {
    id: `join-${playerId}-${Date.now()}`,
    senderId: 'system',
    senderName: 'System',
    text: `${playerName} has joined the table.`,
    timestamp: Date.now(),
  };

  await updateDoc(roomRef, {
    players: updatedPlayers,
    messages: arrayUnion(systemMessage),
  });

  return { success: true };
}

// Send Chat Message
export async function sendRoomChatMessage(
  roomId: string,
  senderId: string,
  senderName: string,
  text: string
): Promise<void> {
  const roomRef = doc(db, 'rooms', roomId.toUpperCase());
  const newMessage: ChatMessage = {
    id: `${senderId}-${Date.now()}`,
    senderId,
    senderName,
    text,
    timestamp: Date.now(),
  };

  await updateDoc(roomRef, {
    messages: arrayUnion(newMessage),
  });
}

// Set Player Ready
export async function setPlayerReadyState(
  roomId: string,
  playerId: string,
  ready: boolean
): Promise<void> {
  const roomRef = doc(db, 'rooms', roomId.toUpperCase());
  const snap = await getDoc(roomRef);

  if (!snap.exists()) return;
  const room = snap.data() as GameRoom;

  const updatedPlayers = room.players.map(p => {
    if (p.id === playerId) {
      return { ...p, ready };
    }
    return p;
  });

  await updateDoc(roomRef, { players: updatedPlayers });
}

// Leave a Room
export async function leaveMultiplayerRoom(roomId: string, playerId: string, playerName: string): Promise<void> {
  const roomRef = doc(db, 'rooms', roomId.toUpperCase());
  const snap = await getDoc(roomRef);

  if (!snap.exists()) return;
  const room = snap.data() as GameRoom;

  const updatedPlayers = room.players.filter(p => p.id !== playerId);

  if (updatedPlayers.length === 0) {
    // Room is empty, let's keep or leave it
    return;
  }

  const systemMessage: ChatMessage = {
    id: `leave-${playerId}-${Date.now()}`,
    senderId: 'system',
    senderName: 'System',
    text: `${playerName} left the room.`,
    timestamp: Date.now(),
  };

  const isCreatorLeaving = room.creatorId === playerId;
  const newCreatorId = isCreatorLeaving ? updatedPlayers[0].id : room.creatorId;

  await updateDoc(roomRef, {
    players: updatedPlayers,
    creatorId: newCreatorId,
    messages: arrayUnion(systemMessage),
  });
}

// Start Game (Dealer and First Round Setup)
export async function startMultiplayerGame(roomId: string): Promise<void> {
  const roomRef = doc(db, 'rooms', roomId.toUpperCase());
  const snap = await getDoc(roomRef);

  if (!snap.exists()) return;
  const room = snap.data() as GameRoom;

  if (room.players.length < 2) {
    throw new Error('At least 2 real players are required to start the private table!');
  }

  // Pre-fill vacant seats with tricky Bots
  const players = [...room.players];
  const usedSeats = players.map(p => p.seatIndex);
  const botNames = ['Bot West 🤖', 'Bot North 🤖', 'Bot East 🤖', 'Bot South 🤖'];
  const botAvatars = ['🦁', '🐼', '🐯', '🦊'];

  for (let i = 0; i < 4; i++) {
    if (!usedSeats.includes(i)) {
      players.push({
        id: `bot_${i}`,
        name: botNames[i],
        avatar: botAvatars[i],
        ready: true,
        team: i % 2 === 0 ? 'NS' : 'EW',
        seatIndex: i,
        isBot: true,
      });
    }
  }

  // Sort players by seatIndex to maintain correct seating order
  players.sort((a, b) => a.seatIndex - b.seatIndex);

  // Shuffle and deal first 4 cards
  const deck = shuffleDeck(createDeck());
  const hands: { [playerId: string]: Card[] } = {};

  players.forEach((p, idx) => {
    // Deal 4 cards
    hands[p.id] = deck.slice(idx * 4, idx * 4 + 4);
  });

  // Keep remaining deck in hands map under 'deck_pool' so we can deal the second batch later
  const remainingDeck = deck.slice(16);
  hands['deck_pool'] = remainingDeck;

  // Bidding order starts from player to left of dealer.
  // Let's assume dealer is seat 0 (South) for the first hand.
  const dealerIndex = 0;
  const startPlayerIndex = (dealerIndex + 1) % 4;
  const biddingOrder = players.map(p => p.id);

  const systemMessage: ChatMessage = {
    id: `game-start-${Date.now()}`,
    senderId: 'system',
    senderName: 'System',
    text: 'Game started! First 4 cards dealt. Bidding round is now open!',
    timestamp: Date.now(),
  };

  await updateDoc(roomRef, {
    status: 'bidding',
    dealerIndex,
    currentPlayerIndex: startPlayerIndex,
    currentBid: 15,
    highestBidderId: null,
    highestBidderIndex: null,
    bids: [],
    consecutivePassCount: 0,
    biddingOrder,
    bidIndex: startPlayerIndex,
    hands,
    firstDealDone: true,
    secondDealDone: false,
    players,
    messages: arrayUnion(systemMessage),
  });
}

// Place a Bid in Multiplayer Game
export async function placeMultiplayerBid(
  roomId: string,
  playerId: string,
  bid: number | 'pass'
): Promise<void> {
  const roomRef = doc(db, 'rooms', roomId.toUpperCase());
  const snap = await getDoc(roomRef);

  if (!snap.exists()) return;
  const room = snap.data() as GameRoom;

  const player = room.players.find(p => p.id === playerId);
  if (!player) return;

  const newBids = [...room.bids, { playerId, playerName: player.name, bid }];

  let nextConsecutivePass = room.consecutivePassCount;
  let newCurrentBid = room.currentBid;
  let newHighestBidderId = room.highestBidderId;
  let newHighestBidderIndex = room.highestBidderIndex;

  if (bid === 'pass') {
    nextConsecutivePass++;
  } else {
    nextConsecutivePass = 0; // Reset consecutive passes
    newCurrentBid = bid;
    newHighestBidderId = playerId;
    newHighestBidderIndex = player.seatIndex;
  }

  // Decide next bidding index
  let nextBidIndex = (room.bidIndex + 1) % 4;

  // Count how many total players have passed
  const passedPlayerIds = new Set(
    newBids.filter(b => b.bid === 'pass').map(b => b.playerId)
  );

  // If 3 players passed, bidding ends
  const biddingEnded = passedPlayerIds.size === 3;

  const systemMessage: ChatMessage = {
    id: `bid-${playerId}-${Date.now()}`,
    senderId: 'system',
    senderName: 'System',
    text: `${player.name} ${bid === 'pass' ? 'passed' : `bid ${bid}`}`,
    timestamp: Date.now(),
  };

  if (biddingEnded) {
    // Retrieve pool from hands to deal remaining 4 cards
    const pool = room.hands['deck_pool'] || [];
    const updatedHands = { ...room.hands };

    room.players.forEach((p, idx) => {
      const currentHand = updatedHands[p.id] || [];
      const nextFour = pool.slice(idx * 4, idx * 4 + 4);
      updatedHands[p.id] = [...currentHand, ...nextFour];
    });
    delete updatedHands['deck_pool'];

    // If everyone passed and nobody bid: dealer is forced to bid 16
    if (!newHighestBidderId) {
      const dealer = room.players[room.dealerIndex];
      newHighestBidderId = dealer.id;
      newHighestBidderIndex = dealer.seatIndex;
      newCurrentBid = 16;

      const dealerMsg: ChatMessage = {
        id: `bid-forced-${Date.now()}`,
        senderId: 'system',
        senderName: 'System',
        text: `All players passed. Dealer ${dealer.name} is forced to bid 16.`,
        timestamp: Date.now(),
      };
      
      await updateDoc(roomRef, {
        status: 'trump_selection',
        currentBid: 16,
        highestBidderId: dealer.id,
        highestBidderIndex: dealer.seatIndex,
        bids: newBids,
        currentPlayerIndex: dealer.seatIndex, // Declarer chooses trump
        hands: updatedHands,
        secondDealDone: true,
        messages: arrayUnion(systemMessage, dealerMsg),
      });
    } else {
      const winnerName = room.players.find(p => p.id === newHighestBidderId)?.name || 'Declarer';
      const winMsg: ChatMessage = {
        id: `bid-won-${Date.now()}`,
        senderId: 'system',
        senderName: 'System',
        text: `Bidding ended. ${winnerName} won the bid with ${newCurrentBid}! Remaining 4 cards dealt.`,
        timestamp: Date.now(),
      };

      await updateDoc(roomRef, {
        status: 'trump_selection',
        currentBid: newCurrentBid,
        highestBidderId: newHighestBidderId,
        highestBidderIndex: newHighestBidderIndex,
        bids: newBids,
        currentPlayerIndex: newHighestBidderIndex!,
        hands: updatedHands,
        secondDealDone: true,
        messages: arrayUnion(systemMessage, winMsg),
      });
    }
  } else {
    // Skip already passed players for the next bidding turn
    while (passedPlayerIds.has(room.players[nextBidIndex].id)) {
      nextBidIndex = (nextBidIndex + 1) % 4;
    }

    await updateDoc(roomRef, {
      bids: newBids,
      consecutivePassCount: nextConsecutivePass,
      currentPlayerIndex: nextBidIndex,
      bidIndex: nextBidIndex,
      currentBid: newCurrentBid,
      highestBidderId: newHighestBidderId,
      highestBidderIndex: newHighestBidderIndex,
      messages: arrayUnion(systemMessage),
    });
  }
}

export async function doubleMultiplayer(roomId: string, team: 'NS' | 'EW'): Promise<void> {
  const roomRef = doc(db, 'rooms', roomId.toUpperCase());
  const systemMessage: ChatMessage = {
    id: `double-${Date.now()}`,
    senderId: 'system',
    senderName: 'System',
    text: `⚠️ Team ${team} has DOUBLED the bid! Points for this hand are now x2.`,
    timestamp: Date.now(),
  };
  await updateDoc(roomRef, {
    isDoubled: true,
    doubledByTeam: team,
    messages: arrayUnion(systemMessage),
  });
}

export async function redoubleMultiplayer(roomId: string): Promise<void> {
  const roomRef = doc(db, 'rooms', roomId.toUpperCase());
  const systemMessage: ChatMessage = {
    id: `redouble-${Date.now()}`,
    senderId: 'system',
    senderName: 'System',
    text: `🔥 Bidder's Team has REDOUBLED (4x)! Points for this hand are now x4.`,
    timestamp: Date.now(),
  };
  await updateDoc(roomRef, {
    isRedoubled: true,
    messages: arrayUnion(systemMessage),
  });
}

// Select Trump in Multiplayer Game (Cards already dealt at end of bidding)
export async function selectMultiplayerTrump(
  roomId: string,
  trumpSuit: Suit,
  isSingleHand: boolean = false,
  singleHandPlayerId: string | null = null
): Promise<void> {
  const roomRef = doc(db, 'rooms', roomId.toUpperCase());
  const snap = await getDoc(roomRef);

  if (!snap.exists()) return;
  const room = snap.data() as GameRoom;

  const declarerName = room.players.find(p => p.id === room.highestBidderId)?.name || 'Declarer';
  const announcementText = isSingleHand
    ? `👑 ${declarerName} has selected the Trump Suit and declared a SINGLE HAND (SOLO) Challenge! They must win all 8 tricks alone without their partner playing.`
    : `${declarerName} has secretly chosen the Trump Suit. Game on!`;

  const systemMessage: ChatMessage = {
    id: `trump-selected-${Date.now()}`,
    senderId: 'system',
    senderName: 'System',
    text: announcementText,
    timestamp: Date.now(),
  };

  // Next player to lead is to dealer's left (or dealer's left leads first trick)
  const leadIndex = (room.dealerIndex + 1) % 4;

  await updateDoc(roomRef, {
    status: 'playing',
    trumpSuit,
    trumpRevealed: false,
    currentPlayerIndex: leadIndex,
    trickLeaderIndex: leadIndex,
    currentTrick: [],
    tricksWon: { NS: 0, EW: 0 },
    cardPointsWon: { NS: 0, EW: 0 },
    messages: arrayUnion(systemMessage),
    isSingleHand,
    singleHandPlayerId,
  });
}

// Play a Card in Multiplayer Game
export async function playMultiplayerCard(
  roomId: string,
  playerId: string,
  cardId: string
): Promise<void> {
  const roomRef = doc(db, 'rooms', roomId.toUpperCase());
  const snap = await getDoc(roomRef);

  if (!snap.exists()) return;
  const room = snap.data() as GameRoom;

  const player = room.players.find(p => p.id === playerId);
  if (!player) return;

  const playerHand = room.hands[playerId] || [];
  const cardToPlay = playerHand.find(c => c.id === cardId);
  if (!cardToPlay) return;

  // Remove card from player hand
  const nextHand = playerHand.filter(c => c.id !== cardId);
  const nextHands = { ...room.hands, [playerId]: nextHand };

  // Add card to current trick
  const newTrick = [...room.currentTrick, { playerId, seatIndex: player.seatIndex, card: cardToPlay }];

  let nextPlayerIndex = (player.seatIndex + 1) % 4;
  if (room.isSingleHand && room.highestBidderIndex !== null) {
    const partnerSeatIndex = (room.highestBidderIndex + 2) % 4;
    if (nextPlayerIndex === partnerSeatIndex) {
      nextPlayerIndex = (nextPlayerIndex + 1) % 4;
    }
  }

  await updateDoc(roomRef, {
    hands: nextHands,
    currentTrick: newTrick,
    currentPlayerIndex: nextPlayerIndex,
  });
}

// Reveal Trump Suit in Multiplayer Game
export async function revealMultiplayerTrump(roomId: string, playerId: string): Promise<void> {
  const roomRef = doc(db, 'rooms', roomId.toUpperCase());
  const snap = await getDoc(roomRef);

  if (!snap.exists()) return;
  const room = snap.data() as GameRoom;

  const player = room.players.find(p => p.id === playerId);
  if (!player) return;

  const systemMessage: ChatMessage = {
    id: `trump-reveal-${Date.now()}`,
    senderId: 'system',
    senderName: 'System',
    text: `🚨 ${player.name} asked for the Trump! Trump Suit revealed as ${SUIT_NAMES_MAP[room.trumpSuit!] || room.trumpSuit}!`,
    timestamp: Date.now(),
  };

  const marriage = evaluateMarriage(room.highestBidderId || '', room.players, room.hands, room.trumpSuit!);

  let updatedBid = room.currentBid;
  const messagesToAdd = [systemMessage];

  if (marriage.type !== 'none') {
    updatedBid = Math.max(16, Math.min(28, room.currentBid + marriage.adjustment));
    const marriageMessage: ChatMessage = {
      id: `marriage-${Date.now()}`,
      senderId: 'system',
      senderName: 'System',
      text: marriage.type === 'bidder'
        ? `👑 Marriage Declared! Bidder ${marriage.holderName} holds both King & Queen of Trump (${SUIT_SYMBOLS[room.trumpSuit!] || room.trumpSuit}). Target bid reduced by 4 points (from ${room.currentBid} to ${updatedBid})!`
        : `👑 Marriage Declared by Opponent! ${marriage.holderName} holds both King & Queen of Trump (${SUIT_SYMBOLS[room.trumpSuit!] || room.trumpSuit}). Bidder team target bid increased by 4 points (from ${room.currentBid} to ${updatedBid})!`,
      timestamp: Date.now() + 1,
    };
    messagesToAdd.push(marriageMessage);
  }

  // Check if opponents have any trump cards
  const bidderTeam = room.players.find(p => p.id === room.highestBidderId)?.team;
  const opponentTeam = bidderTeam === 'NS' ? 'EW' : 'NS';
  const opponents = room.players.filter(p => p.team === opponentTeam);
  
  let opponentHasTrump = false;
  for (const opp of opponents) {
    const hand = room.hands[opp.id] || [];
    if (hand.some(c => c.suit === room.trumpSuit)) {
      opponentHasTrump = true;
      break;
    }
  }

  if (!opponentHasTrump) {
    messagesToAdd.push({
      id: `void-trump-${Date.now()}`,
      senderId: 'system',
      senderName: 'System',
      text: `🛑 Opposing team has NO trump cards at all! The hand is voided and will be restarted.`,
      timestamp: Date.now() + 2,
    });
    
    // We update to revealed state, then wait and restart (like single player).
    // The restart can be handled by a client looking at a new 'voided' status, or we can just reset it directly here.
    // We will just update status to 'ended' for a brief second or reset it back to 'waiting' for a redeal.
    // For simplicity, let's just trigger a redeal state by setting status to 'waiting' directly, and incrementing dealer.
    const nextDealerIndex = (room.dealerIndex + 1) % 4;
    messagesToAdd.push({
      id: `next-hand-${Date.now()}`,
      senderId: 'system',
      senderName: 'System',
      text: `Setting up next hand. Dealer rotates to ${room.players[nextDealerIndex].name}.`,
      timestamp: Date.now() + 3,
    });

    await updateDoc(roomRef, {
      status: 'waiting',
      dealerIndex: nextDealerIndex,
      currentTrick: [],
      firstDealDone: false,
      secondDealDone: false,
      trumpSuit: null,
      trumpRevealed: false,
      trumpRevealedBySeat: null,
      isSingleHand: false,
      singleHandPlayerId: null,
      isDoubled: false,
      isRedoubled: false,
      messages: arrayUnion(...messagesToAdd),
    });
    return;
  }

  await updateDoc(roomRef, {
    trumpRevealed: true,
    trumpRevealedBySeat: player.seatIndex,
    currentBid: updatedBid,
    messages: arrayUnion(...messagesToAdd),
  });
}

const SUIT_NAMES_MAP: Record<Suit, string> = {
  H: 'Hearts ♥',
  D: 'Diamonds ♦',
  C: 'Clubs ♣',
  S: 'Spades ♠',
  JK: 'Joker 🃏',
};

// Resolve Multiplayer Trick after 4 cards are played (or 3 cards if Single Hand is active)
export async function resolveMultiplayerTrick(roomId: string): Promise<void> {
  const roomRef = doc(db, 'rooms', roomId.toUpperCase());
  const snap = await getDoc(roomRef);

  if (!snap.exists()) return;
  const room = snap.data() as GameRoom;

  const requiredTrickLength = room.isSingleHand ? 3 : 4;
  if (room.currentTrick.length !== requiredTrickLength) return;

  const trick = room.currentTrick;
  const ledSuit = trick[0].card.suit;
  const trumpRevealed = room.trumpRevealed;
  const trumpSuit = room.trumpSuit;

  // Find trick winner
  let winningPlay = trick[0];
  for (let i = 1; i < trick.length; i++) {
    const play = trick[i];
    const winCard = winningPlay.card;
    const playCard = play.card;

    const winIsTrump = trumpRevealed && winCard.suit === trumpSuit;
    const playIsTrump = trumpRevealed && playCard.suit === trumpSuit;

    if (playIsTrump && !winIsTrump) {
      winningPlay = play;
    } else if (playIsTrump && winIsTrump) {
      if (playCard.order > winCard.order) {
        winningPlay = play;
      }
    } else if (!playIsTrump && !winIsTrump) {
      if (playCard.suit === ledSuit && winCard.suit !== ledSuit) {
        winningPlay = play;
      } else if (playCard.suit === ledSuit && winCard.suit === ledSuit) {
        if (playCard.order > winCard.order) {
          winningPlay = play;
        }
      }
    }
  }

  const winnerSeatIndex = winningPlay.seatIndex;
  const winnerPlayer = room.players.find(p => p.seatIndex === winnerSeatIndex)!;
  const winnerTeam: 'NS' | 'EW' = winnerSeatIndex % 2 === 0 ? 'NS' : 'EW';

  // Calculate card points in this trick
  const trickPoints = trick.reduce((sum, p) => sum + p.card.points, 0);

  const nextTricksWon = { ...room.tricksWon, [winnerTeam]: room.tricksWon[winnerTeam] + 1 };
  const nextCardPointsWon = { ...room.cardPointsWon, [winnerTeam]: room.cardPointsWon[winnerTeam] + trickPoints };

  const totalTricksPlayed = nextTricksWon.NS + nextTricksWon.EW;

  let nextLastTrickWinnerIndex = room.lastTrickWinnerIndex;
  let status = room.status;
  let messages = [...room.messages];

  const trickMessage: ChatMessage = {
    id: `trick-won-${Date.now()}`,
    senderId: 'system',
    senderName: 'System',
    text: `Trick won by ${winnerPlayer.name} with ${winningPlay.card.rank}${SUIT_SYMBOLS_MAP[winningPlay.card.suit]} (+${trickPoints} pts)`,
    timestamp: Date.now(),
  };
  messages.push(trickMessage);

  const bidderTeam: 'NS' | 'EW' = room.highestBidderIndex! % 2 === 0 ? 'NS' : 'EW';
  const opponentTeam: 'NS' | 'EW' = bidderTeam === 'NS' ? 'EW' : 'NS';

  // --- SINGLE HAND CHALLENGE EVALUATION ---
  if (room.isSingleHand) {
    if (winnerTeam !== bidderTeam) {
      // Direct and instant failure!
      let multiplier = 1;
      if (room.isRedoubled) multiplier = 4;
      else if (room.isDoubled) multiplier = 2;
      
      const ptsLoss = 3 * multiplier;

      const updatedMatchPoints = { ...room.matchPoints };
      updatedMatchPoints[opponentTeam] += ptsLoss;

      const failMsg: ChatMessage = {
        id: `single-hand-fail-${Date.now()}`,
        senderId: 'system',
        senderName: 'System',
        text: `❌ Single Hand FAILED! Opponents (${opponentTeam}) won a trick. Opponents receive +${ptsLoss} game points!`,
        timestamp: Date.now() + 1,
      };
      messages.push(failMsg);

      const nextHandHistoryItem: HandHistoryItem = {
        bidderTeam,
        targetBid: room.currentBid,
        pointsNS: nextCardPointsWon.NS,
        pointsEW: nextCardPointsWon.EW,
        winner: opponentTeam,
        pointsChange: -ptsLoss,
      };
      const nextHandHistory = [...room.handHistory, nextHandHistoryItem];

      const matchWonNS = updatedMatchPoints.NS >= 6;
      const matchWonEW = updatedMatchPoints.EW >= 6;

      if (matchWonNS || matchWonEW) {
        status = 'ended';
        const champTeam = matchWonNS ? 'North-South' : 'East-West';
        messages.push({
          id: `match-won-${Date.now()}`,
          senderId: 'system',
          senderName: 'System',
          text: `🏆 MATCH WON by Team ${champTeam}! Congratulations!`,
          timestamp: Date.now() + 2,
        });
      } else {
        status = 'waiting';
        const nextDealerIndex = (room.dealerIndex + 1) % 4;
        messages.push({
          id: `next-hand-${Date.now()}`,
          senderId: 'system',
          senderName: 'System',
          text: `Setting up next hand. Dealer rotates to ${room.players[nextDealerIndex].name}.`,
          timestamp: Date.now() + 2,
        });

        await updateDoc(roomRef, {
          status,
          dealerIndex: nextDealerIndex,
          matchPoints: updatedMatchPoints,
          handHistory: nextHandHistory,
          messages,
          currentTrick: [],
          firstDealDone: false,
          secondDealDone: false,
          trumpSuit: null,
          trumpRevealed: false,
          trumpRevealedBySeat: null,
          isSingleHand: false,
          singleHandPlayerId: null,
        });
        return;
      }

      await updateDoc(roomRef, {
        status,
        matchPoints: updatedMatchPoints,
        handHistory: nextHandHistory,
        messages,
        currentTrick: [],
        firstDealDone: false,
        secondDealDone: false,
        isSingleHand: false,
        singleHandPlayerId: null,
      });
      return;
    } else if (totalTricksPlayed === 8) {
      // Winner of all 8 tricks alone! SUCCESS!
      let multiplier = 1;
      if (room.isRedoubled) multiplier = 4;
      else if (room.isDoubled) multiplier = 2;
      
      const ptsWin = 3 * multiplier;

      const updatedMatchPoints = { ...room.matchPoints };
      updatedMatchPoints[bidderTeam] += ptsWin;

      const successMsg: ChatMessage = {
        id: `single-hand-success-${Date.now()}`,
        senderId: 'system',
        senderName: 'System',
        text: `👑 Single Hand SUCCESS! The bidder won all 8 tricks alone! Team ${bidderTeam} receives +${ptsWin} game points!`,
        timestamp: Date.now() + 1,
      };
      messages.push(successMsg);

      const nextHandHistoryItem: HandHistoryItem = {
        bidderTeam,
        targetBid: room.currentBid,
        pointsNS: nextCardPointsWon.NS,
        pointsEW: nextCardPointsWon.EW,
        winner: bidderTeam,
        pointsChange: ptsWin,
      };
      const nextHandHistory = [...room.handHistory, nextHandHistoryItem];

      const matchWonNS = updatedMatchPoints.NS >= 6;
      const matchWonEW = updatedMatchPoints.EW >= 6;

      if (matchWonNS || matchWonEW) {
        status = 'ended';
        const champTeam = matchWonNS ? 'North-South' : 'East-West';
        messages.push({
          id: `match-won-${Date.now()}`,
          senderId: 'system',
          senderName: 'System',
          text: `🏆 MATCH WON by Team ${champTeam}! Congratulations!`,
          timestamp: Date.now() + 2,
        });
      } else {
        status = 'waiting';
        const nextDealerIndex = (room.dealerIndex + 1) % 4;
        messages.push({
          id: `next-hand-${Date.now()}`,
          senderId: 'system',
          senderName: 'System',
          text: `Setting up next hand. Dealer rotates to ${room.players[nextDealerIndex].name}.`,
          timestamp: Date.now() + 2,
        });

        await updateDoc(roomRef, {
          status,
          dealerIndex: nextDealerIndex,
          matchPoints: updatedMatchPoints,
          handHistory: nextHandHistory,
          messages,
          currentTrick: [],
          firstDealDone: false,
          secondDealDone: false,
          trumpSuit: null,
          trumpRevealed: false,
          trumpRevealedBySeat: null,
          isSingleHand: false,
          singleHandPlayerId: null,
        });
        return;
      }

      await updateDoc(roomRef, {
        status,
        matchPoints: updatedMatchPoints,
        handHistory: nextHandHistory,
        messages,
        currentTrick: [],
        firstDealDone: false,
        secondDealDone: false,
        isSingleHand: false,
        singleHandPlayerId: null,
      });
      return;
    } else {
      // Continue next trick
      await updateDoc(roomRef, {
        currentPlayerIndex: winnerSeatIndex,
        trickLeaderIndex: winnerSeatIndex,
        tricksWon: nextTricksWon,
        cardPointsWon: nextCardPointsWon,
        lastTrickWinnerIndex: nextLastTrickWinnerIndex,
        messages,
        currentTrick: [],
        lastTrick: trick,
      });
      return;
    }
  }

  // --- NORMAL 4-PLAYER ROUND EVALUATION ---
  if (totalTricksPlayed === 8) {
    // Last trick wins +1 extra card point
    nextCardPointsWon[winnerTeam] += 1;
    nextLastTrickWinnerIndex = winnerSeatIndex;

    const lastMsg: ChatMessage = {
      id: `last-trick-${Date.now()}`,
      senderId: 'system',
      senderName: 'System',
      text: `${winnerPlayer.name} wins the last trick and receives +1 bonus point!`,
      timestamp: Date.now(),
    };
    messages.push(lastMsg);

    // Resolve hand outcome
    const bidderTeam: 'NS' | 'EW' = room.highestBidderIndex! % 2 === 0 ? 'NS' : 'EW';
    const targetBid = room.currentBid;
    const finalPointsNS = nextCardPointsWon.NS;
    const finalPointsEW = nextCardPointsWon.EW;
    const bidderPoints = bidderTeam === 'NS' ? finalPointsNS : finalPointsEW;

    const bidderSucceeded = bidderPoints >= targetBid;
    const winningTeam: 'NS' | 'EW' = bidderSucceeded ? bidderTeam : (bidderTeam === 'NS' ? 'EW' : 'NS');

    let multiplier = 1;
    if (room.isRedoubled) multiplier = 4;
    else if (room.isDoubled) multiplier = 2;

    let pointsChange = 1 * multiplier;

    if (bidderSucceeded && bidderPoints >= 28) {
      pointsChange = 2 * multiplier;
      messages.push({
        id: `slam-${Date.now()}`,
        senderId: 'system',
        senderName: 'System',
        text: `🔥 Team ${bidderTeam} won all 28+ points! 28-Point Full bonus awarded.`,
        timestamp: Date.now() + 1,
      });
    }

    const updatedMatchPoints = { ...room.matchPoints };
    if (bidderSucceeded) {
      updatedMatchPoints[bidderTeam] += pointsChange;
    } else {
      updatedMatchPoints[bidderTeam === 'NS' ? 'EW' : 'NS'] += pointsChange; // Opposition wins points
    }

    const nextHandHistoryItem: HandHistoryItem = {
      bidderTeam,
      targetBid,
      pointsNS: finalPointsNS,
      pointsEW: finalPointsEW,
      winner: winningTeam,
      pointsChange: bidderSucceeded ? pointsChange : -pointsChange,
    };

    const nextHandHistory = [...room.handHistory, nextHandHistoryItem];

    const resultMessage: ChatMessage = {
      id: `hand-result-${Date.now()}`,
      senderId: 'system',
      senderName: 'System',
      text: `🏁 Hand complete! Bidder team (${bidderTeam}) needed ${targetBid} points. Total: NS=${finalPointsNS}, EW=${finalPointsEW}. ${bidderSucceeded ? 'Bid Succeeded!' : 'Bid Failed!'} ${winningTeam} gets +${pointsChange} game points.`,
      timestamp: Date.now() + 2,
    };
    messages.push(resultMessage);

    // Check if match won (+6 or -6 / or simple first team to 6 game points wins)
    const matchWonNS = updatedMatchPoints.NS >= 6;
    const matchWonEW = updatedMatchPoints.EW >= 6;

    if (matchWonNS || matchWonEW) {
      status = 'ended';
      const champTeam = matchWonNS ? 'North-South' : 'East-West';
      const endMsg: ChatMessage = {
        id: `match-won-${Date.now()}`,
        senderId: 'system',
        senderName: 'System',
        text: `🏆 MATCH WON by Team ${champTeam}! Congratulations!`,
        timestamp: Date.now(),
      };
      messages.push(endMsg);
    } else {
      // Setup next hand
      status = 'waiting'; // Goes back to lobby so room creator can deal/start next round
      // Dealer rotates
      const nextDealerIndex = (room.dealerIndex + 1) % 4;

      const nextHandMsg: ChatMessage = {
        id: `next-hand-${Date.now()}`,
        senderId: 'system',
        senderName: 'System',
        text: `Setting up next hand. Dealer rotates to ${room.players[nextDealerIndex].name}.`,
        timestamp: Date.now(),
      };
      messages.push(nextHandMsg);

      await updateDoc(roomRef, {
        status,
        dealerIndex: nextDealerIndex,
        matchPoints: updatedMatchPoints,
        handHistory: nextHandHistory,
        messages,
        currentTrick: [],
        firstDealDone: false,
        secondDealDone: false,
        trumpSuit: null,
        trumpRevealed: false,
        trumpRevealedBySeat: null,
        isSingleHand: false,
        singleHandPlayerId: null,
      });
      return;
    }

    await updateDoc(roomRef, {
      status,
      matchPoints: updatedMatchPoints,
      handHistory: nextHandHistory,
      messages,
      currentTrick: [],
      firstDealDone: false,
      secondDealDone: false,
      isSingleHand: false,
      singleHandPlayerId: null,
    });
  } else {
    // Next trick leader is the winner of this trick
    await updateDoc(roomRef, {
      currentTrick: [],
      lastTrick: trick,
      currentPlayerIndex: winnerSeatIndex,
      trickLeaderIndex: winnerSeatIndex,
      tricksWon: nextTricksWon,
      cardPointsWon: nextCardPointsWon,
      lastTrickWinnerIndex: nextLastTrickWinnerIndex,
      messages,
    });
  }
}

const SUIT_SYMBOLS_MAP: Record<Suit, string> = {
  H: '♥',
  D: '♦',
  C: '♣',
  S: '♠',
  JK: '🃏',
};
