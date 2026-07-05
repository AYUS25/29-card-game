import { useState, useEffect, useRef } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from './firebase';
import { motion } from 'motion/react';
import {
  Card,
  Player,
  GameRoom,
  Suit,
  Rank,
  SUIT_NAMES,
  SUIT_SYMBOLS,
  SUIT_COLORS,
  createDeck,
  shuffleDeck,
  CARD_RANK_ORDER,
  HandHistoryItem,
  evaluateMarriage,
} from './types';
import { PlayingCard } from './components/PlayingCard';
import { SixScoreCard } from './components/SixScoreCard';
import { evaluateBotBid, botSelectTrumpSuit, getBotPlay, evaluateBotDouble, evaluateBotRedouble } from './lib/botAI';
import {
  createMultiplayerRoom,
  joinMultiplayerRoom,
  setPlayerReadyState,
  startMultiplayerGame,
  placeMultiplayerBid,
  selectMultiplayerTrump,
  playMultiplayerCard,
  revealMultiplayerTrump,
  resolveMultiplayerTrick,
  sendRoomChatMessage,
  leaveMultiplayerRoom,
  doubleMultiplayer,
  redoubleMultiplayer,
} from './lib/multiplayer';
import {
  playCardSound,
  playShuffleSound,
  playVictorySound,
  playDefeatSound,
  playTrumpRevealSound,
} from './lib/audio';
import {
  User as UserIcon,
  Users as UsersIcon,
  Bot as BotIcon,
  MessageCircle,
  Send,
  Volume2,
  VolumeX,
  X,
  Info,
  LogOut,
  Trophy,
  ChevronRight,
  ShieldAlert,
  Play,
  RotateCcw,
  Eye,
} from 'lucide-react';

const AVATARS = ['🦊', '🐻', '🦁', '🐼', '🐨', '🐰', '🐵', '🐯'];

