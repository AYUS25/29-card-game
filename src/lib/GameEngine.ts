import { Card, Suit, Rank, Player, GameRoom, createDeck, shuffleDeck, CARD_POINTS, CARD_RANK_ORDER } from '../types';

export class GameEngine {
  private room: GameRoom;

  constructor(room: GameRoom) {
    this.room = room;
  }

  // --- Core Game Methods ---

  public deal(): void {
    const deck = shuffleDeck(createDeck());
    const hands: { [playerId: string]: Card[] } = {};
    
    this.room.players.forEach((player, i) => {
      hands[player.id] = deck.slice(i * 8, (i + 1) * 8);
    });

    this.room.hands = hands;
    this.room.status = 'bidding';
    this.room.firstDealDone = true;
    this.room.secondDealDone = true;
  }

  public bid(playerId: string, amount: number | 'pass'): void {
    if (this.room.status !== 'bidding') return;

    this.room.bids.push({
      playerId,
      playerName: this.room.players.find(p => p.id === playerId)?.name || '',
      bid: amount
    });

    if (amount !== 'pass') {
      this.room.currentBid = amount;
      this.room.highestBidderId = playerId;
      this.room.highestBidderIndex = this.room.players.findIndex(p => p.id === playerId);
      this.room.consecutivePassCount = 0;
    } else {
      this.room.consecutivePassCount++;
    }

    // Check if bidding ended (3 consecutive passes)
    if (this.room.consecutivePassCount >= 3 && this.room.highestBidderId) {
      this.room.status = 'trump_selection';
    } else if (this.room.consecutivePassCount >= 4) {
      // All passed, re-deal
      this.deal();
    } else {
      this.room.currentPlayerIndex = (this.room.currentPlayerIndex + 1) % 4;
    }
  }

  public selectTrump(suit: Suit): void {
    if (this.room.status !== 'trump_selection') return;
    this.room.trumpSuit = suit;
    this.room.status = 'playing';
    this.room.currentPlayerIndex = (this.room.highestBidderIndex! + 1) % 4;
  }

  public playCard(playerId: string, cardIndex: number): void {
    if (this.room.status !== 'playing') return;
    const hand = this.room.hands[playerId];
    const card = hand[cardIndex];
    
    // Add to current trick
    this.room.currentTrick.push({
      playerId,
      seatIndex: this.room.players.findIndex(p => p.id === playerId),
      card
    });

    // Remove from hand
    hand.splice(cardIndex, 1);

    if (this.room.currentTrick.length === 4) {
      this.evaluateTrick();
    } else {
      this.room.currentPlayerIndex = (this.room.currentPlayerIndex + 1) % 4;
    }
  }

  private evaluateTrick(): void {
    const trick = this.room.currentTrick;
    const leadSuit = trick[0].card.suit;
    const trumpSuit = this.room.trumpSuit!;
    
    let winnerIndex = 0;
    let bestCard = trick[0].card;

    for (let i = 1; i < 4; i++) {
      const current = trick[i].card;
      const isTrump = current.suit === trumpSuit;
      const bestIsTrump = bestCard.suit === trumpSuit;

      if (isTrump && !bestIsTrump) {
        winnerIndex = i;
        bestCard = current;
      } else if (isTrump && bestIsTrump) {
        if (this.compareCards(current, bestCard, true)) {
          winnerIndex = i;
          bestCard = current;
        }
      } else if (!isTrump && !bestIsTrump && current.suit === leadSuit) {
        if (this.compareCards(current, bestCard, false)) {
          winnerIndex = i;
          bestCard = current;
        }
      }
    }

    const winnerPlayer = trick[winnerIndex];
    const points = trick.reduce((acc, t) => acc + t.card.points, 0);
    const winnerTeam = this.room.players[winnerPlayer.seatIndex].team;

    this.room.cardPointsWon[winnerTeam] += points;
    this.room.tricksWon[winnerTeam]++;
    this.room.lastTrick = [...this.room.currentTrick];
    this.room.currentTrick = [];
    this.room.currentPlayerIndex = winnerPlayer.seatIndex;

    // Check if hand ended
    const totalTricks = this.room.tricksWon.NS + this.room.tricksWon.EW;
    if (totalTricks === 8) {
      // Add last trick point
      this.room.cardPointsWon[winnerTeam] += 1;
      this.finalizeHand();
    }
  }

  private compareCards(cardA: Card, cardB: Card, isTrump: boolean): boolean {
    if (isTrump) {
      // J > 9 > A > 10 > K > Q > 8 > 7
      const trumpOrder: Record<Rank, number> = { J: 8, '9': 7, A: 6, '10': 5, K: 4, Q: 3, '8': 2, '7': 1 };
      return trumpOrder[cardA.rank] > trumpOrder[cardB.rank];
    } else {
      // A > 10 > K > Q > J > 9 > 8 > 7 (for non-trump led suit)
      const normalOrder: Record<Rank, number> = { A: 8, '10': 7, K: 6, Q: 5, J: 4, '9': 3, '8': 2, '7': 1 };
      return normalOrder[cardA.rank] > normalOrder[cardB.rank];
    }
  }

  private finalizeHand(): void {
    const bidderId = this.room.highestBidderId!;
    const bidderTeam = this.room.players.find(p => p.id === bidderId)!.team;
    const bid = this.room.currentBid;
    const points = this.room.cardPointsWon[bidderTeam];
    
    let multiplier = 1;
    if (this.room.isDoubled) multiplier = 2;
    if (this.room.isRedoubled) multiplier = 4;

    const success = points >= bid;
    const isSlam = this.room.tricksWon[bidderTeam] === 8;

    if (success) {
      const pointsWon = isSlam ? 2 * multiplier : 1 * multiplier;
      this.room.matchPoints[bidderTeam] += pointsWon;
    } else {
      const defenderTeam = bidderTeam === 'NS' ? 'EW' : 'NS';
      this.room.matchPoints[defenderTeam] += 1 * multiplier;
    }

    this.room.status = 'ended';
  }

