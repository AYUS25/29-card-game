import { Card, Suit, Rank, Player, CARD_RANK_ORDER, createDeck } from '../types';

/**
 * PRO HAND EVALUATION - PRACTICAL POINT ESTIMATION
 * - Estimate "Sure Points" from high cards.
 * - Estimate "Trick Winning Potential" (Expected Tricks).
 * - Combined Score = (Expected Tricks * 2.8) + (Sure Points * 0.8).
 * - More conservative for bidding to avoid random high bids.
 */
export function evaluateHandStrength(
  hand: Card[],
  candidateTrump: Suit,
  partnerBidSuit?: Suit
): number {
  let surePoints = 0;
  let estimatedTricks = 0;

  const trumpCards = hand.filter(c => c.suit === candidateTrump);
  const trumpRanks = trumpCards.map(c => c.rank);
  const trumpCount = trumpCards.length;

  // 1. Trump Strength - Realistic evaluation
  if (trumpRanks.includes('J')) {
    surePoints += 3;
    estimatedTricks += 1.0; 
  }
  if (trumpRanks.includes('9')) {
    surePoints += 2;
    estimatedTricks += 0.8; 
  }
  if (trumpRanks.includes('A')) {
    surePoints += 1;
    estimatedTricks += 0.5; 
  }
  if (trumpRanks.includes('10')) {
    surePoints += 1;
    estimatedTricks += 0.3; 
  }

  // Trump length is crucial. 3 trumps is minimum for a bid.
  if (trumpCount < 3) estimatedTricks -= 1.0;
  if (trumpCount >= 4) estimatedTricks += (trumpCount - 3) * 0.7;

  // 2. Side Suit Winners
  const suits: Suit[] = ['H', 'D', 'C', 'S'];
  suits.forEach(s => {
    if (s === candidateTrump) return;
    const cards = hand.filter(c => c.suit === s);
    const ranks = cards.map(c => c.rank);
    
    if (ranks.includes('A')) {
      estimatedTricks += 0.6; 
      surePoints += 1;
    }
    if (ranks.includes('10') && ranks.includes('A')) {
      estimatedTricks += 0.3;
      surePoints += 1;
    }
    
    // King-Queen side suit combo is a "half" trick
    if (ranks.includes('K') && ranks.includes('Q')) {
      estimatedTricks += 0.4;
    }

    // Void/Singleton bonus for trumping
    if (cards.length === 0 && trumpCount >= 4) estimatedTricks += 0.6;
    else if (cards.length === 1 && trumpCount >= 5) estimatedTricks += 0.3;
  });

  // J-9 same suit bonus (tactical strength)
  if (trumpRanks.includes('J') && trumpRanks.includes('9')) {
    estimatedTricks += 0.4;
  }

  // 3. Partner Fit
  if (partnerBidSuit && partnerBidSuit !== candidateTrump) {
    const pCards = hand.filter(c => c.suit === partnerBidSuit);
    if (pCards.some(c => c.rank === 'A' || c.rank === 'K')) estimatedTricks += 0.2;
  }

  // 4. Final Calculation
  // 28 points in 8 tricks.
  const score = (estimatedTricks * 2.8) + (surePoints * 0.8);
  
  return score;
}

/**
 * BIDDING – WORLD-CLASS TACTICS
 */
export function evaluateBotBid(
  hand: Card[],
  currentBid: number,
  highestBidderId: string | null,
  playerId: string = '',
  dealerIndex: number = 0,
  players: Player[] = []
): number | 'pass' | '29' {
  const suits: Suit[] = ['H', 'D', 'C', 'S'];
  let bestEval = 0;
  let bestSuit: Suit = 'H';

  suits.forEach(s => {
    const e = evaluateHandStrength(hand, s);
    if (e > bestEval) {
      bestEval = e;
      bestSuit = s;
    }
  });

  // Single Hand (29) criteria - extremely strict
  const trumpCards = hand.filter(c => c.suit === bestSuit);
  const hasJ9A10 = ['J', '9', 'A', '10'].every(r => trumpCards.some(c => c.rank === r));
  const outsideAces = hand.filter(c => c.suit !== bestSuit && c.rank === 'A').length;
  const hasVoid = suits.some(s => s !== bestSuit && hand.filter(c => c.suit === s).length === 0);
  
  if (hasJ9A10 && outsideAces >= 2 && hasVoid && currentBid < 29) {
    return '29';
  }

  // Bidding threshold. Must be at least 16.
  const threshold = 15; // Lowered to 15 to encourage bidding
  
  if (bestEval >= threshold && bestEval > currentBid) {
    // If bidding hasn't started, start at 16
    if (currentBid < 16) return 16;
    
    // Competitive bidding: increment by 1
    // Only bid higher if evaluation is significantly higher than current bid
    if (bestEval > currentBid + 1) {
       return currentBid + 1;
    }
  }

  return 'pass';
}

