const fs = require('fs');
let content = fs.readFileSync('src/App.tsx', 'utf8');

// 1. Extract Bidding Control Panel
const biddingStart = content.indexOf('{/* Bidding Control Panel */}');
let biddingEnd = content.indexOf('{/* Trump Suit Choice Overlay */}', biddingStart);
// Actually let's just find the closing brace for the condition
const trumpChoiceStart = content.indexOf('{/* Trump Suit Choice Overlay */}');
let trumpChoiceEnd = content.indexOf('</div>\n\n            {/* Right Side: Scoreboard & Chat Drawer Panel */}');

let biddingBlock = content.substring(biddingStart, trumpChoiceStart);
let trumpBlock = content.substring(trumpChoiceStart, trumpChoiceEnd);

// Remove from old location
content = content.replace(biddingBlock, '');
content = content.replace(trumpBlock, '');

// Adjust blocks to be absolute overlays
biddingBlock = biddingBlock.replace('className="bg-slate-950/90 border-2 border-amber-500/40 rounded-3xl p-5 flex flex-col gap-4 shadow-2xl glow-shadow-amber animate-in fade-in zoom-in-95 duration-200"', 'className="absolute inset-0 z-50 flex flex-col items-center justify-center bg-slate-950/80 backdrop-blur-md rounded-[2.5rem] sm:rounded-full"').replace('<div className="flex flex-col gap-1 text-center">', '<div className="bg-slate-950/90 border-2 border-amber-500/40 rounded-3xl p-4 sm:p-5 flex flex-col gap-4 shadow-2xl glow-shadow-amber animate-in fade-in zoom-in-95 duration-200 max-w-[90%] sm:max-w-md">\n<div className="flex flex-col gap-1 text-center">') + '</div>';

// Need to fix the extra div I added in the replacement above!
// wait, instead of regex replace, let's wrap the condition content.

