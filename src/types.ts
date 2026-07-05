export type Suit = 'H' | 'D' | 'C' | 'S' | 'JK';
export type Rank = 'J' | '9' | 'A' | '10' | 'K' | 'Q' | '8' | '7';

export interface Card {
  id: string;
  suit: Suit;
  rank: Rank;
  points: number;
  order: number; // For ranking comparison: J=0, 9=1, A=2, 10=3, K=4, Q=5, 8=6, 7=7 (lower is higher, or vice versa)
}

export interface Player {
  id: string;
  name: string;
  avatar: string;
  ready: boolean;
  team: 'NS' | 'EW';
  seatIndex: number; // 0=South (Human in single player), 1=West, 2=North, 3=East
  isBot: boolean;
}

export interface BidEntry {
  playerId: string;
  playerName: string;
  bid: number | 'pass';
}

export interface TrickPlay {
  playerId: string;
  seatIndex: number;
  card: Card;
}

export interface ChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  text: string;
  timestamp: number;
}

export interface HandHistoryItem {
  bidderTeam: 'NS' | 'EW';
  targetBid: number;
  pointsNS: number;
  pointsEW: number;
  winner: 'NS' | 'EW';
  pointsChange: number;
}

export interface GameRoom {
  roomId: string;
  createdAt: number;
  status: 'waiting' | 'bidding' | 'trump_selection' | 'playing' | 'ended';
  creatorId: string;
  players: Player[];
  
  // Game State
  dealerIndex: number;
  currentPlayerIndex: number;
  currentBid: number;
  highestBidderId: string | null;
  highestBidderIndex: number | null;
  trumpSuit: Suit | null;
  trumpRevealed: boolean;
  trumpRevealedBySeat: number | null;
  firstDealDone: boolean;
  secondDealDone: boolean;

  // Bidding Flow
  bids: BidEntry[];
  consecutivePassCount: number;
  biddingOrder: string[]; // Player IDs in bidding loop
  bidIndex: number;
  isDoubled?: boolean;
  isRedoubled?: boolean;
  doubledByTeam?: 'NS' | 'EW' | null;

  // Hands dealt
  hands: { [playerId: string]: Card[] };

  // Playing Flow
  currentTrick: TrickPlay[];
  lastTrick?: TrickPlay[]; // The 4 cards from the previous trick
  trickLeaderIndex: number;
  tricksWon: { NS: number; EW: number };
  cardPointsWon: { NS: number; EW: number };
  lastTrickWinnerIndex: number | null;

  // Match/Game Points (reaches +6 or -6 to end match)
  matchPoints: { NS: number; EW: number };

  // Histories & logs
  handHistory: HandHistoryItem[];
  messages: ChatMessage[];

  // Single Hand (Solo) rules
  isSingleHand?: boolean;
  singleHandPlayerId?: string | null;
}

export const SUIT_NAMES: Record<Suit, string> = {
  H: 'Hearts',
  D: 'Diamonds',
  C: 'Clubs',
  S: 'Spades',
  JK: 'Joker'
};

export const SUIT_SYMBOLS: Record<Suit, string> = {
  H: '♥',
  D: '♦',
  C: '♣',
  S: '♠',
  JK: '🃏'
};

export const SUIT_COLORS: Record<Suit, string> = {
  H: 'text-red-500',
  D: 'text-blue-500', // Let's use a nice theme for Diamonds, or red
  C: 'text-slate-800',
  S: 'text-slate-800',
  JK: 'text-amber-500'
};

export const CARD_POINTS: Record<Rank, number> = {
  J: 3,
  9: 2,
  A: 1,
  10: 1,
  K: 0,
  Q: 0,
  8: 0,
  7: 0
};

// J > 9 > A > 10 > K > Q > 8 > 7
export const CARD_RANK_ORDER: Record<Rank, number> = {
  J: 8,
  9: 7,
  A: 6,
  10: 5,
  K: 4,
  Q: 3,
  8: 2,
  7: 1
};

export function createDeck(): Card[] {
  const suits: Suit[] = ['H', 'D', 'C', 'S'];
  const ranks: Rank[] = ['J', '9', 'A', '10', 'K', 'Q', '8', '7'];
  const deck: Card[] = [];

  for (const suit of suits) {
    for (const rank of ranks) {
      deck.push({
        id: `${suit}_${rank}`,
        suit,
        rank,
        points: CARD_POINTS[rank],
        order: CARD_RANK_ORDER[rank]
      });
    }
  }
  return deck;
}