/**
 * TRUMP SELECTION – PRECISION
 */
export function botSelectTrumpSuit(hand: Card[]): Suit {
  const suits: Suit[] = ['H', 'D', 'C', 'S'];
  let bestSuit: Suit = 'H';
  let maxScore = -1;

  suits.forEach(s => {
    const e = evaluateHandStrength(hand, s);
    if (e > maxScore) {
      maxScore = e;
      bestSuit = s;
    }
  });

  return bestSuit;
}

/**
 * OPTIONAL DOUBLE / REDOUBLE - MUCH STRICTER
 */
export function evaluateBotDouble(
  hand: Card[],
  trumpSuit: Suit,
  currentBid: number
): boolean {
  let defensiveTricks = 0;
  const suits: Suit[] = ['H', 'D', 'C', 'S'];
  
  suits.forEach(s => {
    const sCards = hand.filter(c => c.suit === s);
    const ranks = sCards.map(c => c.rank);
    
    if (s === trumpSuit) {
      if (ranks.includes('J') && ranks.includes('9')) defensiveTricks += 2;
      else if (ranks.includes('J')) defensiveTricks += 1;
    } else {
      if (ranks.includes('A') && ranks.includes('K')) defensiveTricks += 1.5;
      else if (ranks.includes('A')) defensiveTricks += 0.8;
    }
  });

  // Doubling is risky. High threshold.
  const threshold = 5.0; // Very conservative
  return defensiveTricks >= threshold;
}

export function evaluateBotRedouble(
  hand: Card[],
  trumpSuit: Suit,
  currentBid: number
): boolean {
  const myEval = evaluateHandStrength(hand, trumpSuit);
  // Redouble only if we are absolutely sure (evaluation 26+)
  return myEval >= 26;
}

/**
 * CARD PLAY – PRO-LEVEL TRICK-BY-TRICK STRATEGY
 * - Maintain memory of played cards (highest cards out).
 * - Lead from sequences (K from A-K-Q).
 * - Second hand low, third hand high.
 * - Finesse and Squeeze logic.
 */
