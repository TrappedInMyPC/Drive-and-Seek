// Quick chat. Only the number of the line travels, never any text, so nobody can send anything that is not on this list. Append only.
// [ruder, cleaner]
export const CHAT_TABS = ['Taunts', 'Hiding', 'Oh no', 'Mates'];
export const CHAT = [
  ['You drive like absolute shit', 'You drive like my nan'], ['Get fucked!', 'Get wrecked!'], ['Come and get me, dickhead', 'Come and get me'], ['Found you, you little shit', 'Found you!'],
  ['Eat my arse, slowcoach', 'Eat my dust, slowcoach'], ['Is that all you’ve fucking got?', 'Is that all you’ve got?'], ['Cry about it, arsehole', 'Cry about it'], ['Utter wanker', 'You utter melon'],
  ['Still haven’t fucking found me', 'Still haven’t found me'], ['Warm. Warmer. Nope, still shit', 'Warm. Warmer. Nope'], ['You drove right past me, you twat', 'You drove right past me'], ['I’m shitting bricks in here', 'I’m sweating in here'],
  ['Who the fuck honked?', 'Who honked?'], ['Piss off, this is my spot', 'Shove off, this is my spot'], ['Shh, for fuck’s sake', 'Shh!'], ['I can smell you from here', 'I can hear you from here'],
  ['Oh, for fuck’s sake', 'Oh, for goodness’ sake'], ['Shit shit shit shit', 'No no no no'], ['My arse is on fire', 'My car is on fire'], ['What the fuck was that?', 'What was that?'],
  ['That was bullshit', 'That was nonsense'], ['Who parked that fucking truck there?', 'Who parked that truck there?'], ['I’m upside down, bollocks', 'I’m upside down'], ['I meant to do that, piss off', 'I meant to do that'],
  ['Fuck yeah!', 'Oh yeah!'], ['Nice one, you beautiful bastard', 'Nice one, you legend'], ['Shit, sorry mate', 'Sorry, mate'], ['Holy shit, good drive', 'Wow, good drive'],
  ['Get your arse over here', 'Get over here'], ['One more round, you cowards', 'One more round?'], ['Cheers, dickhead', 'Cheers, mate'], ['I’m too pissed for this', 'I’m too tired for this'],
];
export const PER_TAB = 8;
export const chatText = (i, clean) => CHAT[i]?.[clean ? 1 : 0] || '';
