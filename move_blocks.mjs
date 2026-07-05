import fs from 'fs';
let content = fs.readFileSync('src/App.tsx', 'utf8');

// The Bidding Control Panel starts at:
// {/* Bidding Control Panel */}
// and ends before:
// {/* Trump Suit Choice Overlay */}
const biddingStart = content.indexOf('{/* Bidding Control Panel */}');
const trumpStart = content.indexOf('{/* Trump Suit Choice Overlay */}');
const trumpEnd = content.indexOf('</div>\n\n            {/* Right Side: Scoreboard & Chat Drawer Panel */}');

let biddingBlock = content.substring(biddingStart, trumpStart);
let trumpBlock = content.substring(trumpStart, trumpEnd);

content = content.replace(biddingBlock, '');
content = content.replace(trumpBlock, '');

// Now insert them inside the Compass board
// The compass board ends at:
//                )}
//              </div>
//
//              {/* Hand outcome overlay for rotating dealing */}

const insertPoint = content.indexOf('              </div>\n\n              {/* Hand outcome overlay for rotating dealing */}');

let overlays = `
              {/* Overlays for Bidding & Trump Selection */}
              <div className="absolute inset-0 pointer-events-none z-50 flex items-center justify-center">
                <div className="pointer-events-auto">
${biddingBlock.replace('className="bg-slate-950/90 border-2 border-amber-500/40 rounded-3xl p-5 flex flex-col gap-4 shadow-2xl glow-shadow-amber animate-in fade-in zoom-in-95 duration-200"', 'className="bg-slate-950/95 backdrop-blur-md border border-amber-500/40 rounded-[2rem] p-4 flex flex-col gap-3 shadow-2xl glow-shadow-amber animate-in zoom-in-95 duration-200 transform scale-90 sm:scale-100"')}
${trumpBlock.replace('className="bg-slate-950/80 border-2 border-emerald-500/40 rounded-2xl p-4 flex flex-col gap-4 text-center glow-shadow-emerald"', 'className="bg-slate-950/95 backdrop-blur-md border border-emerald-500/40 rounded-[2rem] p-4 flex flex-col gap-3 text-center shadow-2xl glow-shadow-emerald animate-in zoom-in-95 duration-200 transform scale-90 sm:scale-100"')}
                </div>
              </div>
`;

content = content.slice(0, insertPoint) + overlays + content.slice(insertPoint);

fs.writeFileSync('src/App.tsx', content);