  // --- Pro-Level Bot Logic ---

  public getBotAction(playerId: string): any {
    const player = this.room.players.find(p => p.id === playerId);
    if (!player || !player.isBot) return null;

    if (this.room.status === 'bidding') {
      return this.evaluateBotBid(playerId);
    } else if (this.room.status === 'trump_selection') {
      return this.evaluateBotTrump(playerId);
    } else if (this.room.status === 'playing') {
      return this.evaluateBotPlay(playerId);
    }
    return null;
  }

  private evaluateBotHandStrength(playerId: string, candidateTrump: Suit): number {
    const hand = this.room.hands[playerId];
    let score = 0;

    // Base points: J trump=6, 9 trump=4, A=3, 10=1.5
    hand.forEach(card => {
      if (card.suit === candidateTrump) {
        if (card.rank === 'J') score += 6;
        else if (card.rank === '9') score += 4;
        else if (card.rank === 'A') score += 3;
        else if (card.rank === '10') score += 1.5;
        else score += 0.5; // K, Q, 8, 7 trumps have some value
      } else {
        if (card.rank === 'A') score += 3;
        else if (card.rank === '10') score += 1.5;
      }
    });

    // Trump length bonus
    const trumpCount = hand.filter(c => c.suit === candidateTrump).length;
    if (trumpCount === 4) score += 2;
    else if (trumpCount === 5) score += 4;
    else if (trumpCount >= 6) score += 6;

    // Side-suit structure
    const suits: Suit[] = ['H', 'D', 'C', 'S'];
    suits.forEach(s => {
      if (s === candidateTrump) return;
      const cards = hand.filter(c => c.suit === s);
      const ranks = cards.map(c => c.rank);
      
      if (ranks.includes('A') && ranks.includes('K') && ranks.includes('Q')) score += 3;
      else if (ranks.includes('A') && ranks.includes('K')) score += 2;
      else if (ranks.includes('A') && ranks.includes('Q') && ranks.includes('10')) score += 1.5;
      
      if (cards.length === 0 && trumpCount >= 3) score += 2.5; // Void
      else if (cards.length === 1 && trumpCount >= 2) score += 1; // Singleton
    });

    // J-9 combo same suit
    if (hand.some(c => c.suit === candidateTrump && c.rank === 'J') && 
        hand.some(c => c.suit === candidateTrump && c.rank === '9')) {
      score += 5;
    }

    // Total Aces
    const aceCount = hand.filter(c => c.rank === 'A').length;
    if (aceCount === 3) score += 3;
    else if (aceCount === 4) score += 6;

    return score;
  }

  private evaluateBotBid(playerId: string): number | 'pass' {
    const suits: Suit[] = ['H', 'D', 'C', 'S'];
    let bestEval = 0;
    suits.forEach(s => {
      const e = this.evaluateBotHandStrength(playerId, s);
      if (e > bestEval) bestEval = e;
    });

    const currentBid = this.room.currentBid;
    const threshold = 16;

    if (bestEval >= threshold && bestEval > currentBid) {
      if (bestEval >= 24) return Math.max(20, currentBid + 1); // Jump bid
      return Math.floor(bestEval);
    }
    
    // Sacrificial bid logic in 3rd seat (simplified)
    const seatIndex = this.room.players.findIndex(p => p.id === playerId);
    const dealerIndex = this.room.dealerIndex;
    const relativeSeat = (seatIndex - dealerIndex + 4) % 4;
    if (relativeSeat === 2 && bestEval >= 13) {
       return Math.max(15, currentBid + 1);
    }

    return 'pass';
  }

  private evaluateBotTrump(playerId: string): Suit {
    const suits: Suit[] = ['H', 'D', 'C', 'S'];
    let bestSuit: Suit = 'H';
    let maxEval = -1;

    suits.forEach(s => {
      const e = this.evaluateBotHandStrength(playerId, s);
      if (e > maxEval) {
        maxEval = e;
        bestSuit = s;
      }
    });

    return bestSuit;
  }

  private evaluateBotPlay(playerId: string): number {
    const hand = this.room.hands[playerId];
    const trick = this.room.currentTrick;
    const trumpSuit = this.room.trumpSuit!;

    if (trick.length === 0) {
      // Leading strategy
      // 1. Lead King from A-K-Q
      for (const suit of ['H', 'D', 'C', 'S'] as Suit[]) {
        const sCards = hand.filter(c => c.suit === suit);
        const ranks = sCards.map(c => c.rank);
        if (ranks.includes('A') && ranks.includes('K') && ranks.includes('Q')) {
          return hand.findIndex(c => c.suit === suit && c.rank === 'K');
        }
      }
      // Default: longest side suit or low trump if defending high contract (simplified)
      return 0; 
    } else {
      // Following strategy
      const leadSuit = trick[0].card.suit;
      const followCards = hand.filter(c => c.suit === leadSuit);

      if (followCards.length > 0) {
        // Try to win cheaply
        return hand.indexOf(followCards[0]);
      } else {
        // Trump or discard
        const trumpCards = hand.filter(c => c.suit === trumpSuit);
        if (trumpCards.length > 0) {
           return hand.indexOf(trumpCards[0]);
        }
        return 0; // Discard first card
      }
    }
  }
}