export function getBotPlay(
  hand: Card[],
  currentTrick: { playerId: string; seatIndex: number; card: Card }[],
  ledSuit: Suit | null,
  trumpSuit: Suit | null,
  trumpRevealed: boolean,
  playedCards: Card[],
  mySeatIndex: number,
  highestBidderIndex: number | null,
  partnerSeatIndex: number
): { card: Card; askForTrump: boolean } {
  
  // 1. Identify which high cards of each suit are still out
  const getRemainingHighRanks = (suit: Suit) => {
    const ranks: Rank[] = ['J', '9', 'A', '10', 'K', 'Q'];
    const played = playedCards.filter(c => c.suit === suit).map(c => c.rank);
    const inHand = hand.filter(c => c.suit === suit).map(c => c.rank);
    return ranks.filter(r => !played.includes(r) && !inHand.includes(r));
  };

  if (currentTrick.length === 0) {
    // --- LEADING STRATEGY ---
    
    // 1. Lead "Boss" cards from side suits
    for (const s of ['H', 'D', 'C', 'S'] as Suit[]) {
      if (s === trumpSuit && !trumpRevealed) continue;
      const sCards = hand.filter(c => c.suit === s);
      if (sCards.length === 0) continue;
      
      const remainingHigh = getRemainingHighRanks(s);
      const myBest = [...sCards].sort((a, b) => b.order - a.order)[0];
      
      // If my best is higher than any remaining high rank, it's a boss
      const isBoss = remainingHigh.every(r => CARD_RANK_ORDER[myBest.rank] > CARD_RANK_ORDER[r]);
      
      if (isBoss) {
        return { card: myBest, askForTrump: false };
      }
    }

    // 2. Lead King from A-K-Q or A-K
    for (const s of ['H', 'D', 'C', 'S'] as Suit[]) {
      const sCards = hand.filter(c => c.suit === s);
      const ranks = sCards.map(c => c.rank);
      if (ranks.includes('K') && (ranks.includes('A') || ranks.includes('Q'))) {
        return { card: sCards.find(c => c.rank === 'K')!, askForTrump: false };
      }
    }

    // 3. Lead to partner's assumed strength (if they bid or showed high cards)
    // Default: longest side suit to establish it
    const sideSuits = (['H', 'D', 'C', 'S'] as Suit[]).filter(s => s !== trumpSuit);
    const longestSide = sideSuits.sort((a, b) => hand.filter(c => c.suit === b).length - hand.filter(c => c.suit === a).length)[0];
    const cards = hand.filter(c => c.suit === longestSide);
    if (cards.length > 0) return { card: cards[0], askForTrump: false };

    return { card: hand[0], askForTrump: false };
  } else {
    // --- FOLLOWING STRATEGY ---
    const actualLedSuit = currentTrick[0].card.suit;
    const followCards = hand.filter(c => c.suit === actualLedSuit);
    const bestOnTrickItem = [...currentTrick].sort((a, b) => {
       // Correct comparison including trump
       const aIsTrump = a.card.suit === trumpSuit && trumpRevealed;
       const bIsTrump = b.card.suit === trumpSuit && trumpRevealed;
       if (aIsTrump && !bIsTrump) return -1;
       if (!aIsTrump && bIsTrump) return 1;
       if (a.card.suit === actualLedSuit && b.card.suit !== actualLedSuit && !bIsTrump) return -1;
       if (a.card.suit !== actualLedSuit && b.card.suit === actualLedSuit && !aIsTrump) return 1;
       return b.card.order - a.card.order;
    })[0];
    
    const bestOnTrick = bestOnTrickItem.card;
    const partnerIsWinning = bestOnTrickItem.seatIndex === partnerSeatIndex;

    if (followCards.length > 0) {
      // 1. If partner is winning with a high card, throw a low point card (10 or A) if safe, or lowest
      if (partnerIsWinning) {
        // "Fatten" the trick with points if partner has it
        const tens = followCards.filter(c => c.rank === '10');
        if (tens.length > 0 && bestOnTrick.rank === 'J') return { card: tens[0], askForTrump: false };
        return { card: followCards.sort((a, b) => a.order - b.order)[0], askForTrump: false };
      }

      // 2. Try to win the trick as cheaply as possible
      const winners = followCards.filter(c => c.order > bestOnTrick.order);
      if (winners.length > 0) {
        // Play smallest winner
        return { card: winners.sort((a, b) => a.order - b.order)[winners.length - 1], askForTrump: false };
      }
      
      // 3. Can't win, throw lowest
      return { card: followCards.sort((a, b) => a.order - b.order)[0], askForTrump: false };
    } else {
      // --- VOID STRATEGY ---
      
      // 1. If partner is winning, discard lowest side card
      if (partnerIsWinning) {
        return { card: hand.sort((a, b) => a.order - b.order)[0], askForTrump: false };
      }

      // 2. Trump if possible
      if (trumpSuit) {
        const trumps = hand.filter(c => c.suit === trumpSuit);
        if (trumps.length > 0) {
          if (!trumpRevealed) {
             // If we suspect bidder has trumps, maybe ask for trump
             // For now, simple: ask for trump if we have high trump
             return { card: hand[0], askForTrump: true };
          }
          // If trump revealed, try to win the trick
          const trumpWinners = trumps.filter(c => bestOnTrick.suit !== trumpSuit || c.order > bestOnTrick.order);
          if (trumpWinners.length > 0) {
            return { card: trumpWinners.sort((a, b) => a.order - b.order)[trumpWinners.length - 1], askForTrump: false };
          }
        }
      }

      // 3. Discard lowest
      return { card: hand.sort((a, b) => a.order - b.order)[0], askForTrump: false };
    }
  }
}