export default function App() {
  // Personal Settings (saved in localStorage)
  const [userId, setUserId] = useState(() => {
    const saved = localStorage.getItem('29_user_id');
    if (saved) return saved;
    const fresh = 'u_' + Math.random().toString(36).substring(2, 9);
    localStorage.setItem('29_user_id', fresh);
    return fresh;
  });

  const [userName, setUserName] = useState(() => {
    const saved = localStorage.getItem('29_user_name');
    return saved || 'Player ' + Math.floor(1000 + Math.random() * 9000);
  });

  const [userAvatar, setUserAvatar] = useState(() => {
    const saved = localStorage.getItem('29_user_avatar');
    return saved || AVATARS[Math.floor(Math.random() * AVATARS.length)];
  });

  // Game configuration
  const [gameMode, setGameMode] = useState<'menu' | 'computer' | 'multiplayer_lobby' | 'multiplayer_table'>('menu');
  const [currentRoomId, setCurrentRoomId] = useState('');
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [soundEnabled, setSoundEnabled] = useState(() => {
    const saved = localStorage.getItem('29_sound_enabled');
    return saved !== null ? saved === 'true' : true;
  });
  const [chatOpen, setChatOpen] = useState(false);
  const [chatInput, setChatInput] = useState('');
  const [showRuleModal, setShowRuleModal] = useState(false);
  const [declareSingleHand, setDeclareSingleHand] = useState(false);
  const [showLastTrick, setShowLastTrick] = useState(false);
  const [doublePassed, setDoublePassed] = useState(false);

  // Multiplayer Room State
  const [roomState, setRoomState] = useState<GameRoom | null>(null);

  // Single Player Local State
  const [localRoom, setLocalRoom] = useState<GameRoom | null>(null);

  // Reset double passed state when starting a new hand (bidding/trump selection)
  useEffect(() => {
    const status = localRoom?.status || roomState?.status;
    if (status === 'bidding' || status === 'trump_selection') {
      setDoublePassed(false);
    }
  }, [localRoom?.status, roomState?.status]);

  // Keyboard accessibility bidding target
  const [kbdSelectedBid, setKbdSelectedBid] = useState<number>(16);

  const chatEndRef = useRef<HTMLDivElement>(null);

  // Save profile and settings changes to storage
  useEffect(() => {
    localStorage.setItem('29_user_name', userName);
    localStorage.setItem('29_user_avatar', userAvatar);
  }, [userName, userAvatar]);

  useEffect(() => {
    localStorage.setItem('29_sound_enabled', String(soundEnabled));
  }, [soundEnabled]);

  // Sync scroll on new chat message
  useEffect(() => {
    if (chatOpen) {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [roomState?.messages, localRoom?.messages, chatOpen]);

  // Firestore Room Realtime Listener
  useEffect(() => {
    if (!currentRoomId || (gameMode !== 'multiplayer_lobby' && gameMode !== 'multiplayer_table')) return;

    const unsubscribe = onSnapshot(
      doc(db, 'rooms', currentRoomId.toUpperCase()),
      (snap) => {
        if (snap.exists()) {
          const room = snap.data() as GameRoom;
          setRoomState(room);
          if (room.status === 'waiting') {
            setGameMode('multiplayer_lobby');
          } else {
            setGameMode('multiplayer_table');
          }
        } else {
          setErrorMsg('Room was closed or not found.');
          setGameMode('menu');
          setCurrentRoomId('');
        }
      },
      (err) => {
        console.error('Firestore listener error:', err);
      }
    );

    return () => unsubscribe();
  }, [currentRoomId, gameMode]);

  // --- AUTOMATED BOT LOGIC (Single Player & Host of Multi) ---
  // In single player, we are the only client and resolve bot actions.
  // We can manage the localRoom state loop easily.
  useEffect(() => {
    if (gameMode !== 'computer' || !localRoom) return;
    const room = localRoom;
    if (room.status === 'ended') return;

    // Get current turn player
    const currentTurnPlayer = room.players[room.currentPlayerIndex];
    if (!currentTurnPlayer || !currentTurnPlayer.isBot) return;

    const delay = 1000 + Math.random() * 800;

    // 1. Bot Bidding Turn
    if (room.status === 'bidding') {
      const timer = setTimeout(() => {
        const botHand = room.hands[currentTurnPlayer.id]?.slice(0, 4) || [];
        const botBid = evaluateBotBid(botHand, room.currentBid, room.highestBidderId);

        const updatedBids = [...room.bids, {
          playerId: currentTurnPlayer.id,
          playerName: currentTurnPlayer.name,
          bid: botBid === '29' ? 29 : botBid
        }];

        let nextConsecutivePass = room.consecutivePassCount;
        let nextCurrentBid = room.currentBid;
        let nextHighestBidderId = room.highestBidderId;
        let nextHighestBidderIndex = room.highestBidderIndex;

        if (botBid === 'pass') {
          nextConsecutivePass++;
        } else {
          nextConsecutivePass = 0;
          nextCurrentBid = botBid;
          nextHighestBidderId = currentTurnPlayer.id;
          nextHighestBidderIndex = currentTurnPlayer.seatIndex;
        }

        let nextBidIndex = (room.bidIndex + 1) % 4;
        const passedPlayerIds = new Set(
          updatedBids.filter(b => b.bid === 'pass').map(b => b.playerId)
        );

        const biddingEnded = passedPlayerIds.size === 3;
        let nextStatus = room.status;
        const messages = [...room.messages];

        messages.push({
          id: `bot-bid-${Date.now()}`,
          senderId: 'system',
          senderName: 'System',
          text: `${currentTurnPlayer.name} ${botBid === 'pass' ? 'passed' : `bid ${botBid}`}`,
          timestamp: Date.now(),
        });

        if (biddingEnded) {
          nextStatus = 'trump_selection';
          if (!nextHighestBidderId) {
            // Dealer forced to bid 16
            const dealer = room.players[room.dealerIndex];
            nextHighestBidderId = dealer.id;
            nextHighestBidderIndex = dealer.seatIndex;
            nextCurrentBid = 16;
            messages.push({
              id: `forced-bid-${Date.now()}`,
              senderId: 'system',
              senderName: 'System',
              text: `All passed. Dealer ${dealer.name} is forced to bid 16.`,
              timestamp: Date.now(),
            });
          } else {
            const winnerName = room.players.find(p => p.id === nextHighestBidderId)?.name || 'Declarer';
            messages.push({
              id: `bid-win-${Date.now()}`,
              senderId: 'system',
              senderName: 'System',
              text: `Bidding ended. ${winnerName} won with ${nextCurrentBid}!`,
              timestamp: Date.now(),
            });
          }
          
          setLocalRoom({
            ...room,
            status: nextStatus,
            currentBid: nextCurrentBid,
            highestBidderId: nextHighestBidderId,
            highestBidderIndex: nextHighestBidderIndex,
            bids: updatedBids,
            currentPlayerIndex: nextHighestBidderIndex!,
            messages,
          });
        } else {
          while (passedPlayerIds.has(room.players[nextBidIndex].id)) {
            nextBidIndex = (nextBidIndex + 1) % 4;
          }
          setLocalRoom({
            ...room,
            bids: updatedBids,
            consecutivePassCount: nextConsecutivePass,
            currentPlayerIndex: nextBidIndex,
            bidIndex: nextBidIndex,
            currentBid: nextCurrentBid,
            highestBidderId: nextHighestBidderId,
            highestBidderIndex: nextHighestBidderIndex,
            messages,
          });
        }
      }, delay);
      return () => clearTimeout(timer);
    }

    // 2. Bot Selecting Trump
    if (room.status === 'trump_selection') {
      const timer = setTimeout(() => {
        const botHand = room.hands[currentTurnPlayer.id] || [];
        const selectedSuit = botSelectTrumpSuit(botHand);

        if (soundEnabled) playShuffleSound();

        const messages = [...room.messages];
        messages.push({
          id: `bot-trump-${Date.now()}`,
          senderId: 'system',
          senderName: 'System',
          text: `${currentTurnPlayer.name} has secretly selected the Trump Suit. Playing phase begins!`,
          timestamp: Date.now(),
        });

        const leadIndex = (room.dealerIndex + 1) % 4;

        setLocalRoom({
          ...room,
          status: 'playing',
          trumpSuit: selectedSuit,
          trumpRevealed: false,
          currentPlayerIndex: leadIndex,
          trickLeaderIndex: leadIndex,
          secondDealDone: true,
          currentTrick: [], 
          tricksWon: { NS: 0, EW: 0 },
          cardPointsWon: { NS: 0, EW: 0 },
          messages,
        });
      }, delay + 400);
      return () => clearTimeout(timer);
    }

    // 3. Bot Playing Trick Turn
    if (room.status === 'playing' && room.currentTrick.length < 4) {
      const timer = setTimeout(() => {
        const botHand = room.hands[currentTurnPlayer.id] || [];

        // Evaluate automated Bot Doubling/Redoubling
        const bidderTeam = room.highestBidderIndex !== null ? (room.highestBidderIndex % 2 === 0 ? 'NS' : 'EW') : null;
        const botTeam = currentTurnPlayer.seatIndex % 2 === 0 ? 'NS' : 'EW';
        const isOpponent = bidderTeam && botTeam !== bidderTeam;
        const isBidder = bidderTeam && botTeam === bidderTeam;

        // Bot Opponent can Double
        if (isOpponent && !room.isDoubled && !room.isRedoubled && room.tricksWon.NS === 0 && room.tricksWon.EW === 0 && room.currentTrick.length === 0) {
          const hasJack = botHand.some(c => c.rank === 'J');
          const hasNine = botHand.some(c => c.rank === '9');
          const shouldDouble = hasJack && (hasNine || Math.random() < 0.25);
          if (shouldDouble) {
            if (soundEnabled) playShuffleSound();
            const messages = [...room.messages];
            messages.push({
              id: `bot-double-${Date.now()}`,
              senderId: 'system',
              senderName: 'System',
              text: `⚠️ Bot opponent ${currentTurnPlayer.name} has DOUBLED the bid! Points are x2.`,
              timestamp: Date.now(),
            });
            setLocalRoom({
              ...room,
              isDoubled: true,
              doubledByTeam: botTeam,
              messages,
            });
            return;
          }
        }

        // Bot Bidder can Redouble
        if (isBidder && room.isDoubled && !room.isRedoubled && room.tricksWon.NS === 0 && room.tricksWon.EW === 0 && room.currentTrick.length === 0) {
          const hasJack = botHand.some(c => c.rank === 'J');
          const isHighBid = room.currentBid >= 18;
          const shouldRedouble = isHighBid || (hasJack && Math.random() < 0.35);
          if (shouldRedouble) {
            if (soundEnabled) playShuffleSound();
            const messages = [...room.messages];
            messages.push({
              id: `bot-redouble-${Date.now()}`,
              senderId: 'system',
              senderName: 'System',
              text: `🔥 Bot bidder ${currentTurnPlayer.name} has REDOUBLED (4x)! Points are x4.`,
              timestamp: Date.now(),
            });
            setLocalRoom({
              ...room,
              isRedoubled: true,
              messages,
            });
            return;
          }
        }

        const firstCardInTrick = room.currentTrick[0]?.card;
        const ledSuit = firstCardInTrick ? firstCardInTrick.suit : null;

        const playedCards: Card[] = [];
        const allCards = createDeck();
        const currentHandsCards: Card[] = [];
        Object.keys(room.hands).forEach(pid => {
          const pHand = room.hands[pid];
          if (Array.isArray(pHand)) {
            currentHandsCards.push(...(pHand as Card[]));
          }
        });
        const currentHandsIds = new Set(currentHandsCards.map(c => c.id));
        allCards.forEach(c => {
          if (!currentHandsIds.has(c.id)) {
            playedCards.push(c);
          }
        });

        const botDecision = getBotPlay(
          botHand,
          room.currentTrick,
          ledSuit,
          room.trumpSuit,
          room.trumpRevealed,
          playedCards,
          currentTurnPlayer.seatIndex,
          room.highestBidderIndex,
          (currentTurnPlayer.seatIndex + 2) % 4
        );

        if (botDecision.askForTrump && !room.trumpRevealed) {
          if (soundEnabled) playTrumpRevealSound();
          const messages = [...room.messages];
          messages.push({
            id: `bot-reveal-${Date.now()}`,
            senderId: 'system',
            senderName: 'System',
            text: `🚨 ${currentTurnPlayer.name} asked for Trump! Trump Suit revealed as ${SUIT_SYMBOLS[room.trumpSuit!] || room.trumpSuit} (${SUIT_NAMES[room.trumpSuit!]})`,
            timestamp: Date.now(),
          });

          // Perform reveal and let the bot play after a split second
          setLocalRoom(prev => {
            if (!prev) return null;
            const freshHand = prev.hands[currentTurnPlayer.id] || [];
            
            // Re-evaluate hand now that trump is revealed. Bot must play a trump if they have it
            const freshTrumps = freshHand.filter(c => c.suit === prev.trumpSuit);
            let finalCard = botDecision.card;
            if (freshTrumps.length > 0) {
              freshTrumps.sort((a, b) => a.order - b.order);
              finalCard = freshTrumps[0]; // Play lowest trump that wins or lowest trump
            }

            const nextHand = freshHand.filter(c => c.id !== finalCard.id);
            if (soundEnabled) playCardSound();

            const marriage = evaluateMarriage(prev.highestBidderId || '', prev.players, prev.hands, prev.trumpSuit!);
            let updatedBid = prev.currentBid;
            const localMessages = [...messages];
            if (marriage.type !== 'none') {
              updatedBid = Math.max(11, Math.min(28, prev.currentBid + marriage.adjustment));
              localMessages.push({
                id: `marriage-${Date.now()}`,
                senderId: 'system',
                senderName: 'System',
                text: marriage.type === 'bidder'
                  ? `👑 Marriage Declared! Bidder ${marriage.holderName} holds both King & Queen of Trump (${SUIT_SYMBOLS[prev.trumpSuit!] || prev.trumpSuit}). Target bid reduced by 4 points (from ${prev.currentBid} to ${updatedBid})!`
                  : `👑 Marriage Declared by Opponent! ${marriage.holderName} holds both King & Queen of Trump (${SUIT_SYMBOLS[prev.trumpSuit!] || prev.trumpSuit}). Bidder team target bid increased by 4 points (from ${prev.currentBid} to ${updatedBid})!`,
                timestamp: Date.now() + 1,
              });
            }

            let nextPlayerIndex = (prev.currentPlayerIndex + 1) % 4;
            if (prev.isSingleHand && prev.highestBidderIndex !== null) {
              const partnerSeatIndex = (prev.highestBidderIndex + 2) % 4;
              if (nextPlayerIndex === partnerSeatIndex) {
                nextPlayerIndex = (nextPlayerIndex + 1) % 4;
              }
            }

            return {
              ...prev,
              trumpRevealed: true,
              trumpRevealedBySeat: currentTurnPlayer.seatIndex,
              currentPlayerIndex: nextPlayerIndex,
              currentBid: updatedBid,
              currentTrick: [...prev.currentTrick, {
                playerId: currentTurnPlayer.id,
                seatIndex: currentTurnPlayer.seatIndex,
                card: finalCard
              }],
              hands: { ...prev.hands, [currentTurnPlayer.id]: nextHand },
              messages: localMessages,
            };
          });
        } else {
          // Play card directly
          if (soundEnabled) playCardSound();
          const nextHand = botHand.filter(c => c.id !== botDecision.card.id);

          let nextPlayerIndex = (room.currentPlayerIndex + 1) % 4;
          if (room.isSingleHand && room.highestBidderIndex !== null) {
            const partnerSeatIndex = (room.highestBidderIndex + 2) % 4;
            if (nextPlayerIndex === partnerSeatIndex) {
              nextPlayerIndex = (nextPlayerIndex + 1) % 4;
            }
          }

          setLocalRoom({
            ...room,
            currentPlayerIndex: nextPlayerIndex,
            currentTrick: [...room.currentTrick, {
              playerId: currentTurnPlayer.id,
              seatIndex: currentTurnPlayer.seatIndex,
              card: botDecision.card
            }],
            hands: { ...room.hands, [currentTurnPlayer.id]: nextHand },
          });
        }
      }, delay + 200);
      return () => clearTimeout(timer);
    }
  }, [localRoom, gameMode]);

  // 4. Automated Trick Resolution after 4 Cards Played (Single Player vs Bots)
  useEffect(() => {
    if (gameMode !== 'computer' || !localRoom) return;
    const requiredTrickLength = localRoom.isSingleHand ? 3 : 4;
    if (localRoom.currentTrick.length !== requiredTrickLength) return;

    const timer = setTimeout(() => {
      const room = localRoom;
      const trick = room.currentTrick;
      const ledSuit = trick[0].card.suit;
      const trumpRevealed = room.trumpRevealed;
      const trumpSuit = room.trumpSuit;

      // Evaluate trick winner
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

      const trickPoints = trick.reduce((sum, p) => sum + p.card.points, 0);
      const nextTricksWon = { ...room.tricksWon, [winnerTeam]: room.tricksWon[winnerTeam] + 1 };
      const nextCardPointsWon = { ...room.cardPointsWon, [winnerTeam]: room.cardPointsWon[winnerTeam] + trickPoints };

      const totalTricksPlayed = nextTricksWon.NS + nextTricksWon.EW;
      const messages = [...room.messages];

      // --- TRUMP REVEAL CONSTRAINT ---
      // If we are starting the 8th (last) trick and trump is not revealed, cancel match
      if (totalTricksPlayed === 7 && !room.trumpRevealed) {
        messages.push({
          id: `trump-deadline-fail-${Date.now()}`,
          senderId: 'system',
          senderName: 'System',
          text: `🚫 Match Cancelled! Trump was not revealed before the last trick.`,
          timestamp: Date.now(),
        });
        setLocalRoom({
          ...room,
          status: 'ended',
          messages,
        });
        return;
      }

      let nextLastTrickWinnerIndex = room.lastTrickWinnerIndex;
      let status = room.status;

      messages.push({
        id: `trick-win-${Date.now()}`,
        senderId: 'system',
        senderName: 'System',
        text: `Trick won by ${winnerPlayer.name} with ${winningPlay.card.rank}${SUIT_SYMBOLS[winningPlay.card.suit]} (+${trickPoints} pts)`,
        timestamp: Date.now(),
      });

      const bidderTeam: 'NS' | 'EW' = room.highestBidderIndex! % 2 === 0 ? 'NS' : 'EW';
      const opponentTeam: 'NS' | 'EW' = bidderTeam === 'NS' ? 'EW' : 'NS';

      // --- SINGLE HAND CHALLENGE EVALUATION (COMPUTER MODE) ---
      if (room.isSingleHand) {
        if (winnerTeam !== bidderTeam) {
          // Failure! Opponent won a trick!
          let multiplier = 1;
          if (room.isRedoubled) multiplier = 4;
          else if (room.isDoubled) multiplier = 2;
          
          const ptsLoss = 3 * multiplier;
          
          const updatedMatchPoints = { ...room.matchPoints };
          // User: "that must happen to my teams score card only not the opponents score card is affected"
          updatedMatchPoints[bidderTeam] -= ptsLoss;

          messages.push({
            id: `single-hand-fail-${Date.now()}`,
            senderId: 'system',
            senderName: 'System',
            text: `❌ Single Hand FAILED! Opponents (${opponentTeam}) won a trick. Team ${bidderTeam} loses ${ptsLoss} game points!`,
            timestamp: Date.now() + 1,
          });

          const handHistoryItem: HandHistoryItem = {
            bidderTeam,
            targetBid: room.currentBid,
            pointsNS: nextCardPointsWon.NS,
            pointsEW: nextCardPointsWon.EW,
            winner: opponentTeam,
            pointsChange: -ptsLoss,
          };
          const nextHandHistory = [...room.handHistory, handHistoryItem];

          const matchWonNS = updatedMatchPoints.NS >= 6;
          const matchWonEW = updatedMatchPoints.EW >= 6;

          status = 'ended';
          if (soundEnabled) playDefeatSound();

          if (matchWonNS || matchWonEW) {
            messages.push({
              id: `match-won-${Date.now()}`,
              senderId: 'system',
              senderName: 'System',
              text: `🏆 Match Over! Team ${matchWonNS ? 'North-South' : 'East-West'} wins the game!`,
              timestamp: Date.now() + 2,
            });
          }

          setLocalRoom({
            ...room,
            status,
            tricksWon: nextTricksWon,
            cardPointsWon: nextCardPointsWon,
            lastTrickWinnerIndex: winnerSeatIndex,
            matchPoints: updatedMatchPoints,
            handHistory: nextHandHistory,
            messages,
          });
          return;
        } else if (totalTricksPlayed === 8) {
          // Success! Bidder won all 8 tricks alone!
          let multiplier = 1;
          if (room.isRedoubled) multiplier = 4;
          else if (room.isDoubled) multiplier = 2;
          
          const ptsWin = 3 * multiplier;

          const updatedMatchPoints = { ...room.matchPoints };
          updatedMatchPoints[bidderTeam] += ptsWin;

          messages.push({
            id: `single-hand-success-${Date.now()}`,
            senderId: 'system',
            senderName: 'System',
            text: `👑 Single Hand SUCCESS! The bidder won all 8 tricks alone! Team ${bidderTeam} receives +${ptsWin} game points!`,
            timestamp: Date.now() + 1,
          });

          const handHistoryItem: HandHistoryItem = {
            bidderTeam,
            targetBid: room.currentBid,
            pointsNS: nextCardPointsWon.NS,
            pointsEW: nextCardPointsWon.EW,
            winner: bidderTeam,
            pointsChange: ptsWin,
          };
          const nextHandHistory = [...room.handHistory, handHistoryItem];

          const matchWonNS = updatedMatchPoints.NS >= 6;
          const matchWonEW = updatedMatchPoints.EW >= 6;

          status = 'ended';
          if (soundEnabled) playVictorySound();

          if (matchWonNS || matchWonEW) {
            messages.push({
              id: `match-won-${Date.now()}`,
              senderId: 'system',
              senderName: 'System',
              text: `🏆 Match Over! Team ${matchWonNS ? 'North-South' : 'East-West'} wins the game!`,
              timestamp: Date.now() + 2,
            });
          }

          setLocalRoom({
            ...room,
            status,
            tricksWon: nextTricksWon,
            cardPointsWon: nextCardPointsWon,
            lastTrickWinnerIndex: winnerSeatIndex,
            matchPoints: updatedMatchPoints,
            handHistory: nextHandHistory,
            messages,
          });
          return;
        } else {
          // Continue playing next trick
          setLocalRoom({
            ...room,
            currentTrick: [],
            lastTrick: trick,
            currentPlayerIndex: winnerSeatIndex,
            trickLeaderIndex: winnerSeatIndex,
            tricksWon: nextTricksWon,
            cardPointsWon: nextCardPointsWon,
            messages,
          });
          return;
        }
      }

      // --- NORMAL 4-PLAYER ROUND EVALUATION (COMPUTER MODE) ---
      if (totalTricksPlayed === 8) {
        // Last trick wins +1 card point
        nextCardPointsWon[winnerTeam] += 1;
        nextLastTrickWinnerIndex = winnerSeatIndex;

        messages.push({
          id: `last-trick-${Date.now()}`,
          senderId: 'system',
          senderName: 'System',
          text: `Last trick won by ${winnerPlayer.name} (+1 bonus pt).`,
          timestamp: Date.now(),
        });

        // Resolve Match & Hand
        const targetBid = room.currentBid;
        const finalPointsNS = nextCardPointsWon.NS;
        const finalPointsEW = nextCardPointsWon.EW;
        const bidderPoints = bidderTeam === 'NS' ? finalPointsNS : finalPointsEW;

        const bidderSucceeded = bidderPoints >= targetBid;
        const winningTeam: 'NS' | 'EW' = bidderSucceeded ? bidderTeam : (bidderTeam === 'NS' ? 'EW' : 'NS');

        const updatedMatchPoints = { ...room.matchPoints };
        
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

        if (bidderSucceeded) {
          updatedMatchPoints[bidderTeam] += pointsChange;
        } else {
          // User: "that must happen to my teams score card only not the opponents score card is affected"
          updatedMatchPoints[bidderTeam] -= pointsChange;
        }

        const handHistoryItem: HandHistoryItem = {
          bidderTeam,
          targetBid,
          pointsNS: finalPointsNS,
          pointsEW: finalPointsEW,
          winner: winningTeam,
          pointsChange: bidderSucceeded ? pointsChange : -pointsChange,
        };

        const nextHandHistory = [...room.handHistory, handHistoryItem];

        messages.push({
          id: `hand-res-${Date.now()}`,
          senderId: 'system',
          senderName: 'System',
          text: `Hand Complete! Team ${bidderTeam} bid ${targetBid} and got ${bidderPoints} points. ${bidderSucceeded ? 'Bid Met!' : 'Bid Failed!'} Team ${bidderTeam} score ${bidderSucceeded ? '+' : '-'}${pointsChange}.`,
          timestamp: Date.now() + 2,
        });

        const matchWonNS = updatedMatchPoints.NS >= 6;
        const matchWonEW = updatedMatchPoints.EW >= 6;

        if (matchWonNS || matchWonEW) {
          status = 'ended';
          if (soundEnabled) {
            if ((matchWonNS && winnerTeam === 'NS') || (matchWonEW && winnerTeam === 'EW')) {
              playVictorySound();
            } else {
              playDefeatSound();
            }
          }
          messages.push({
            id: `match-won-${Date.now()}`,
            senderId: 'system',
            senderName: 'System',
            text: `🏆 Match Over! Team ${matchWonNS ? 'North-South' : 'East-West'} wins the game!`,
            timestamp: Date.now(),
          });
        } else {
          status = 'ended'; // Stop to show transition card, then next deal button can be triggered
        }

        setLocalRoom({
          ...room,
          status,
          tricksWon: nextTricksWon,
          cardPointsWon: nextCardPointsWon,
          lastTrickWinnerIndex: nextLastTrickWinnerIndex,
          matchPoints: updatedMatchPoints,
          handHistory: nextHandHistory,
          messages,
        });
      } else {
        setLocalRoom({
          ...room,
          currentTrick: [],
          lastTrick: trick,
          currentPlayerIndex: winnerSeatIndex,
          trickLeaderIndex: winnerSeatIndex,
          tricksWon: nextTricksWon,
          cardPointsWon: nextCardPointsWon,
          messages,
        });
      }
    }, 2000);
    return () => clearTimeout(timer);
  }, [localRoom, gameMode]);

  // --- AUTOMATED TRICK RESOLUTION FOR MULTIPLAYER ---
  // If we are the ROOM CREATOR in a multiplayer game, we resolve tricks to keep sync authoritative
  useEffect(() => {
    if (gameMode !== 'multiplayer_table' || !roomState) return;
    if (roomState.creatorId !== userId) return; // Only host handles automatic trick evaluation
    if (roomState.currentTrick.length !== 4) return;

    const timer = setTimeout(() => {
      resolveMultiplayerTrick(roomState.roomId).catch((err) =>
        console.error('Failed to resolve multiplayer trick:', err)
      );
    }, 2000);

    return () => clearTimeout(timer);
  }, [roomState?.currentTrick, gameMode, roomState?.creatorId, userId, roomState?.roomId]);

  // --- AUTOMATED BOT LOGIC FOR MULTIPLAYER (Executed solely by Room Creator/Host) ---
  useEffect(() => {
    if (gameMode !== 'multiplayer_table' || !roomState) return;
    if (roomState.creatorId !== userId) return; // Host executes bots
    if (roomState.status === 'ended') return;

    const currentTurnPlayer = roomState.players[roomState.currentPlayerIndex];
    if (!currentTurnPlayer || !currentTurnPlayer.isBot) return;

    const delay = 1200 + Math.random() * 800;

    // 1. Bot Bidding Turn
    if (roomState.status === 'bidding') {
      const timer = setTimeout(() => {
        const botHand = roomState.hands[currentTurnPlayer.id] || [];
        const botBid = evaluateBotBid(
          botHand, 
          roomState.currentBid, 
          roomState.highestBidderId, 
          currentTurnPlayer.id, 
          roomState.dealerIndex, 
          roomState.players
        );

        placeMultiplayerBid(roomState.roomId, currentTurnPlayer.id, botBid === '29' ? 29 : botBid).catch(err =>
          console.error('Failed to place bot multiplayer bid:', err)
        );
      }, delay);
      return () => clearTimeout(timer);
    }

    // 2. Bot Choosing Trump Suit
    if (roomState.status === 'trump_selection') {
      const timer = setTimeout(() => {
        const botHand = roomState.hands[currentTurnPlayer.id] || [];
        const selectedSuit = botSelectTrumpSuit(botHand);

        selectMultiplayerTrump(roomState.roomId, selectedSuit, false, null).catch(err =>
          console.error('Failed to select bot multiplayer trump:', err)
        );
      }, delay);
      return () => clearTimeout(timer);
    }

    // 3. Bot Playing Card Turn
    if (roomState.status === 'playing' && roomState.currentTrick.length < 4) {
      const timer = setTimeout(() => {
        const botHand = roomState.hands[currentTurnPlayer.id] || [];

        // Evaluate automated Bot Doubling/Redoubling for Multiplayer
        const bidderTeam = roomState.highestBidderIndex !== null ? (roomState.highestBidderIndex % 2 === 0 ? 'NS' : 'EW') : null;
        const botTeam = currentTurnPlayer.seatIndex % 2 === 0 ? 'NS' : 'EW';
        const isOpponent = bidderTeam && botTeam !== bidderTeam;
        const isBidder = bidderTeam && botTeam === bidderTeam;

        // Bot Opponent can Double
        if (isOpponent && !roomState.isDoubled && !roomState.isRedoubled && roomState.tricksWon.NS === 0 && roomState.tricksWon.EW === 0 && roomState.currentTrick.length === 0) {
          const shouldDouble = evaluateBotDouble(botHand, roomState.trumpSuit!, roomState.currentBid);
          
          if (shouldDouble) {
            doubleMultiplayer(roomState.roomId, botTeam).catch(err =>
              console.error('Failed to bot double multiplayer:', err)
            );
            return;
          }
        }

        // Bot Bidder can Redouble
        if (isBidder && roomState.isDoubled && !roomState.isRedoubled && roomState.tricksWon.NS === 0 && roomState.tricksWon.EW === 0 && roomState.currentTrick.length === 0) {
          const shouldRedouble = evaluateBotRedouble(botHand, roomState.trumpSuit!, roomState.currentBid);
          
          if (shouldRedouble) {
            redoubleMultiplayer(roomState.roomId).catch(err =>
              console.error('Failed to bot redouble multiplayer:', err)
            );
            return;
          }
        }

        const firstCardInTrick = roomState.currentTrick[0]?.card;
        const ledSuit = firstCardInTrick ? firstCardInTrick.suit : null;

        // Gather played cards for card-tracking memory
        const playedCards: Card[] = [];
        const allCards = createDeck();
        const currentHandsCards: Card[] = [];
        Object.keys(roomState.hands).forEach(pid => {
          const pHand = roomState.hands[pid];
          if (Array.isArray(pHand)) {
            currentHandsCards.push(...(pHand as Card[]));
          }
        });
        const currentHandsIds = new Set(currentHandsCards.map(c => c.id));
        allCards.forEach(c => {
          if (!currentHandsIds.has(c.id)) {
            playedCards.push(c);
          }
        });

        const botDecision = getBotPlay(
          botHand,
          roomState.currentTrick,
          ledSuit,
          roomState.trumpSuit,
          roomState.trumpRevealed,
          playedCards,
          currentTurnPlayer.seatIndex,
          roomState.highestBidderIndex,
          (currentTurnPlayer.seatIndex + 2) % 4
        );

        if (botDecision.askForTrump && !roomState.trumpRevealed) {
          revealMultiplayerTrump(roomState.roomId, currentTurnPlayer.id).catch(err =>
            console.error('Failed to reveal bot multiplayer trump:', err)
          );
        } else {
          playMultiplayerCard(roomState.roomId, currentTurnPlayer.id, botDecision.card.id).catch(err =>
            console.error('Failed to play bot multiplayer card:', err)
          );
        }
      }, delay);
      return () => clearTimeout(timer);
    }
  }, [roomState, gameMode, userId]);

  // Handle local player card click
  const handleCardClick = (card: Card) => {
    if (soundEnabled) playCardSound();

    if (gameMode === 'computer' && localRoom) {
      const myId = userId;
      const myHand = localRoom.hands[myId] || [];
      const nextHand = myHand.filter(c => c.id !== card.id);

      const nextTrick = [...localRoom.currentTrick, {
        playerId: myId,
        seatIndex: 0,
        card,
      }];

      let nextPlayerIndex = (localRoom.currentPlayerIndex + 1) % 4;
      if (localRoom.isSingleHand && localRoom.highestBidderIndex !== null) {
        const partnerSeatIndex = (localRoom.highestBidderIndex + 2) % 4;
        if (nextPlayerIndex === partnerSeatIndex) {
          nextPlayerIndex = (nextPlayerIndex + 1) % 4;
        }
      }

      setLocalRoom({
        ...localRoom,
        currentPlayerIndex: nextPlayerIndex,
        currentTrick: nextTrick,
        hands: { ...localRoom.hands, [myId]: nextHand },
      });
    } else if (gameMode === 'multiplayer_table' && roomState) {
      playMultiplayerCard(roomState.roomId, userId, card.id).catch((err) =>
        console.error('Failed to play card in multiplayer:', err)
      );
    }
  };

  // Check if card is playable under 29 rules
  const getPlayableStatus = (card: Card, activeRoom: GameRoom | null): boolean => {
    if (!activeRoom || activeRoom.currentPlayerIndex !== activeRoom.players.find(p => p.id === userId)?.seatIndex) {
      return false; // Not my turn
    }

    const maxTrickSize = activeRoom.isSingleHand ? 3 : 4;
    if (activeRoom.status !== 'playing' || activeRoom.currentTrick.length === maxTrickSize) {
      return false;
    }

    const myHand = activeRoom.hands[userId] || [];
    const isFirstCard = activeRoom.currentTrick.length === 0;

    if (isFirstCard) {
      return true; // Leading player can play any card
    }

    const firstPlay = activeRoom.currentTrick[0];
    const ledSuit = firstPlay.card.suit;

    const hasLedSuit = myHand.some(c => c.suit === ledSuit);
    if (hasLedSuit) {
      return card.suit === ledSuit; // Must follow suit
    }

    // Void in led suit
    if (activeRoom.trumpRevealed) {
      return true; // Trump already revealed, play any card
    }

    // Trump not revealed yet. Can play any card or ask to reveal first.
    return true;
  };

  const handleAskForTrump = () => {
    if (soundEnabled) playTrumpRevealSound();

    if (gameMode === 'computer' && localRoom) {
      const myPlayer = localRoom.players.find(p => p.id === userId);
      const messages = [...localRoom.messages];
      messages.push({
        id: `reveal-${Date.now()}`,
        senderId: 'system',
        senderName: 'System',
        text: `🚨 ${myPlayer?.name || 'You'} asked for Trump! Trump Suit revealed as ${SUIT_SYMBOLS[localRoom.trumpSuit!] || localRoom.trumpSuit} (${SUIT_NAMES[localRoom.trumpSuit!]})`,
        timestamp: Date.now(),
      });

      const marriage = evaluateMarriage(localRoom.highestBidderId || '', localRoom.players, localRoom.hands, localRoom.trumpSuit!);
      let updatedBid = localRoom.currentBid;
      if (marriage.type !== 'none') {
        updatedBid = Math.max(16, Math.min(28, localRoom.currentBid + marriage.adjustment));
        messages.push({
          id: `marriage-${Date.now()}`,
          senderId: 'system',
          senderName: 'System',
          text: marriage.type === 'bidder'
            ? `👑 Marriage Declared! Bidder ${marriage.holderName} holds both King & Queen of Trump (${SUIT_SYMBOLS[localRoom.trumpSuit!] || localRoom.trumpSuit}). Target bid reduced by 4 points (from ${localRoom.currentBid} to ${updatedBid})!`
            : `👑 Marriage Declared by Opponent! ${marriage.holderName} holds both King & Queen of Trump (${SUIT_SYMBOLS[localRoom.trumpSuit!] || localRoom.trumpSuit}). Bidder team target bid increased by 4 points (from ${localRoom.currentBid} to ${updatedBid})!`,
          timestamp: Date.now() + 1,
        });
      }

      // Check if opponents have any trump cards
      const bidderTeam = localRoom.players.find(p => p.id === localRoom.highestBidderId)?.team;
      const opponentTeam = bidderTeam === 'NS' ? 'EW' : 'NS';
      const opponents = localRoom.players.filter(p => p.team === opponentTeam);
      
      let opponentHasTrump = false;
      for (const opp of opponents) {
        const hand = localRoom.hands[opp.id] || [];
        if (hand.some(c => c.suit === localRoom.trumpSuit)) {
          opponentHasTrump = true;
          break;
        }
      }

      if (!opponentHasTrump) {
        messages.push({
          id: `void-trump-${Date.now()}`,
          senderId: 'system',
          senderName: 'System',
          text: `🛑 Opposing team has NO trump cards at all! The hand is voided and will be restarted.`,
          timestamp: Date.now() + 2,
        });

        // Restart hand
        setTimeout(() => {
          setLocalRoom(prev => {
            if (!prev) return prev;
            const nextDealerIndex = (prev.dealerIndex + 1) % 4;
            return {
              ...prev,
              status: 'waiting',
              messages: [...prev.messages, {
                id: `next-hand-${Date.now()}`,
                senderId: 'system',
                senderName: 'System',
                text: `Setting up next hand. Dealer rotates to ${prev.players[nextDealerIndex].name}.`,
                timestamp: Date.now(),
              }],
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
            };
          });
        }, 3000);
      }

      setLocalRoom({
        ...localRoom,
        trumpRevealed: true,
        trumpRevealedBySeat: 0,
        currentBid: updatedBid,
        messages,
      });
    } else if (gameMode === 'multiplayer_table' && roomState) {
      revealMultiplayerTrump(roomState.roomId, userId).catch((err) =>
        console.error('Failed to reveal trump:', err)
      );
    }
  };

  // Start single player vs bots
  const handleStartVsComputer = () => {
    setErrorMsg('');
    setSuccessMsg('');
    if (soundEnabled) playShuffleSound();

    const deck = shuffleDeck(createDeck());
    const hands: { [playerId: string]: Card[] } = {};

    // Deal 4 cards to each player
    const players: Player[] = [
      { id: userId, name: userName, avatar: userAvatar, ready: true, team: 'NS', seatIndex: 0, isBot: false },
      { id: 'bot_west', name: 'Bot West 🤖', avatar: '🦁', ready: true, team: 'EW', seatIndex: 1, isBot: true },
      { id: 'bot_north', name: 'Bot North 🤖 (Partner)', avatar: '🐼', ready: true, team: 'NS', seatIndex: 2, isBot: true },
      { id: 'bot_east', name: 'Bot East 🤖', avatar: '🐯', ready: true, team: 'EW', seatIndex: 3, isBot: true },
    ];

    players.forEach((p, idx) => {
      hands[p.id] = deck.slice(idx * 4, idx * 4 + 4);
    });

    const remainingDeck = deck.slice(16);
    hands['deck_pool'] = remainingDeck;

    const dealerIndex = 0;
    const startPlayerIndex = (dealerIndex + 1) % 4;

    const initialRoom: GameRoom = {
      roomId: 'LOCAL_BOTS',
      createdAt: Date.now(),
      status: 'bidding',
      creatorId: userId,
      players,
      dealerIndex,
      currentPlayerIndex: startPlayerIndex,
      currentBid: 15, // Absolute minimum floor (first bid must be 16)
      highestBidderId: null,
      highestBidderIndex: null,
      trumpSuit: null,
      trumpRevealed: false,
      trumpRevealedBySeat: null,
      firstDealDone: true,
      secondDealDone: false,
      bids: [],
      consecutivePassCount: 0,
      biddingOrder: players.map(p => p.id),
      bidIndex: startPlayerIndex,
      hands,
      currentTrick: [], 
      trickLeaderIndex: 0,
      tricksWon: { NS: 0, EW: 0 },
      cardPointsWon: { NS: 0, EW: 0 },
      lastTrickWinnerIndex: null,
      matchPoints: { NS: 0, EW: 0 },
      handHistory: [],
      messages: [
        {
          id: 'init-computer',
          senderId: 'system',
          senderName: 'System',
          text: 'Match started! First 4 cards dealt. Good luck!',
          timestamp: Date.now(),
        },
      ],
    };

    setLocalRoom(initialRoom);
    setGameMode('computer');
  };

  const handleNextLocalHand = () => {
    if (!localRoom) return;
    if (soundEnabled) playShuffleSound();

    const deck = shuffleDeck(createDeck());
    const hands: { [playerId: string]: Card[] } = {};

    localRoom.players.forEach((p, idx) => {
      hands[p.id] = deck.slice(idx * 4, idx * 4 + 4);
    });
    hands['deck_pool'] = deck.slice(16);

    const nextDealerIndex = (localRoom.dealerIndex + 1) % 4;
    const startPlayerIndex = (nextDealerIndex + 1) % 4;

    setLocalRoom({
      ...localRoom,
      status: 'bidding',
      dealerIndex: nextDealerIndex,
      currentPlayerIndex: startPlayerIndex,
      currentBid: 15, // Absolute minimum floor (first bid must be 16)
      highestBidderId: null,
      highestBidderIndex: null,
      trumpSuit: null,
      trumpRevealed: false,
      trumpRevealedBySeat: null,
      firstDealDone: true,
      secondDealDone: false,
      bids: [],
      consecutivePassCount: 0,
      biddingOrder: localRoom.players.map(p => p.id),
      bidIndex: startPlayerIndex,
      hands,
      currentTrick: [], 
      trickLeaderIndex: 0,
      tricksWon: { NS: 0, EW: 0 },
      cardPointsWon: { NS: 0, EW: 0 },
      lastTrickWinnerIndex: null,
      messages: [
        {
          id: `next-deal-${Date.now()}`,
          senderId: 'system',
          senderName: 'System',
          text: `Round Complete. Next hand starting! Dealer rotates to ${localRoom.players[nextDealerIndex].name}`,
          timestamp: Date.now(),
        },
      ],
    });
  };

  // Human places a bid in single player
  const handleLocalPlaceBid = (bid: number | 'pass') => {
    if (!localRoom) return;
    const myId = userId;
    const myPlayer = localRoom.players.find(p => p.id === myId);
    if (!myPlayer) return;

    const updatedBids = [...localRoom.bids, {
      playerId: myId,
      playerName: myPlayer.name,
      bid,
    }];

    let nextConsecutivePass = localRoom.consecutivePassCount;
    let nextCurrentBid = localRoom.currentBid;
    let nextHighestBidderId = localRoom.highestBidderId;
    let nextHighestBidderIndex = localRoom.highestBidderIndex;

    if (bid === 'pass') {
      nextConsecutivePass++;
    } else {
      nextConsecutivePass = 0;
      nextCurrentBid = bid;
      nextHighestBidderId = myId;
      nextHighestBidderIndex = myPlayer.seatIndex;
    }

    let nextBidIndex = (localRoom.bidIndex + 1) % 4;
    const passedPlayerIds = new Set(
      updatedBids.filter(b => b.bid === 'pass').map(b => b.playerId)
    );

    const biddingEnded = passedPlayerIds.size === 3;
    let nextStatus = localRoom.status;
    const messages = [...localRoom.messages];

    messages.push({
      id: `bid-${Date.now()}`,
      senderId: 'system',
      senderName: 'System',
      text: `${myPlayer.name} ${bid === 'pass' ? 'passed' : `bid ${bid}`}`,
      timestamp: Date.now(),
    });

    if (biddingEnded) {
      nextStatus = 'trump_selection';
      
      // User: "the single hnd swtch should come after receiving all 8 cards"
      // Deal remaining 4 cards here instead of waiting for trump selection
      const pool = localRoom.hands['deck_pool'] || [];
      const updatedHands = { ...localRoom.hands };
      localRoom.players.forEach((p, idx) => {
        const currentHand = updatedHands[p.id] || [];
        const nextFour = pool.slice(idx * 4, idx * 4 + 4);
        updatedHands[p.id] = [...currentHand, ...nextFour];
      });
      delete updatedHands['deck_pool'];

      if (!nextHighestBidderId) {
        // User: "start with me in 16 as bidden point"
        const me = localRoom.players[mySeatIndex];
        nextHighestBidderId = me.id;
        nextHighestBidderIndex = me.seatIndex;
        nextCurrentBid = 16;
        messages.push({
          id: `forced-bid-${Date.now()}`,
          senderId: 'system',
          senderName: 'System',
          text: `All players passed. You (${me.name}) are forced to bid 16.`,
          timestamp: Date.now(),
        });
      } else {
        const winnerName = localRoom.players.find(p => p.id === nextHighestBidderId)?.name || 'Declarer';
        messages.push({
          id: `bid-win-${Date.now()}`,
          senderId: 'system',
          senderName: 'System',
          text: `Bidding ended. ${winnerName} won the bid with ${nextCurrentBid}! Remaining 4 cards dealt.`,
          timestamp: Date.now(),
        });
      }

      setLocalRoom({
        ...localRoom,
        status: nextStatus,
        currentBid: nextCurrentBid,
        highestBidderId: nextHighestBidderId,
        highestBidderIndex: nextHighestBidderIndex,
        bids: updatedBids,
        currentPlayerIndex: nextHighestBidderIndex!,
        hands: updatedHands,
        secondDealDone: true,
        messages,
      });
    } else {
      while (passedPlayerIds.has(localRoom.players[nextBidIndex].id)) {
        nextBidIndex = (nextBidIndex + 1) % 4;
      }
      setLocalRoom({
        ...localRoom,
        bids: updatedBids,
        consecutivePassCount: nextConsecutivePass,
        currentPlayerIndex: nextBidIndex,
        bidIndex: nextBidIndex,
        currentBid: nextCurrentBid,
        highestBidderId: nextHighestBidderId,
        highestBidderIndex: nextHighestBidderIndex,
        messages,
      });
    }
  };

  const handleLocalDouble = () => {
    if (!localRoom) return;
    const opponentTeam = mySeatIndex % 2 === 0 ? 'NS' : 'EW';
    const messages = [...localRoom.messages];
    messages.push({
      id: `double-${Date.now()}`,
      senderId: 'system',
      senderName: 'System',
      text: `⚠️ Team ${opponentTeam} has DOUBLED the bid! Points for this hand are now x2.`,
      timestamp: Date.now(),
    });
    setLocalRoom({
      ...localRoom,
      isDoubled: true,
      doubledByTeam: opponentTeam,
      messages,
    });
  };

  const handleLocalRedouble = () => {
    if (!localRoom) return;
    const messages = [...localRoom.messages];
    messages.push({
      id: `redouble-${Date.now()}`,
      senderId: 'system',
      senderName: 'System',
      text: `🔥 Bidder's Team has REDOUBLED (4x)! Points for this hand are now x4.`,
      timestamp: Date.now(),
    });
    setLocalRoom({
      ...localRoom,
      isRedoubled: true,
      messages,
    });
  };

  // Human selects trump in single player
  const handleLocalSelectTrump = (suit: Suit) => {
    if (!localRoom) return;

    const messages = [...localRoom.messages];
    const isSingle = declareSingleHand;
    const singlePlayerId = isSingle ? userId : null;

    if (isSingle) {
      messages.push({
        id: `trump-set-${Date.now()}`,
        senderId: 'system',
        senderName: 'System',
        text: `👑 You have secretly chosen the Trump Suit and declared a SINGLE HAND (SOLO) Challenge! You must win all 8 tricks alone without your partner playing!`,
        timestamp: Date.now(),
      });
    } else {
      messages.push({
        id: `trump-set-${Date.now()}`,
        senderId: 'system',
        senderName: 'System',
        text: `You have secretly chosen the Trump Suit. Playing phase begins!`,
        timestamp: Date.now(),
      });
    }

    const leadIndex = (localRoom.dealerIndex + 1) % 4;

    setLocalRoom({
      ...localRoom,
      status: 'playing',
      trumpSuit: suit,
      trumpRevealed: false,
      currentPlayerIndex: leadIndex,
      trickLeaderIndex: leadIndex,
      currentTrick: [], 
      tricksWon: { NS: 0, EW: 0 },
      cardPointsWon: { NS: 0, EW: 0 },
      isSingleHand: isSingle,
      singleHandPlayerId: singlePlayerId,
      messages,
    });

    setDeclareSingleHand(false);
  };

  // Create Room in Firestore
  const handleCreateRoom = async () => {
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const code = await createMultiplayerRoom(userId, userName, userAvatar);
      setCurrentRoomId(code);
      setGameMode('multiplayer_lobby');
    } catch (e: any) {
      setErrorMsg(e?.message || 'Error creating room.');
    }
  };

  // Join Room in Firestore
  const handleJoinRoom = async () => {
    setErrorMsg('');
    setSuccessMsg('');
    if (!joinCodeInput.trim()) {
      setErrorMsg('Please enter a 6-digit room code.');
      return;
    }
    try {
      const res = await joinMultiplayerRoom(joinCodeInput.trim(), userId, userName, userAvatar);
      if (res.success) {
        setCurrentRoomId(joinCodeInput.trim().toUpperCase());
        setGameMode('multiplayer_lobby');
      } else {
        setErrorMsg(res.error || 'Failed to join.');
      }
    } catch (e: any) {
      setErrorMsg(e?.message || 'Error joining room.');
    }
  };

  const handleToggleReady = async () => {
    if (!roomState) return;
    const me = roomState.players.find(p => p.id === userId);
    if (!me) return;
    await setPlayerReadyState(roomState.roomId, userId, !me.ready);
  };

  const handleStartMultiplayer = async () => {
    if (!roomState) return;
    try {
      await startMultiplayerGame(roomState.roomId);
    } catch (e: any) {
      setErrorMsg(e?.message || 'Error starting game.');
    }
  };

  const handleLeaveRoom = async () => {
    if (gameMode === 'multiplayer_lobby' || gameMode === 'multiplayer_table') {
      if (currentRoomId) {
        await leaveMultiplayerRoom(currentRoomId, userId, userName);
      }
    }
    setGameMode('menu');
    setCurrentRoomId('');
    setRoomState(null);
    setLocalRoom(null);
  };

  const handleSendChat = async () => {
    if (!chatInput.trim()) return;
    if (gameMode === 'computer' && localRoom) {
      const messages = [...localRoom.messages];
      messages.push({
        id: `chat-${userId}-${Date.now()}`,
        senderId: userId,
        senderName: userName,
        text: chatInput,
        timestamp: Date.now(),
      });
      setLocalRoom({ ...localRoom, messages });
      setChatInput('');
    } else if (roomState) {
      await sendRoomChatMessage(roomState.roomId, userId, userName, chatInput);
      setChatInput('');
    }
  };

  const sendQuickChat = async (text: string) => {
    if (gameMode === 'computer' && localRoom) {
      const messages = [...localRoom.messages];
      messages.push({
        id: `chat-${userId}-${Date.now()}`,
        senderId: userId,
        senderName: userName,
        text,
        timestamp: Date.now(),
      });
      setLocalRoom({ ...localRoom, messages });

      // Simulate bot response for interactive feel
      setTimeout(() => {
        setLocalRoom(prev => {
          if (!prev) return null;
          const botResponses = [
            "Nice one!",
            "Let's see who wins!",
            "I'm focusing!",
            "We have this, partner!",
            "Double or nothing!",
            "Play your best card!",
            "No mercy here!",
            "Let the cards do the talking!"
          ];
          const bot = prev.players.find(p => p.isBot && p.id !== userId);
          if (!bot) return prev;
          const botText = botResponses[Math.floor(Math.random() * botResponses.length)];
          return {
            ...prev,
            messages: [...prev.messages, {
              id: `chat-bot-${bot.id}-${Date.now()}`,
              senderId: bot.id,
              senderName: bot.name,
              text: botText,
              timestamp: Date.now()
            }]
          };
        });
      }, 1000 + Math.random() * 800);
    } else if (roomState) {
      await sendRoomChatMessage(roomState.roomId, userId, userName, text);
    }
  };

  // Active game document state picker
  const activeRoom = gameMode === 'computer' ? localRoom : roomState;
  const isBiddingActive = activeRoom?.status === 'bidding';
  const isTrumpSelectionActive = activeRoom?.status === 'trump_selection';
  const myPlayerInfo = activeRoom?.players.find(p => p.id === userId);

  const mySeatIndex = myPlayerInfo?.seatIndex ?? 0;
  const playerTeam: 'NS' | 'EW' = mySeatIndex % 2 === 0 ? 'NS' : 'EW';
  const bidderTeam: 'NS' | 'EW' | null = (activeRoom && activeRoom.highestBidderIndex !== null) 
    ? (activeRoom.highestBidderIndex % 2 === 0 ? 'NS' : 'EW') 
    : null;
  const isBidderTeam = bidderTeam && playerTeam === bidderTeam;
  const isOpponentOfBidder = bidderTeam && playerTeam !== bidderTeam;

  // Sorting cards beautifully (J > 9 > A > 10 > K > Q > 8 > 7)
  const sortCards = (cards: Card[]): Card[] => {
    return [...cards].sort((a, b) => {
      if (a.suit !== b.suit) return a.suit.localeCompare(b.suit);
      return CARD_RANK_ORDER[b.rank] - CARD_RANK_ORDER[a.rank];
    });
  };

  const myHand = sortCards(activeRoom?.hands[userId] || []);

  // Synchronize keyboard bidding target state with current round bid state
  useEffect(() => {
    if (isBiddingActive && activeRoom && activeRoom.currentPlayerIndex === mySeatIndex) {
      const minBid = activeRoom.currentBid > 14 ? activeRoom.currentBid + 1 : 16;
      setKbdSelectedBid(minBid);
    }
  }, [isBiddingActive, activeRoom?.currentPlayerIndex, activeRoom?.currentBid, mySeatIndex]);

  // Window keydown listener for accessible bidding controls
  useEffect(() => {
    if (!isBiddingActive || activeRoom?.currentPlayerIndex !== mySeatIndex) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      // Ignore shortcut keys if focused inside a chat or other input fields
      const activeEl = document.activeElement;
      if (activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA' || activeEl.getAttribute('contenteditable') === 'true')) {
        return;
      }

      const key = e.key;

      // Pass keys: 'Escape', 'p', 'P', '0'
      if (key === 'Escape' || key === 'p' || key === 'P' || key === '0') {
        e.preventDefault();
        if (gameMode === 'computer') {
          handleLocalPlaceBid('pass');
        } else if (activeRoom) {
          placeMultiplayerBid(activeRoom.roomId, userId, 'pass').catch(err =>
            console.error('Failed to pass in multiplayer:', err)
          );
        }
        return;
      }

      // Enter or Space key: Confirm and submit the focused bid
      if (key === 'Enter' || key === ' ') {
        e.preventDefault();
        if (kbdSelectedBid > activeRoom.currentBid) {
          if (gameMode === 'computer') {
            handleLocalPlaceBid(kbdSelectedBid);
          } else if (activeRoom) {
            placeMultiplayerBid(activeRoom.roomId, userId, kbdSelectedBid).catch(err =>
              console.error('Failed to bid in multiplayer:', err)
            );
          }
        }
        return;
      }

      // Number keys 1-9 to select corresponding bids (16-24)
      const digit = parseInt(key, 10);
      if (digit >= 1 && digit <= 9) {
        const targetBid = 15 + digit; // 1-9 maps to 16-24
        if (targetBid > activeRoom.currentBid && targetBid <= 28) {
          e.preventDefault();
          setKbdSelectedBid(targetBid);
        }
        return;
      }

      // Arrow keys (Right/Up to increase, Left/Down to decrease)
      if (key === 'ArrowRight' || key === 'ArrowUp') {
        e.preventDefault();
        setKbdSelectedBid(prev => {
          const next = prev + 1;
          return next <= 28 ? next : prev;
        });
        return;
      }
      if (key === 'ArrowLeft' || key === 'ArrowDown') {
        e.preventDefault();
        setKbdSelectedBid(prev => {
          const next = prev - 1;
          const minBid = activeRoom.currentBid + 1;
          return next >= minBid ? next : prev;
        });
        return;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isBiddingActive, activeRoom, mySeatIndex, gameMode, userId, kbdSelectedBid]);

  // We rotate players so the user (mySeatIndex) is always rendered at the BOTTOM.
  // 4 positions:
  // - South: mySeatIndex
  // - West: (mySeatIndex + 1) % 4
  // - North: (mySeatIndex + 2) % 4
  // - East: (mySeatIndex + 3) % 4
  const getPlayerAtPos = (offset: number): Player | null => {
    if (!activeRoom) return null;
    const targetSeat = (mySeatIndex + offset) % 4;
    return activeRoom.players.find(p => p.seatIndex === targetSeat) || null;
  };

  const pSouth = getPlayerAtPos(0);
  const pWest = getPlayerAtPos(1);
  const pNorth = getPlayerAtPos(2);
  const pEast = getPlayerAtPos(3);

  // Render Trick Card for standard compass direction
  const getCardPlayedAtSeat = (seatIndex: number): Card | null => {
    if (!activeRoom) return null;
    const play = activeRoom.currentTrick.find(t => t.seatIndex === seatIndex);
    return play ? play.card : null;
  };

  const cardSouth = pSouth ? getCardPlayedAtSeat(pSouth.seatIndex) : null;
  const cardWest = pWest ? getCardPlayedAtSeat(pWest.seatIndex) : null;
  const cardNorth = pNorth ? getCardPlayedAtSeat(pNorth.seatIndex) : null;
  const cardEast = pEast ? getCardPlayedAtSeat(pEast.seatIndex) : null;

  return (
    <div className="min-h-screen bg-casino-obsidian text-slate-100 flex flex-col font-sans select-none antialiased">
      {/* Top Navigation Bar */}
      <header className="flex items-center justify-between px-6 py-4 bg-slate-950/90 border-b border-amber-500/20 backdrop-blur-md sticky top-0 z-50 shadow-lg">
        <div className="flex items-center gap-4">
          <div className="w-10 h-10 rounded-full bg-gradient-to-br from-amber-400 via-amber-500 to-amber-600 flex items-center justify-center text-slate-950 font-serif font-black shadow-lg shadow-amber-500/15 text-lg border border-amber-300">
            29
          </div>
          <div>
            <h1 className="text-base sm:text-lg font-semibold leading-none tracking-tight text-white font-display">Twenty-Nine Multiplayer</h1>
            <p className="text-[10px] text-slate-400 mt-1 flex items-center gap-1.5">
              {activeRoom ? (
                <>
                  Room: <span className="font-mono text-emerald-400 font-bold bg-slate-850 px-1.5 py-0.5 rounded border border-slate-800">{activeRoom.roomId}</span>
                </>
              ) : (
                'Classic South Asian Card Game'
              )}
            </p>
          </div>
        </div>
        
        <div className="flex items-center gap-2">
          {activeRoom && activeRoom.lastTrick && activeRoom.lastTrick.length > 0 && (
            <button
              onClick={() => setShowLastTrick(!showLastTrick)}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold tracking-wide transition-all cursor-pointer flex items-center gap-1.5 border ${
                showLastTrick
                  ? 'bg-amber-500 text-slate-950 border-amber-600 font-bold shadow-md shadow-amber-500/20 shadow-inner'
                  : 'bg-slate-800 hover:bg-slate-700 border-slate-600 text-slate-200'
              }`}
              title="Show Last Trick Played"
            >
              <Eye className="w-4 h-4 animate-pulse" />
              <span>Last Trick</span>
            </button>
          )}
          <button
            onClick={() => setShowRuleModal(true)}
            className="px-3.5 py-2 bg-slate-800 hover:bg-slate-700 border border-slate-600 rounded-lg text-xs font-semibold tracking-wide transition-colors text-slate-200 cursor-pointer flex items-center gap-1.5"
            title="How to Play"
          >
            <Info className="w-4 h-4" />
            <span className="hidden sm:inline">Rules</span>
          </button>
          <button
            onClick={() => setSoundEnabled(!soundEnabled)}
            className="p-2 bg-slate-800 hover:bg-slate-700 border border-slate-600 rounded-lg text-slate-200 transition-colors cursor-pointer flex items-center justify-center"
            title={soundEnabled ? 'Mute' : 'Unmute'}
          >
            {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
          </button>
          {gameMode !== 'menu' && (
            <button
              onClick={handleLeaveRoom}
              className="px-4 py-2 bg-rose-650 hover:bg-rose-550 text-white rounded-lg text-xs font-semibold shadow-lg shadow-rose-950/40 transition-colors flex items-center gap-1.5 cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>Leave Table</span>
            </button>
          )}
        </div>
      </header>

      {/* Premium Persistent Scoreboard at the top of the interface */}
      {activeRoom && (gameMode === 'computer' || gameMode === 'multiplayer_table') && (
        <div className="bg-slate-950/95 border-b border-amber-500/20 py-1.5 px-2 sm:px-4 flex flex-row flex-wrap items-center justify-center sm:justify-between gap-2 sm:gap-4 shadow-xl z-40 sticky top-[73px] backdrop-blur-md animate-in slide-in-from-top duration-300">
          {/* Left: Total Match Points using SixScoreCard */}
          <div className="flex items-center gap-2 sm:gap-4 scale-90 sm:scale-100 origin-left">
            <SixScoreCard team="NS" score={activeRoom.matchPoints.NS} label="Team A" isMyTeam={mySeatIndex % 2 === 0} />
            <div className="h-10 w-px bg-slate-800"></div>
            <SixScoreCard team="EW" score={activeRoom.matchPoints.EW} label="Team B" isMyTeam={mySeatIndex % 2 === 1} />
          </div>

          {/* Center: Active Trump Suit & Status */}
          <div className="flex flex-row items-center gap-3 bg-slate-900/70 border border-slate-700/50 px-4 py-2 rounded-2xl text-center shadow-2xl backdrop-blur-md">
            <div className="flex flex-col items-center">
              <span className="text-[9px] font-mono tracking-widest uppercase text-slate-400 font-extrabold leading-none mb-1">TRUMP SUIT</span>
              {activeRoom.trumpSuit ? (
                activeRoom.trumpRevealed ? (
                  <div className={`flex flex-col items-center leading-none ${SUIT_COLORS[activeRoom.trumpSuit]}`}>
                    <span className="text-xl leading-none drop-shadow-lg">{SUIT_SYMBOLS[activeRoom.trumpSuit]}</span>
                    <span className="uppercase tracking-tighter text-[9px] font-black font-serif mt-0.5">{SUIT_NAMES[activeRoom.trumpSuit]}</span>
                  </div>
                ) : (
                  <div className="flex flex-col items-center">
                    <span className="text-[12px] text-amber-500 font-black flex items-center gap-1 drop-shadow-sm">
                      🔒 HIDDEN
                    </span>
                    <span className="text-[8px] text-slate-500 font-mono uppercase tracking-tighter mt-0.5">Click to reveal</span>
                  </div>
                )
              ) : (
                <span className="text-[10px] text-slate-500 font-medium animate-pulse uppercase tracking-wider">Bidding...</span>
              )}
            </div>

            {activeRoom.highestBidderId && (
              <>
                <div className="h-10 w-px bg-slate-800/80"></div>
                <div className="flex flex-col items-center px-1">
                  <span className="text-[9px] font-mono tracking-widest uppercase text-amber-500/80 font-extrabold leading-none mb-1">DECLARER</span>
                  <div className="flex flex-col items-center">
                    <span className="text-[12px] text-white font-black truncate max-w-[80px] drop-shadow-sm flex items-center gap-1">
                      <span className="text-amber-400">👑</span>
                      {activeRoom.players.find(p => p.id === activeRoom.highestBidderId)?.name || 'Declarer'}
                    </span>
                    <span className="text-[10px] text-amber-400 font-mono font-black flex items-center gap-0.5 mt-0.5">
                      <span className="opacity-60 text-[8px]">BID:</span> {activeRoom.currentBid}
                    </span>
                  </div>
                </div>
              </>
            )}

            {(activeRoom.isDoubled || activeRoom.isRedoubled) && (
              <>
                <div className="h-10 w-px bg-slate-800/80"></div>
                <div className="flex flex-col items-center">
                  <span className="text-[9px] font-mono tracking-widest uppercase text-slate-400 font-extrabold leading-none mb-1">STAKES</span>
                  {activeRoom.isRedoubled ? (
                    <div className="flex flex-col items-center">
                      <span className="text-[10px] bg-red-500/20 text-red-400 font-black px-2 py-0.5 rounded-lg border border-red-500/30 animate-pulse shadow-sm shadow-red-500/10">
                        4X 🔥
                      </span>
                      <span className="text-[7px] text-red-500/80 font-mono font-bold mt-0.5 tracking-tighter uppercase">Redouble</span>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center">
                      <span className="text-[10px] bg-amber-500/20 text-amber-400 font-black px-2 py-0.5 rounded-lg border border-amber-500/30 shadow-sm shadow-amber-500/10">
                        2X 💥
                      </span>
                      <span className="text-[7px] text-amber-500/80 font-mono font-bold mt-0.5 tracking-tighter uppercase">Double</span>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>

          {/* Right: Live Round Card Points and Progress */}
          <div className="flex items-center gap-3 sm:gap-6 bg-slate-900/60 border border-slate-800/80 px-3 sm:px-4 py-1 rounded-xl shadow-inner">
            <div className="flex flex-col">
              <span className="text-[8px] font-mono text-slate-400 font-bold uppercase tracking-wider leading-none">LIVE CARD POINTS</span>
              <div className="flex items-center gap-2 mt-0.5">
                <div className="flex items-baseline gap-0.5">
                  <span className="text-sm font-mono font-black text-emerald-400">{activeRoom.cardPointsWon.NS}</span>
                  <span className="text-[8px] text-slate-500 font-mono">NS</span>
                </div>
                <span className="text-slate-600 text-[10px] font-mono font-extrabold">:</span>
                <div className="flex items-baseline gap-0.5">
                  <span className="text-sm font-mono font-black text-rose-400">{activeRoom.cardPointsWon.EW}</span>
                  <span className="text-[8px] text-slate-500 font-mono">EW</span>
                </div>
              </div>
            </div>
            
            <div className="flex-1 flex flex-col gap-1.5 justify-center">
              <div className="w-24 h-2 bg-slate-950 rounded-full overflow-hidden flex border border-slate-800 shadow-inner">
                <div className="bg-emerald-500 h-full transition-all duration-300" style={{ width: `${(activeRoom.cardPointsWon.NS / 29) * 100}%` }}></div>
                <div className="bg-rose-500 h-full ml-auto transition-all duration-300" style={{ width: `${(activeRoom.cardPointsWon.EW / 29) * 100}%` }}></div>
              </div>
              <div className="flex justify-between text-[8px] font-mono text-slate-500">
                <span>NS: {Math.round((activeRoom.cardPointsWon.NS / 29) * 100)}%</span>
                <span>EW: {Math.round((activeRoom.cardPointsWon.EW / 29) * 100)}%</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Main Container */}
      <main className="flex-1 flex flex-col items-center justify-center p-1 sm:p-2 max-w-7xl w-full mx-auto relative overflow-hidden">
        {/* Error / Success Banners */}
        {errorMsg && (
          <div className="absolute top-4 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 bg-red-900/90 text-red-100 border border-red-700 px-4 py-2.5 rounded-xl shadow-xl backdrop-blur-md max-w-sm w-full animate-in fade-in slide-in-from-top-4 duration-300">
            <ShieldAlert className="w-5 h-5 shrink-0 text-red-300" />
            <span className="text-xs font-medium">{errorMsg}</span>
            <button onClick={() => setErrorMsg('')} className="ml-auto p-0.5 hover:bg-white/10 rounded-full cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* 1. MAIN MENU SCREEN */}
        {gameMode === 'menu' && (
          <div className="w-full max-w-md bg-slate-950/50 border border-slate-800/60 rounded-3xl p-6 shadow-2xl backdrop-blur-lg flex flex-col gap-6 animate-in fade-in zoom-in-95 duration-300">
            {/* Header / Intro */}
            <div className="text-center flex flex-col gap-2">
              <h1 className="text-3xl font-extrabold font-display tracking-tight text-transparent bg-clip-text bg-linear-to-r from-emerald-400 to-teal-300">
                Twenty-Nine Card Game
              </h1>
              <p className="text-xs text-slate-400">
                A classic South Asian trick-taking card game. Choose a mode below.
              </p>
            </div>
 
            {/* Profile Setup Block */}
            <div className="bg-slate-900/60 border border-slate-800/50 rounded-2xl p-4 flex flex-col gap-4">
              <span className="text-xs font-semibold text-emerald-400 uppercase tracking-wider font-display">
                Your Player Identity
              </span>
              <div className="flex items-center gap-3">
                {/* Avatar Cycle */}
                <div className="flex flex-col items-center gap-1.5">
                  <div className="w-16 h-16 rounded-2xl bg-emerald-550/10 border-2 border-emerald-500/30 flex items-center justify-center text-3xl shadow-inner select-none">
                    {userAvatar}
                  </div>
                  <div className="flex gap-1 overflow-x-auto max-w-[120px] pb-1">
                    {AVATARS.map(av => (
                      <button
                        key={av}
                        onClick={() => setUserAvatar(av)}
                        className={`text-sm p-1 rounded-sm hover:bg-slate-800 transition-colors cursor-pointer ${
                          userAvatar === av ? 'bg-slate-800 ring-1 ring-emerald-500/40' : ''
                        }`}
                      >
                        {av}
                      </button>
                    ))}
                  </div>
                </div>
 
                {/* Name Input */}
                <div className="flex-1 flex flex-col gap-1.5">
                  <label className="text-[10px] uppercase font-mono tracking-wider text-slate-400">
                    Nickname
                  </label>
                  <input
                    type="text"
                    value={userName}
                    onChange={(e) => setUserName(e.target.value.substring(0, 16))}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-white font-medium focus:outline-hidden focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500/30 transition-all"
                    placeholder="Enter your name"
                  />
                </div>
              </div>
            </div>

            {/* Mode Actions */}
            <div className="flex flex-col gap-3">
              <button
                onClick={handleStartVsComputer}
                className="w-full py-3.5 rounded-2xl bg-linear-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-slate-950 font-bold text-sm tracking-wide shadow-lg hover:shadow-amber-500/10 flex items-center justify-center gap-2 group transition-all cursor-pointer"
              >
                <BotIcon className="w-5 h-5 transition-transform group-hover:scale-110" />
                <span>Play vs Computer (Offline)</span>
              </button>

              <div className="relative flex py-2 items-center">
                <div className="flex-grow border-t border-slate-800"></div>
                <span className="flex-shrink mx-4 text-slate-500 text-[10px] font-mono uppercase tracking-wider">
                  Or Multiplayer Rooms
                </span>
                <div className="flex-grow border-t border-slate-800"></div>
              </div>

              {/* Join Code Block */}
              <div className="flex flex-col gap-2">
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={joinCodeInput}
                    onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
                    placeholder="ENTER 6-CHAR CODE"
                    maxLength={6}
                    className="flex-1 bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-center text-sm font-bold tracking-widest text-white focus:outline-hidden focus:border-amber-500 transition-all"
                  />
                  <button
                    onClick={handleJoinRoom}
                    className="px-5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 font-bold text-xs tracking-wider uppercase transition-colors cursor-pointer"
                  >
                    Join Table
                  </button>
                </div>

                <button
                  onClick={handleCreateRoom}
                  className="w-full py-3 rounded-xl bg-slate-900 border border-slate-800 hover:bg-slate-800 hover:border-slate-700 text-slate-200 font-bold text-xs uppercase tracking-wider flex items-center justify-center gap-2 transition-all cursor-pointer"
                >
                  <UsersIcon className="w-4 h-4" />
                  <span>Create Private Table</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* 2. MULTIPLAYER LOBBY SCREEN */}
        {gameMode === 'multiplayer_lobby' && roomState && (
          <div className="w-full max-w-lg bg-slate-950/50 border border-slate-800/60 rounded-3xl p-6 shadow-2xl backdrop-blur-lg flex flex-col gap-6 animate-in fade-in duration-300">
            {/* Lobby Header */}
            <div className="flex flex-col gap-1 text-center sm:text-left">
              <span className="text-[10px] uppercase font-mono tracking-widest text-amber-500">
                Multiplayer Lobby
              </span>
              <h2 className="text-2xl font-bold font-display text-white">
                Game Table Room
              </h2>
            </div>

            {/* Room Code Display Card */}
            <div className="bg-slate-900/70 border border-slate-800/60 rounded-2xl p-4 flex flex-col sm:flex-row items-center justify-between gap-4">
              <div className="flex flex-col gap-1 text-center sm:text-left">
                <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400">
                  Share this invite code
                </span>
                <span className="text-3xl font-black font-mono tracking-widest text-white select-all">
                  {roomState.roomId}
                </span>
              </div>
              <button
                onClick={() => {
                  navigator.clipboard.writeText(roomState.roomId);
                  setSuccessMsg('Room code copied!');
                  setTimeout(() => setSuccessMsg(''), 2000);
                }}
                className="px-4 py-2 rounded-xl bg-slate-800/80 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-semibold uppercase tracking-wider transition-colors cursor-pointer"
              >
                {successMsg || 'Copy Code'}
              </button>
            </div>

            {/* Players Grid (Max 4) */}
            <div className="flex flex-col gap-2">
              <span className="text-xs font-bold text-slate-400 uppercase tracking-wider pl-1">
                Players Joined ({roomState.players.length}/4)
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {[0, 1, 2, 3].map((idx) => {
                  const player = roomState.players.find(p => p.seatIndex === idx);
                  const isMe = player?.id === userId;
                  const isCreator = player?.id === roomState.creatorId;

                  if (!player) {
                    return (
                      <div
                        key={`empty-${idx}`}
                        className="bg-slate-950/40 border border-dashed border-slate-800 rounded-2xl p-4 flex items-center justify-center text-slate-500 text-xs"
                      >
                        Waiting for player...
                      </div>
                    );
                  }

                  return (
                    <div
                      key={player.id}
                      className={`rounded-2xl p-4 flex items-center justify-between border transition-all ${
                        isMe
                          ? 'bg-amber-950/10 border-amber-500/30'
                          : 'bg-slate-900/40 border-slate-800/60'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <span className="text-3xl">{player.avatar}</span>
                        <div className="flex flex-col">
                          <span className="text-sm font-bold text-white flex items-center gap-1.5">
                            {player.name}
                            {isCreator && <span className="text-[9px] bg-amber-500/20 text-amber-300 px-1 py-0.5 rounded-sm">Host</span>}
                            {isMe && <span className="text-[9px] bg-slate-800 text-slate-300 px-1 py-0.5 rounded-sm">You</span>}
                          </span>
                          <span className="text-[10px] text-slate-400 uppercase tracking-wider">
                            Seat {player.seatIndex + 1} • Team {player.seatIndex % 2 === 0 ? 'NS' : 'EW'}
                          </span>
                        </div>
                      </div>

                      {/* Ready Tick */}
                      <div className="flex items-center gap-2">
                        {player.ready ? (
                          <span className="bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 text-[10px] font-bold px-2 py-0.5 rounded-full uppercase tracking-wider">
                            Ready
                          </span>
                        ) : (
                          <span className="bg-slate-800 text-slate-500 text-[10px] font-bold px-2 py-0.5 rounded-full uppercase tracking-wider">
                            Waiting
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Actions Block */}
            <div className="flex flex-col gap-3 mt-2">
              {roomState.creatorId === userId ? (
                <button
                  disabled={roomState.players.length < 4 || !roomState.players.every(p => p.ready)}
                  onClick={handleStartMultiplayer}
                  className="w-full py-4 rounded-2xl bg-linear-to-r from-emerald-500 to-emerald-600 hover:from-emerald-600 hover:to-emerald-700 disabled:from-slate-800 disabled:to-slate-800 text-slate-950 disabled:text-slate-500 font-extrabold text-sm tracking-widest uppercase shadow-lg transition-all flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Play className="w-4 h-4 fill-current" />
                  <span>Start Match (Need 4 Players)</span>
                </button>
              ) : (
                <button
                  onClick={handleToggleReady}
                  className={`w-full py-4 rounded-2xl font-extrabold text-sm tracking-widest uppercase transition-all flex items-center justify-center gap-2 cursor-pointer ${
                    roomState.players.find(p => p.id === userId)?.ready
                      ? 'bg-amber-500 text-slate-950 hover:bg-amber-600'
                      : 'bg-slate-800 hover:bg-slate-750 border border-slate-700 text-slate-200'
                  }`}
                >
                  <span>{roomState.players.find(p => p.id === userId)?.ready ? 'Ready! (Toggle)' : 'I am Ready'}</span>
                </button>
              )}
            </div>
          </div>
        )}

        {/* 3. GAME TABLE ROUND COMPASS SCREEN */}
        {activeRoom && (gameMode === 'computer' || gameMode === 'multiplayer_table') && (
          <div className="w-full max-w-5xl flex flex-col md:flex-row gap-2 sm:gap-4 animate-in fade-in duration-300">
            {/* Left/Main Side: The Round Compass Table */}
            <div className="flex-1 flex flex-col gap-2">
              {showLastTrick && activeRoom.lastTrick && activeRoom.lastTrick.length > 0 && (
                <div className="bg-slate-950/95 border border-amber-500/35 rounded-3xl p-4 shadow-[0_20px_50px_rgba(0,0,0,0.85)] flex flex-col gap-3 animate-in zoom-in-95 duration-200">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="w-2.5 h-2.5 rounded-full bg-amber-500 animate-pulse" />
                      <span className="text-[10px] font-mono text-slate-300 uppercase tracking-widest font-extrabold">LAST PLAYED TRICK PREVIEW</span>
                    </div>
                    <button
                      onClick={() => setShowLastTrick(false)}
                      className="text-[10px] text-slate-400 hover:text-white uppercase font-mono cursor-pointer border border-slate-800 px-2 py-0.5 rounded-md hover:bg-slate-800 transition-colors"
                    >
                      ✕ Hide
                    </button>
                  </div>
                  <div className="flex justify-center gap-4">
                    {activeRoom.lastTrick.map((play, idx) => {
                      const player = activeRoom.players.find(p => p.seatIndex === play.playerIndex);
                      const isWinner = activeRoom.lastTrickWinnerIndex === play.playerIndex;
                      return (
                        <motion.div layoutId={`card-${play.card.id}`} key={idx} className="flex flex-col items-center gap-1.5">
                          <span className={`text-[10px] font-mono truncate max-w-[65px] ${isWinner ? 'text-amber-400 font-bold' : 'text-slate-500'}`}>
                            {player?.name || `P${play.playerIndex + 1}`}
                          </span>
                          <div className={`w-8 h-12 sm:w-10 sm:h-14 rounded-md flex items-center justify-center bg-white shadow-sm border-2 ${isWinner ? 'border-amber-400 ring-2 ring-amber-400/20' : 'border-slate-300'}`}>
                            <span className={`text-base font-bold ${SUIT_COLORS[play.card.suit]}`}>
                              {play.card.rank}{SUIT_SYMBOLS[play.card.suit]}
                            </span>
                          </div>
                        </motion.div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Score summary panel with SixScoreCard removed as per request */}

              {/* The Round Card Compass Board */}
              <div className="w-full max-w-[450px] mx-auto bg-table-radial border-4 border-amber-600/40 rounded-[2.5rem] sm:rounded-full shadow-[0_20px_50px_rgba(2,44,34,0.7)] p-1 sm:p-4 grid grid-cols-[auto_1fr_auto] grid-rows-[auto_1fr_auto] gap-x-1 sm:gap-x-4 gap-y-1 sm:gap-y-4 overflow-hidden min-h-[280px] sm:min-h-[380px] sm:aspect-square relative">
                
                {/* 1. NORTH PLAYER (Top) */}
                {pNorth && (
                  <div className="col-start-2 row-start-1 flex flex-col items-center justify-start gap-1 z-30 pt-1 sm:pt-0">
                    <div
                      className={`flex items-center gap-2 px-3 py-1.5 rounded-full border bg-slate-950/80 backdrop-blur-md transition-all duration-300 ${
                        activeRoom.currentPlayerIndex === pNorth.seatIndex
                          ? 'border-amber-400 glow-shadow-amber'
                          : 'border-slate-800'
                      }`}
                    >
                      <span className="text-xl hidden sm:inline">{pNorth.avatar}</span>
                      <div className="flex flex-col text-center sm:text-left">
                        <span className="text-[10px] sm:text-[11px] font-bold text-white leading-none flex items-center gap-1 justify-center sm:justify-start">
                          {pNorth.name}
                          {activeRoom.isSingleHand && (
                            <span className="text-[8px] bg-slate-800 text-slate-400 px-1 py-0.5 rounded border border-slate-700 animate-pulse font-mono">💤</span>
                          )}
                        </span>
                        <span className="text-[8px] sm:text-[9px] text-slate-400 leading-none mt-0.5">
                          {activeRoom.isSingleHand ? 'Solo Skip' : (pNorth.seatIndex === activeRoom.dealerIndex ? 'Dealer' : 'NS')}
                        </span>
                      </div>
                    </div>
                    {/* Opponent card back preview */}
                    <div className="flex gap-0.5 mt-0.5">
                      {Array.from({ length: activeRoom.hands[pNorth.id]?.length || 0 }).map((_, i) => (
                        <div key={i} className="w-2.5 h-4 sm:w-3 sm:h-5 bg-linear-to-b from-indigo-500 to-purple-600 rounded-sm border border-white/10 shadow-xs" />
                      ))}
                    </div>
                  </div>
                )}

                {/* 2. WEST PLAYER (Left) */}
                {pWest && (
                  <div className="col-start-1 row-start-2 flex flex-col items-center justify-center gap-1.5 z-30 pl-1 sm:pl-0">
                    <div className="flex gap-0.5">
                      {Array.from({ length: activeRoom.hands[pWest.id]?.length || 0 }).map((_, i) => (
                        <div key={i} className="w-2.5 h-4 sm:w-3 sm:h-5 bg-linear-to-r from-indigo-500 to-purple-600 rounded-sm border border-white/10 shadow-xs" />
                      ))}
                    </div>
                    <div
                      className={`flex flex-col items-center gap-1 p-1.5 sm:p-2 rounded-xl sm:rounded-2xl border bg-slate-950/80 backdrop-blur-md transition-all duration-300 ${
                        activeRoom.currentPlayerIndex === pWest.seatIndex
                          ? 'border-amber-400 glow-shadow-amber'
                          : 'border-slate-800'
                      }`}
                    >
                      <span className="text-lg sm:text-xl">{pWest.avatar}</span>
                      <span className="text-[9px] sm:text-[10px] font-bold text-white max-w-[40px] sm:max-w-[60px] text-center truncate">
                        {pWest.name}
                      </span>
                    </div>
                  </div>
                )}

                {/* Center felt table & active play pile */}
                <div className="col-start-2 row-start-2 flex items-center justify-center relative z-20 w-full h-full min-h-[160px]">
                  <div className="w-full h-full max-w-[280px] max-h-[220px] bg-emerald-950/20 rounded-[2rem] sm:rounded-[90px] border border-emerald-500/20 flex items-center justify-center relative shadow-inner">
                    {/* Compass North, South, West, East letters */}
                    <span className="absolute top-1 text-[8px] sm:text-[9px] font-mono tracking-widest text-slate-600/80">N</span>
                    <span className="absolute bottom-1 text-[8px] sm:text-[9px] font-mono tracking-widest text-slate-600/80">S</span>
                    <span className="absolute left-1 sm:left-3 text-[8px] sm:text-[9px] font-mono tracking-widest text-slate-600/80">W</span>
                    <span className="absolute right-1 sm:right-3 text-[8px] sm:text-[9px] font-mono tracking-widest text-slate-600/80">E</span>
 
                    {/* Active Cards in current Trick */}
                    {/* SOUTH PLAY */}
                    {cardSouth && (
                      <motion.div
                        layoutId={`card-${cardSouth.id}`}
                        initial={{ y: 150, opacity: 0, rotate: 0, scale: 0.8 }}
                        animate={{ y: 4, opacity: 1, rotate: 2, scale: 1 }}
                        transition={{ type: "spring", stiffness: 180, damping: 15 }}
                        className="absolute bottom-0 sm:bottom-1 z-20"
                      >
                        <PlayingCard card={cardSouth} playable={false} disabled />
                      </motion.div>
                    )}
                    {/* NORTH PLAY */}
                    {cardNorth && (
                      <motion.div
                        layoutId={`card-${cardNorth.id}`}
                        initial={{ y: -150, opacity: 0, rotate: 0, scale: 0.8 }}
                        animate={{ y: -4, opacity: 1, rotate: -3, scale: 1 }}
                        transition={{ type: "spring", stiffness: 180, damping: 15 }}
                        className="absolute top-0 sm:top-1 z-10"
                      >
                        <PlayingCard card={cardNorth} playable={false} disabled />
                      </motion.div>
                    )}
                    {/* WEST PLAY */}
                    {cardWest && (
                      <motion.div
                        layoutId={`card-${cardWest.id}`}
                        initial={{ x: -150, opacity: 0, rotate: 0, scale: 0.8 }}
                        animate={{ x: -4, opacity: 1, rotate: -12, scale: 1 }}
                        transition={{ type: "spring", stiffness: 180, damping: 15 }}
                        className="absolute left-0 sm:left-1 z-10"
                      >
                        <PlayingCard card={cardWest} playable={false} disabled />
                      </motion.div>
                    )}
                    {/* EAST PLAY */}
                    {cardEast && (
                      <motion.div
                        layoutId={`card-${cardEast.id}`}
                        initial={{ x: 150, opacity: 0, rotate: 0, scale: 0.8 }}
                        animate={{ x: 4, opacity: 1, rotate: 12, scale: 1 }}
                        transition={{ type: "spring", stiffness: 180, damping: 15 }}
                        className="absolute right-0 sm:right-1 z-10"
                      >
                        <PlayingCard card={cardEast} playable={false} disabled />
                      </motion.div>
                    )}
 
                    {/* Game Metadata Overlay in Center */}
                    <div className="absolute z-30 pointer-events-none scale-75 sm:scale-100">
                      <div className="bg-slate-950/90 border border-slate-800 p-2 sm:p-3.5 rounded-xl sm:rounded-2xl backdrop-blur-md shadow-2xl flex flex-col items-center gap-1 min-w-[80px] sm:min-w-[100px]">
                        <span className="text-[8px] sm:text-[9px] text-slate-500 uppercase tracking-widest font-black text-center">Trump</span>
                        <div className={`text-2xl sm:text-3xl font-bold leading-none ${activeRoom.trumpRevealed ? 'text-rose-500' : 'text-slate-400'}`}>
                          {activeRoom.trumpSuit ? (
                            activeRoom.trumpRevealed ? SUIT_SYMBOLS[activeRoom.trumpSuit] : '🔒'
                          ) : '—'}
                        </div>
                        <div className="h-px w-12 sm:w-14 bg-slate-850 my-1"></div>
                        <div className="text-[9px] sm:text-[10px] text-slate-300">
                          Bid: <span className="text-emerald-400 font-bold">{activeRoom.currentBid > 14 ? activeRoom.currentBid : 'N/A'}</span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* 3. EAST PLAYER (Right) */}
                {pEast && (
                  <div className="col-start-3 row-start-2 flex flex-col items-center justify-center gap-1.5 z-30 pr-1 sm:pr-0">
                    <div
                      className={`flex flex-col items-center gap-1 p-1.5 sm:p-2 rounded-xl sm:rounded-2xl border bg-slate-950/80 backdrop-blur-md transition-all duration-300 ${
                        activeRoom.currentPlayerIndex === pEast.seatIndex
                          ? 'border-amber-400 glow-shadow-amber'
                          : 'border-slate-800'
                      }`}
                    >
                      <span className="text-lg sm:text-xl">{pEast.avatar}</span>
                      <span className="text-[9px] sm:text-[10px] font-bold text-white max-w-[40px] sm:max-w-[60px] text-center truncate">
                        {pEast.name}
                      </span>
                    </div>
                    <div className="flex gap-0.5">
                      {Array.from({ length: activeRoom.hands[pEast.id]?.length || 0 }).map((_, i) => (
                        <div key={i} className="w-2.5 h-4 sm:w-3 sm:h-5 bg-linear-to-r from-indigo-500 to-purple-600 rounded-sm border border-white/10 shadow-xs" />
                      ))}
                    </div>
                  </div>
                )}

                {/* 4. SOUTH PLAYER (User Bottom) */}
                {pSouth && (
                  <div className="col-start-2 row-start-3 flex flex-col items-center justify-end gap-1 z-30 pb-1 sm:pb-0">
                    <div
                      className={`flex items-center gap-2 px-3 py-1.5 rounded-full border bg-slate-950/80 backdrop-blur-md transition-all duration-300 ${
                        activeRoom.currentPlayerIndex === pSouth.seatIndex
                          ? 'border-amber-400 glow-shadow-amber ring-2 ring-amber-500/20'
                          : 'border-slate-800'
                      }`}
                    >
                      <span className="text-xl hidden sm:inline">{pSouth.avatar}</span>
                      <div className="flex flex-col text-center sm:text-left">
                        <span className="text-[10px] sm:text-[11px] font-bold text-amber-400 leading-none">
                          {pSouth.name} (You)
                        </span>
                        <span className="text-[8px] sm:text-[9px] text-slate-400 leading-none mt-0.5">
                          {pSouth.seatIndex === activeRoom.dealerIndex ? 'Dealer' : 'NS'}
                        </span>
                      </div>
                    </div>
                  </div>
                )}

              {/* Overlays for Bidding & Trump Selection */}
              <div className="absolute inset-0 pointer-events-none z-50 flex items-center justify-center">
                <div className="pointer-events-auto">
{/* Bidding Control Panel */}
              {isBiddingActive && activeRoom.currentPlayerIndex === mySeatIndex && (
                <div className="bg-slate-950/95 backdrop-blur-md border border-amber-500/40 rounded-[2rem] p-4 flex flex-col gap-3 shadow-2xl glow-shadow-amber animate-in zoom-in-95 duration-200 transform scale-90 sm:scale-100 max-w-sm w-full">
                  <div className="flex flex-col gap-1 text-center">
                    <span className="text-[10px] uppercase font-mono tracking-widest text-amber-500 font-extrabold">
                      ⚡ Your Turn to Bid (Touch/Keyboard)
                    </span>
                    <h3 className="text-sm font-semibold text-slate-300">
                      Current Bid: <span className="text-amber-400 font-bold">{activeRoom.currentBid > 14 ? activeRoom.currentBid : 'No bids yet'}</span>
                    </h3>
                  </div>

                  {/* Responsive Bidding Controls */}
                  <div className="flex flex-col gap-3">
                    {/* 1. Precise Touch Slider */}
                    <div className="flex flex-col gap-2 bg-slate-900/70 p-4 rounded-3xl border border-slate-700/50 shadow-inner">
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-[10px] font-mono uppercase tracking-widest text-slate-400">Target Bid</span>
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-black text-amber-400 bg-amber-500/10 px-3 py-1 rounded-xl border border-amber-500/30 shadow-[0_0_15px_rgba(245,158,11,0.1)]">
                            {kbdSelectedBid}
                          </span>
                        </div>
                      </div>
                      <div className="relative flex items-center h-8">
                        <input
                          type="range"
                          min={activeRoom.currentBid + 1}
                          max={28}
                          value={kbdSelectedBid}
                          onChange={(e) => setKbdSelectedBid(parseInt(e.target.value))}
                          className="w-full h-1.5 bg-slate-950 rounded-full appearance-none cursor-pointer accent-amber-500 focus:outline-hidden hover:accent-amber-400 transition-all"
                        />
                        <div className="absolute -bottom-5 left-0 right-0 flex justify-between text-[9px] font-mono font-bold text-slate-600 px-1 uppercase tracking-tighter">
                          <span>Min {activeRoom.currentBid + 1}</span>
                          <span>Max 28</span>
                        </div>
                      </div>
                    </div>

                    {/* 2. Scrollable Quick Tap Row */}
                    <div className="flex flex-col gap-2 mt-4">
                      <span className="text-[10px] font-mono uppercase tracking-widest text-slate-500 text-left pl-1 font-bold">Quick Select</span>
                      <div className="flex gap-2 overflow-x-auto pb-2 px-1 scrollbar-none snap-x">
                        {Array.from({ length: 28 - (activeRoom.currentBid + 1) + 1 }).map((_, i) => {
                          const bidVal = (activeRoom.currentBid + 1) + i;
                          const isFocused = bidVal === kbdSelectedBid;
                          return (
                            <button
                              key={bidVal}
                              onClick={() => setKbdSelectedBid(bidVal)}
                              className={`shrink-0 w-12 h-12 rounded-2xl text-[13px] font-black transition-all snap-center flex flex-col items-center justify-center border shadow-sm ${
                                isFocused
                                  ? 'bg-amber-400 text-slate-950 border-white ring-4 ring-amber-500/40 scale-110 shadow-lg shadow-amber-500/30 z-10'
                                  : 'bg-slate-900/90 text-slate-400 border-slate-800 hover:bg-slate-800 cursor-pointer hover:text-slate-200'
                              }`}
                            >
                              <span className="leading-none">{bidVal}</span>
                              {bidVal >= 16 && bidVal <= 24 && (
                                <span className={`text-[8px] font-mono mt-0.5 leading-none opacity-80 ${isFocused ? 'text-slate-950 font-black' : 'text-slate-600'}`}>
                                  [{bidVal}]
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                  {/* 3. Pass & Confirm Actions & Single Hand */}
                    <div className="flex flex-col gap-2">
                      <div className="flex gap-2">
                        <button
                          onClick={() => {
                            if (gameMode === 'computer') {
                              handleLocalPlaceBid('pass');
                            } else {
                              placeMultiplayerBid(activeRoom.roomId, userId, 'pass').catch(err =>
                                console.error('Failed to pass in multiplayer:', err)
                              );
                            }
                          }}
                          className="flex-1 py-2.5 rounded-xl bg-slate-850 hover:bg-slate-800 border border-slate-700 text-slate-200 font-bold text-xs uppercase tracking-wider transition-all cursor-pointer hover:border-slate-500 hover:scale-[1.02] active:scale-95 flex items-center justify-center gap-1"
                        >
                          <span>Pass</span>
                          <span className="text-[9px] font-mono opacity-50 lowercase">[esc]</span>
                        </button>

                        {kbdSelectedBid > activeRoom.currentBid && (
                          <button
                            onClick={() => {
                              if (gameMode === 'computer') {
                                handleLocalPlaceBid(kbdSelectedBid);
                              } else {
                                placeMultiplayerBid(activeRoom.roomId, userId, kbdSelectedBid).catch(err =>
                                  console.error('Failed to bid in multiplayer:', err)
                                );
                              }
                            }}
                            className="flex-1 py-2.5 rounded-xl bg-gradient-to-r from-amber-400 to-amber-500 hover:from-amber-500 hover:to-amber-600 text-slate-950 font-black text-xs uppercase tracking-wider transition-all cursor-pointer hover:scale-[1.02] active:scale-95 flex items-center justify-center gap-1 shadow-lg shadow-amber-500/15"
                          >
                            <span>Bid {kbdSelectedBid}</span>
                            <span className="text-[9px] font-mono opacity-60 lowercase">[enter]</span>
                          </button>
                        )}
                      </div>
                      
                      {/* Single Hand (29) Button - Only if criteria met */}
                      {(() => {
                        const myHand = sortCards(activeRoom?.hands[userId] || []);
                        const suitCounts: Record<Suit, number> = { H: 0, D: 0, C: 0, S: 0, JK: 0 };
                        for(const card of myHand) suitCounts[card.suit]++;
                        let bestSuit: Suit = 'H'; let maxPower = -1;
                        for(const s of ['H', 'D', 'C', 'S'] as Suit[]) { if(suitCounts[s] > maxPower) { maxPower = suitCounts[s]; bestSuit = s; } }
                        const trumpCards = myHand.filter(c => c.suit === bestSuit);
                        
                        const hasJ9A10 = ['J', '9', 'A', '10'].every(r => trumpCards.some(c => c.rank === r));
                        const outsideAces = myHand.filter(c => c.suit !== bestSuit && c.rank === 'A').length;
                        const hasVoid = (['H', 'D', 'C', 'S'] as Suit[]).some(s => s !== bestSuit && myHand.filter(c => c.suit === s).length === 0);

                        if (hasJ9A10 && outsideAces >= 2 && hasVoid && activeRoom.currentBid < 29) {
                          return (
                            <button
                              onClick={() => {
                                if (gameMode === 'computer') {
                                  handleLocalPlaceBid(29);
                                } else {
                                  placeMultiplayerBid(activeRoom.roomId, userId, 29).catch(console.error);
                                }
                              }}
                              className="w-full py-3 rounded-xl bg-gradient-to-r from-red-500 to-rose-600 hover:from-red-600 hover:to-rose-700 text-white font-black text-xs uppercase tracking-widest shadow-lg shadow-red-500/30 animate-pulse border-2 border-white/20 transition-all cursor-pointer"
                            >
                              🚀 Single Hand (Bid 29)
                            </button>
                          );
                        }
                        return null;
                      })()}
                    </div>

                    {/* Keyboard Shortcuts Hint */}
                    <div className="text-center p-2 bg-slate-900/40 rounded-xl border border-slate-800/60 text-[9px] text-slate-400">
                      <div className="font-semibold text-amber-500 uppercase tracking-wider mb-0.5">⌨️ Keyboard Shortcuts</div>
                      <div className="flex flex-wrap justify-center gap-x-2 gap-y-0.5 opacity-90 leading-tight">
                        <span><kbd className="px-1 py-0.2 bg-slate-950 rounded text-slate-300 border border-slate-800">1</kbd>-<kbd className="px-1 py-0.2 bg-slate-950 rounded text-slate-300 border border-slate-800">9</kbd> Quick (16-24)</span>
                        <span><kbd className="px-1 py-0.2 bg-slate-950 rounded text-slate-300 border border-slate-800">←</kbd><kbd className="px-1 py-0.2 bg-slate-950 rounded text-slate-300 border border-slate-800">→</kbd> Adjust</span>
                        <span><kbd className="px-1 py-0.2 bg-slate-950 rounded text-slate-300 border border-slate-800">Enter</kbd> Confirm</span>
                        <span><kbd className="px-1 py-0.2 bg-slate-950 rounded text-slate-300 border border-slate-800">Esc</kbd> Pass</span>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Double Challenge Switch Panel */}
              {(isTrumpSelectionActive || activeRoom.status === 'playing') &&
                activeRoom.tricksWon.NS === 0 &&
                activeRoom.tricksWon.EW === 0 &&
                activeRoom.currentTrick.length === 0 &&
                !activeRoom.isDoubled &&
                !activeRoom.isRedoubled &&
                isOpponentOfBidder &&
                !doublePassed && (
                  <div className="bg-slate-900/90 backdrop-blur-xl border border-amber-500/30 rounded-[2.5rem] p-4 flex flex-col gap-3 text-center shadow-2xl glow-shadow-amber animate-in slide-in-from-bottom-10 duration-500 max-w-sm w-full mx-auto mb-8 border-b-4 border-b-amber-500 z-50">
                    <div className="flex flex-col gap-1">
                      <div className="flex items-center justify-center gap-2 mb-1">
                        <div className="h-px w-8 bg-amber-500/30"></div>
                        <span className="text-[11px] uppercase font-mono tracking-[0.2em] text-amber-500 font-black">
                          Challenge Round
                        </span>
                        <div className="h-px w-8 bg-amber-500/30"></div>
                      </div>
                      <h3 className="text-lg font-black text-white tracking-tight">
                        Double the Stakes?
                      </h3>
                      <p className="text-[10px] text-slate-400 font-medium px-4">
                        You can pressure Team <span className="text-amber-400 font-bold">{bidderTeam}</span> by doubling the game points!
                      </p>
                    </div>

                    <div className="grid grid-cols-2 gap-3 mt-1 px-2">
                      <button
                        onClick={() => setDoublePassed(true)}
                        className="group flex flex-col items-center gap-1.5 p-3 rounded-2xl bg-slate-800/40 border border-slate-700/50 hover:bg-slate-800 transition-all cursor-pointer"
                      >
                        <div className="w-8 h-8 rounded-full bg-slate-900 flex items-center justify-center text-slate-500 group-hover:text-slate-300 transition-colors">
                          <span className="text-xs font-black">1x</span>
                        </div>
                        <span className="text-[10px] font-black text-slate-400 group-hover:text-slate-200">PASS</span>
                      </button>
                      <button
                        onClick={() => {
                          if (gameMode === 'computer') {
                            handleLocalDouble();
                          } else {
                            doubleMultiplayer(activeRoom.roomId, playerTeam).catch(err =>
                              console.error('Failed to double in multiplayer:', err)
                            );
                          }
                          setDoublePassed(true);
                        }}
                        className="group flex flex-col items-center gap-1.5 p-3 rounded-2xl bg-amber-500/10 border border-amber-500/40 hover:bg-amber-500/20 transition-all cursor-pointer shadow-lg shadow-amber-500/5"
                      >
                        <div className="w-8 h-8 rounded-full bg-amber-500 flex items-center justify-center text-slate-950 animate-pulse">
                          <span className="text-xs font-black text-slate-950">2x</span>
                        </div>
                        <span className="text-[10px] font-black text-amber-500">DOUBLE</span>
                      </button>
                    </div>
                  </div>
                )}

              {/* Redouble Challenge Switch Panel */}
              {(isTrumpSelectionActive || activeRoom.status === 'playing') &&
                activeRoom.tricksWon.NS === 0 &&
                activeRoom.tricksWon.EW === 0 &&
                activeRoom.currentTrick.length === 0 &&
                activeRoom.isDoubled &&
                !activeRoom.isRedoubled &&
                isBidderTeam &&
                !doublePassed && (
                  <div className="bg-slate-900/90 backdrop-blur-xl border border-red-500/30 rounded-[2.5rem] p-4 flex flex-col gap-3 text-center shadow-2xl glow-shadow-rose animate-in slide-in-from-bottom-10 duration-500 max-w-sm w-full mx-auto mb-8 border-b-4 border-b-red-500 z-50">
                    <div className="flex flex-col gap-1">
                      <div className="flex items-center justify-center gap-2 mb-1">
                        <div className="h-px w-8 bg-red-500/30"></div>
                        <span className="text-[11px] uppercase font-mono tracking-[0.2em] text-red-500 font-black">
                          Counter-Challenge
                        </span>
                        <div className="h-px w-8 bg-red-500/30"></div>
                      </div>
                      <h3 className="text-lg font-black text-white tracking-tight">
                        Redouble to 4x?
                      </h3>
                      <p className="text-[10px] text-slate-400 font-medium px-4">
                        The opponents doubled! Quadruple the points to show your confidence.
                      </p>
                    </div>

                    <div className="grid grid-cols-2 gap-3 mt-1 px-2">
                      <button
                        onClick={() => setDoublePassed(true)}
                        className="group flex flex-col items-center gap-1.5 p-3 rounded-2xl bg-slate-800/40 border border-slate-700/50 hover:bg-slate-800 transition-all cursor-pointer"
                      >
                        <div className="w-8 h-8 rounded-full bg-slate-900 flex items-center justify-center text-slate-500 group-hover:text-slate-300 transition-colors">
                          <span className="text-xs font-black">2x</span>
                        </div>
                        <span className="text-[10px] font-black text-slate-400 group-hover:text-slate-200">STAY</span>
                      </button>
                      <button
                        onClick={() => {
                          if (gameMode === 'computer') {
                            handleLocalRedouble();
                          } else {
                            redoubleMultiplayer(activeRoom.roomId).catch(err =>
                              console.error('Failed to redouble in multiplayer:', err)
                            );
                          }
                          setDoublePassed(true);
                        }}
                        className="group flex flex-col items-center gap-1.5 p-3 rounded-2xl bg-red-500/10 border border-red-500/40 hover:bg-red-500/20 transition-all cursor-pointer shadow-lg shadow-red-500/5"
                      >
                        <div className="w-8 h-8 rounded-full bg-red-600 flex items-center justify-center text-white animate-pulse">
                          <span className="text-xs font-black">4x</span>
                        </div>
                        <span className="text-[10px] font-black text-red-500">REDOUBLE</span>
                      </button>
                    </div>
                  </div>
                )}

              
{/* Trump Suit Choice Overlay */}
              {isTrumpSelectionActive && (
                activeRoom.currentPlayerIndex === mySeatIndex ? (
                  <div className="bg-slate-950/95 backdrop-blur-md border border-emerald-500/40 rounded-[2rem] p-4 flex flex-col gap-3 text-center shadow-2xl glow-shadow-emerald animate-in zoom-in-95 duration-200 transform scale-90 sm:scale-100 max-w-md w-full">
                    <div className="flex flex-col gap-1">
                      <span className="text-[10px] uppercase font-mono tracking-widest text-emerald-400">
                        You won the Bidding!
                      </span>
                      <h3 className="text-sm font-semibold text-slate-300">
                        Secretly Choose the Trump Suit
                      </h3>
                      <p className="text-[11px] text-slate-500 max-w-xs mx-auto mt-0.5 leading-relaxed">
                        Select a suit from your full 8-card hand. It won't be revealed until someone asks!
                      </p>
                    </div>

                    {/* Single Hand Toggle switch */}
                    <div className="bg-slate-900/60 p-3 rounded-xl border border-slate-800/80 flex items-center justify-between text-left max-w-sm mx-auto w-full">
                      <div className="flex flex-col gap-0.5">
                        <span className="text-xs font-bold text-white flex items-center gap-1.5">
                          👑 Declare Single Hand (Solo)
                        </span>
                        <span className="text-[9px] text-slate-400 leading-normal">
                          You play completely alone! Opponents win instantly if they take even 1 trick (+3 / -3 game points).
                        </span>
                      </div>
                      <button
                        onClick={() => setDeclareSingleHand(prev => !prev)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-black transition-all cursor-pointer ${
                          declareSingleHand
                            ? 'bg-amber-500 text-slate-950 shadow-md shadow-amber-500/15'
                            : 'bg-slate-850 text-slate-400 hover:text-slate-200 border border-slate-700'
                        }`}
                      >
                        {declareSingleHand ? 'ON' : 'OFF'}
                      </button>
                    </div>

                    <div className="grid grid-cols-5 gap-1.5">
                      {(['H', 'D', 'C', 'S', 'JK'] as Suit[]).map((suit) => (
                        <button
                          key={suit}
                          onClick={() => {
                            if (gameMode === 'computer') {
                              handleLocalSelectTrump(suit);
                            } else {
                              selectMultiplayerTrump(activeRoom.roomId, suit, declareSingleHand, userId).catch(err =>
                                console.error('Failed to select trump in multiplayer:', err)
                              );
                              setDeclareSingleHand(false);
                            }
                          }}
                          className={`py-3 rounded-xl bg-slate-900 border border-slate-800 hover:bg-slate-800 hover:border-slate-700 hover:scale-105 active:scale-95 transition-all flex flex-col items-center justify-center gap-1 cursor-pointer ${
                            suit === 'JK' ? 'border-amber-500/40 text-amber-400 font-extrabold' : ''
                          }`}
                        >
                          <span className="text-2xl">{SUIT_SYMBOLS[suit]}</span>
                          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                            {SUIT_NAMES[suit]}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="bg-slate-950/80 backdrop-blur-md border border-slate-800/60 rounded-3xl p-6 flex flex-col items-center gap-4 text-center shadow-2xl animate-in fade-in zoom-in-95 duration-300">
                    <div className="relative w-12 h-12 flex items-center justify-center">
                      <div className="absolute inset-0 rounded-full border-2 border-emerald-500/20 animate-ping"></div>
                      <span className="text-2xl">⏳</span>
                    </div>
                    <div className="flex flex-col gap-1">
                      <h3 className="text-white font-bold tracking-tight">Waiting for Bidder</h3>
                      <p className="text-xs text-slate-400 max-w-[200px]">
                        {activeRoom.players.find(p => p.seatIndex === activeRoom.currentPlayerIndex)?.name || 'The Bidder'} is selecting the secret Trump suit.
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-500/10 rounded-full border border-emerald-500/20">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                      <span className="text-[10px] font-mono text-emerald-400 font-bold uppercase tracking-wider">Opponents received all 8 cards</span>
                    </div>
                  </div>
                )
              )}
            
                </div>
              </div>
              </div>

              {/* Hand outcome overlay for rotating dealing */}
              {activeRoom.status === 'ended' && (
                <div className="bg-slate-950/90 border border-slate-800/80 rounded-2xl p-6 text-center flex flex-col items-center gap-4 animate-in fade-in zoom-in-95 duration-200">
                  <span className="text-3xl">🏁</span>
                  <div className="flex flex-col gap-1">
                    <h3 className="text-lg font-bold text-white">Hand Complete</h3>
                    <p className="text-xs text-slate-400 max-w-sm">
                      {activeRoom.messages[activeRoom.messages.length - 1]?.text}
                    </p>
                  </div>
                  {gameMode === 'computer' ? (
                    <button
                      onClick={handleNextLocalHand}
                      className="px-6 py-2.5 rounded-xl bg-amber-500 text-slate-950 font-bold text-sm hover:bg-amber-600 transition-colors flex items-center gap-1.5 cursor-pointer"
                    >
                      <RotateCcw className="w-4 h-4" />
                      <span>Deal Next Hand</span>
                    </button>
                  ) : (
                    <div className="text-xs text-slate-500 italic">
                      Waiting for room creator to launch the next hand...
                    </div>
                  )}
                </div>
              )}

              {/* Interactive Player Hand */}
              {(activeRoom.status === 'playing' || activeRoom.status === 'bidding' || activeRoom.status === 'trump_selection') && (
                <div className="bg-slate-950/40 border border-slate-800/50 rounded-2xl p-4 flex flex-col gap-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-400 uppercase tracking-wider pl-1">
                      {activeRoom.status === 'bidding'
                        ? "Your Hand Cards (Bidding Phase - 4 dealt)"
                        : activeRoom.status === 'trump_selection'
                        ? "Your Hand Cards (Select Trump Suit)"
                        : "Your Hand Cards"}
                    </span>
                    {/* Ask for Trump trigger if void in led suit */}
                    {activeRoom.status === 'playing' &&
                      !activeRoom.trumpRevealed &&
                      activeRoom.currentTrick.length > 0 &&
                      activeRoom.currentPlayerIndex === mySeatIndex &&
                      !myHand.some(c => c.suit === activeRoom.currentTrick[0].card.suit) && (
                        <button
                          onClick={handleAskForTrump}
                          className="px-3 py-1.5 rounded-xl bg-red-500 hover:bg-red-600 text-white font-bold text-xs uppercase tracking-wider shadow-lg shadow-red-500/10 animate-pulse transition-all cursor-pointer"
                        >
                          🚨 Ask to Reveal Trump
                        </button>
                      )}
                  </div>

                  {/* Playing Cards container */}
                  <div className="flex flex-wrap justify-center gap-2">
                    {myHand.map((card) => {
                      const playable = getPlayableStatus(card, activeRoom);
                      return (
                        <motion.div key={card.id} layoutId={`card-${card.id}`}>
                          <PlayingCard
                            card={card}
                            playable={playable}
                            onClick={() => handleCardClick(card)}
                          />
                        </motion.div>
                      );
                    })}

                    {myHand.length === 0 && (
                      <span className="text-xs text-slate-500 italic py-4">No cards remaining.</span>
                    )}
                  </div>
                </div>
              )}

              </div>

            {/* Right Side: Scoreboard & Chat Drawer Panel */}
            <div className="w-full md:w-64 lg:w-72 flex flex-col gap-2 shrink-0">
              {/* Stats & History logs */}
              <div className="bg-slate-950/50 border border-slate-800/60 rounded-2xl p-4 flex flex-col gap-3 shadow-xl">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">
                    Hand History Log
                  </span>
                  {activeRoom.lastTrick && activeRoom.lastTrick.length > 0 && (
                    <button
                      onClick={() => setShowLastTrick(!showLastTrick)}
                      className="text-[9px] font-bold text-amber-500 hover:text-amber-400 uppercase tracking-tight flex items-center gap-1 border border-amber-500/20 px-1.5 py-0.5 rounded hover:bg-amber-500/10 transition-colors cursor-pointer"
                    >
                      <Eye className="w-2.5 h-2.5" />
                      {showLastTrick ? 'Hide Last Trick' : 'Last Trick'}
                    </button>
                  )}
                </div>
                <div className="flex flex-col gap-1.5 max-h-[100px] overflow-y-auto pr-1">
                  {activeRoom.handHistory.map((item, idx) => (
                    <div key={idx} className="bg-slate-900/60 border border-slate-850 p-2 rounded-xl flex items-center justify-between text-[11px]">
                      <div className="flex flex-col">
                        <span className="font-semibold text-white">
                          Bid {item.targetBid} by {item.bidderTeam}
                        </span>
                        <span className="text-[10px] text-slate-400">
                          NS: {item.pointsNS} | EW: {item.pointsEW}
                        </span>
                      </div>
                      <span className={`font-bold px-1.5 py-0.5 rounded-sm ${item.winner === 'NS' ? 'bg-amber-500/10 text-amber-400' : 'bg-slate-800 text-slate-300'}`}>
                        {item.winner} won
                      </span>
                    </div>
                  ))}

                  {activeRoom.handHistory.length === 0 && (
                    <span className="text-[11px] text-slate-600 italic py-2 pl-1">No rounds played yet.</span>
                  )}
                </div>
              </div>

              {/* Real-time Game Chat and System Logs */}
              <div className="bg-slate-950/50 border border-slate-800/60 rounded-2xl p-4 flex flex-col gap-3 shadow-xl flex-1 min-h-[150px] lg:min-h-0">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                    <MessageCircle className="w-4 h-4 text-amber-500" />
                    <span>Table Chat & Logs</span>
                  </span>
                </div>

                {/* Messages stream */}
                <div className="flex-1 overflow-y-auto bg-slate-900/40 rounded-xl p-3 flex flex-col gap-2 max-h-[150px] lg:max-h-[250px]">
                  {activeRoom.messages.map((msg) => {
                    const isSystem = msg.senderId === 'system';
                    const isMe = msg.senderId === userId;

                    if (isSystem) {
                      return (
                        <div key={msg.id} className="text-[10px] text-slate-500 italic bg-slate-950/30 px-2.5 py-1.5 rounded-lg border border-slate-850/50">
                          {msg.text}
                        </div>
                      );
                    }

                    return (
                      <div
                        key={msg.id}
                        className={`flex flex-col max-w-[85%] rounded-2xl p-2 px-3 text-xs ${
                          isMe
                            ? 'bg-amber-500 text-slate-950 ml-auto rounded-tr-none'
                            : 'bg-slate-800 text-slate-100 mr-auto rounded-tl-none'
                        }`}
                      >
                        <span className={`text-[9px] font-bold uppercase mb-0.5 ${isMe ? 'text-slate-800' : 'text-slate-400'}`}>
                          {msg.senderName}
                        </span>
                        <p className="leading-tight font-medium">{msg.text}</p>
                      </div>
                    );
                  })}
                  <div ref={chatEndRef} />
                </div>

                {/* Quick Chat Presets */}
                <div className="flex flex-col gap-1 border-t border-slate-900 pt-2" id="quick-chat-container">
                  <span className="text-[9px] uppercase font-mono text-slate-500 font-bold tracking-wider pl-1">Quick Presets</span>
                  <div className="flex flex-wrap gap-1">
                    {[
                      "Good Luck! 🍀",
                      "Nice Hand! 👍",
                      "No Trump? 🤔",
                      "Save me, partner! 🛡️",
                      "Oops! 😅",
                      "Double! 🔥"
                    ].map((msgText) => (
                      <button
                        key={msgText}
                        onClick={() => sendQuickChat(msgText)}
                        className="px-2 py-1 rounded-lg bg-slate-900 hover:bg-slate-850 border border-slate-800 hover:border-amber-500/30 text-[10px] text-slate-300 font-medium transition-all active:scale-95 cursor-pointer"
                      >
                        {msgText}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Chat input form */}
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value.substring(0, 100))}
                    onKeyDown={(e) => e.key === 'Enter' && handleSendChat()}
                    placeholder="Type message..."
                    className="flex-1 bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-200 focus:outline-hidden focus:border-amber-500 transition-colors"
                  />
                  <button
                    onClick={handleSendChat}
                    className="p-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 transition-colors cursor-pointer"
                  >
                    <Send className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* 4. RULES MODAL OVERLAY */}
      {showRuleModal && (
        <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm z-50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 max-w-lg w-full shadow-2xl flex flex-col gap-4 animate-in fade-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h2 className="text-xl font-bold font-display text-white">How to Play Twenty-Nine (29)</h2>
              <button
                onClick={() => setShowRuleModal(false)}
                className="p-1 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>

            <div className="text-xs text-slate-300 flex flex-col gap-3 max-h-[380px] overflow-y-auto pr-1">
              <p>
                <strong>Twenty-Nine (29)</strong> is an exciting trick-taking game played by 4 players in fixed partnerships (North-South vs East-West).
              </p>

              <div>
                <h4 className="font-bold text-amber-400 mb-1">1. Card Ranks & Point Values</h4>
                <p>Only 32 cards of a standard deck are used. Point values are:</p>
                <ul className="list-disc pl-5 mt-1 flex flex-col gap-1">
                  <li><strong>Jack (J)</strong> = 3 points (Highest Rank)</li>
                  <li><strong>Nine (9)</strong> = 2 points</li>
                  <li><strong>Ace (A)</strong> = 1 point</li>
                  <li><strong>Ten (10)</strong> = 1 point</li>
                  <li><strong>King (K), Queen (Q), Eight (8), Seven (7)</strong> = 0 points</li>
                </ul>
                <p className="mt-1">
                  The rank hierarchy is: <strong>J &gt; 9 &gt; A &gt; 10 &gt; K &gt; Q &gt; 8 &gt; 7</strong>.
                  Total card points is 28. Winning the last trick grants <strong>+1 extra point</strong>, making 29 total points.
                </p>
              </div>

              <div>
                <h4 className="font-bold text-amber-400 mb-1">2. Bidding</h4>
                <p>
                  Each player is dealt 4 cards first. Bidding begins at dealer's left from 16 up to 28. Each bid must exceed the previous. Players can say "Pass".
                  The highest bidder wins the bid, choosing the secret Trump Suit.
                </p>
              </div>

              <div>
                <h4 className="font-bold text-amber-400 mb-1">3. Gameplay & Asking Trump</h4>
                <p>
                  Remaining 4 cards are dealt. The player to dealer's left leads the first trick. You must follow suit if possible.
                  If void, you can discard any card, or ask to <strong>reveal Trump</strong>.
                  If Trump is revealed, any player void of lead suit can trump the trick. Highest trump played wins, otherwise highest card of lead suit.
                </p>
              </div>

              <div>
                <h4 className="font-bold text-amber-400 mb-1">4. Scoring Match Points</h4>
                <p>
                  If the bidder's team gets at least as many points as their bid, they win +1 game point. If they fail, the opponents win +1 game point.
                  First team to reach <strong>6 game points</strong> wins the entire match!
                </p>
              </div>

              <div>
                <h4 className="font-bold text-amber-400 mb-1">5. Royal Marriage Rule (K & Q)</h4>
                <p>
                  If a player holds both the <strong>King (K)</strong> and <strong>Queen (Q)</strong> of the trump suit (a "marriage"), their team gains a 4-point advantage upon reveal:
                </p>
                <ul className="list-disc pl-5 mt-1 flex flex-col gap-1 text-[11px]">
                  <li>
                    <strong>Bidder's Team:</strong> Target is <strong>decreased by 4</strong> (minimum possible target is 16).
                    <br />
                    <span className="text-slate-400 font-mono italic">👉 Example: You bid 21, and you reveal trump and have K&Q of trump. Your new target is 17!</span>
                  </li>
                  <li>
                    <strong>Opponent's Team:</strong> Target is <strong>increased by 4</strong> (maximum possible target is 28).
                    <br />
                    <span className="text-slate-400 font-mono italic">👉 Example: Opponent bid 18, and you reveal trump with K&Q of trump. Their target increases to 22!</span>
                  </li>
                </ul>
              </div>

              <div>
                <h4 className="font-bold text-amber-400 mb-1">6. Single Hand (Solo Challenge) & Multipliers</h4>
                <p>
                  <strong>Single Hand:</strong> The bidder can declare a <strong>Single Hand (Solo)</strong> challenge instead of a normal trump. Their partner sits out. The bidder must win <strong>all 8 tricks</strong>. Success yields <strong>+3 points</strong>, failure is <strong>-3 points</strong> (awarded to opponents).
                </p>
                <p className="mt-2">
                  <strong>Doubling (Double & Redouble):</strong> 
                  Opponents can <strong>Double</strong> a bid before the match starts, doubling the match points won/lost. The bidding team can then <strong>Redouble</strong>, quadrupling the match points!
                </p>
                <p className="mt-2">
                  <strong>28-Point Full Bonus:</strong> 
                  If a team successfully fulfills a normal bid and captures all 28 points, they are awarded an extra game point (<strong>+2 points</strong> instead of +1)!
                </p>
              </div>

              <div>
                <h4 className="font-bold text-amber-400 mb-1">7. Hand Cancellations (Void Trumps)</h4>
                <p>
                  If Trump is revealed, and <strong>both players of the opponent team</strong> do not have a single card of the Trump suit, the hand is cancelled and restarted immediately. 
                </p>
              </div>

              <div>
                <h4 className="font-bold text-amber-400 mb-1">8. Joker Trump Rule</h4>
                <p>
                  A player can choose <strong>Joker (JK)</strong> as the Trump Suit.
                </p>
                <ul className="list-disc pl-5 mt-1 flex flex-col gap-1 text-[11px]">
                  <li>The Joker card acts as the highest possible Trump card.</li>
                  <li>It has <strong>0 card points</strong> but beats any standard suit card (including the Jack of Trump).</li>
                </ul>
              </div>
            </div>

            <button
              onClick={() => setShowRuleModal(false)}
              className="w-full py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 font-bold text-xs uppercase tracking-wider transition-colors cursor-pointer"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