export function shuffleDeck(deck: Card[]): Card[] {
  let shuffled = [...deck];
  
  // Simulate highly robust real-life physical card-deck shuffling:
  // 1. Riffle Shuffles: 7 passes (the mathematical standard for perfect randomization)
  for (let pass = 0; pass < 7; pass++) {
    // Split near the midpoint with a slight physical variance of +/- 2 cards
    const midpoint = Math.floor(shuffled.length / 2) + (Math.floor(Math.random() * 5) - 2);
    const left = shuffled.slice(0, midpoint);
    const right = shuffled.slice(midpoint);
    
    const riffled: Card[] = [];
    let lIdx = 0;
    let rIdx = 0;
    
    // Physical drop blending simulation (dropping packets of 1-3 cards from alternate hands)
    while (lIdx < left.length || rIdx < right.length) {
      if (lIdx < left.length && rIdx < right.length) {
        if (Math.random() > 0.5) {
          const drop = Math.min(Math.floor(Math.random() * 3) + 1, left.length - lIdx);
          for (let k = 0; k < drop; k++) riffled.push(left[lIdx++]);
        } else {
          const drop = Math.min(Math.floor(Math.random() * 3) + 1, right.length - rIdx);
          for (let k = 0; k < drop; k++) riffled.push(right[rIdx++]);
        }
      } else if (lIdx < left.length) {
        riffled.push(left[lIdx++]);
      } else {
        riffled.push(right[rIdx++]);
      }
    }
    shuffled = riffled;
  }
  
  // 2. Overhand / Strip cuts (simulate sliding out blocks of 4-10 cards and transposing them)
  for (let pass = 0; pass < 4; pass++) {
    const packetSize = Math.floor(Math.random() * 6) + 4; // packet of 4 to 9 cards
    const cutPoint = Math.floor(Math.random() * (shuffled.length - packetSize - 2)) + 1;
    if (cutPoint > 0 && cutPoint + packetSize < shuffled.length) {
      const packet = shuffled.splice(cutPoint, packetSize);
      if (Math.random() > 0.5) {
        shuffled.unshift(...packet);
      } else {
        shuffled.push(...packet);
      }
    }
  }
  
  // 3. Final physical deck cut (classic bridge split around the middle)
  const finalCutIdx = Math.floor(Math.random() * 10) + 11; // 11 to 20
  const topHalf = shuffled.slice(0, finalCutIdx);
  const bottomHalf = shuffled.slice(finalCutIdx);
  shuffled = [...bottomHalf, ...topHalf];
  
  return shuffled;
}

export interface MarriageEvaluationResult {
  type: 'none' | 'bidder' | 'opponent';
  holderName: string;
  adjustment: number;
}

export function evaluateMarriage(
  highestBidderId: string,
  players: Player[],
  hands: { [playerId: string]: Card[] },
  trumpSuit: Suit
): MarriageEvaluationResult {
  if (trumpSuit === 'JK') {
    return { type: 'none', holderName: '', adjustment: 0 };
  }

  // Find bidder
  const bidder = players.find(p => p.id === highestBidderId);
  if (!bidder) return { type: 'none', holderName: '', adjustment: 0 };

  const bidderTeam = bidder.team;

  // Check if bidder has King & Queen of the trump suit
  const bidderHand = hands[highestBidderId] || [];
  const hasBidderKing = bidderHand.some(c => c.suit === trumpSuit && c.rank === 'K');
  const hasBidderQueen = bidderHand.some(c => c.suit === trumpSuit && c.rank === 'Q');

  if (hasBidderKing && hasBidderQueen) {
    return {
      type: 'bidder',
      holderName: bidder.name,
      adjustment: -4
    };
  }

  // Check if any opponent of the bidder holds both King and Queen of the trump suit
  const opponents = players.filter(p => p.team !== bidderTeam);
  for (const opp of opponents) {
    const oppHand = hands[opp.id] || [];
    const hasOppKing = oppHand.some(c => c.suit === trumpSuit && c.rank === 'K');
    const hasOppQueen = oppHand.some(c => c.suit === trumpSuit && c.rank === 'Q');
    if (hasOppKing && hasOppQueen) {
      return {
        type: 'opponent',
        holderName: opp.name,
        adjustment: 4
      };
    }
  }

  return { type: 'none', holderName: '', adjustment: 0 };
}
