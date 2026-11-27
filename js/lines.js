// What the keeper says. Each line is tagged with the moment it fits.
// Drafted with AI. {zone} and {habit} are filled in by the game.
// A line isn't reused until the others for that moment have been said.

export const LINES = {
  firstMeeting: [
    "New face. Let's see what you've got.",
    "Never seen you before. That won't last.",
    "Go on then. Show me how you shoot.",
  ],
  welcomeBack: [
    "Back already? I remember you.",
    "Oh, it's you. I kept notes.",
    "Welcome back. I haven't forgotten a thing.",
  ],
  readAndSaved: [
    "Saw that coming.",
    "{zone}. Of course it was.",
    "You're easier to read than you think.",
    "I was there before the ball was.",
    "Same old you.",
  ],
  reactedAndSaved: [
    "Too close to me.",
    "Reflexes.",
    "You'll have to try harder than that.",
    "Straight at me? Bold.",
  ],
  fooled: [
    "...How?",
    "I was so sure.",
    "Fine. You got me that time.",
    "You're learning. Annoying.",
  ],
  goal: [
    "Lucky.",
    "Didn't see that one.",
    "Hm. Noted.",
    "Enjoy it. I'm writing that down.",
  ],
  miss: [
    "The goal's this way.",
    "I didn't even have to move.",
    "Nerves?",
  ],
  roundWon: [
    "Next round, I'll know you better.",
    "Don't get comfortable.",
  ],
  roundLost: [
    "Same time tomorrow?",
    "I'll be here. Remembering.",
  ],
};

export class Voice {
  constructor(rnd) {
    this.rnd = rnd;
    this.unused = {};
  }

  say(moment, vars = {}) {
    if (!this.unused[moment] || this.unused[moment].length === 0) this.unused[moment] = [...LINES[moment]];
    const pool = this.unused[moment];
    const line = pool.splice(Math.floor(this.rnd() * pool.length), 1)[0];
    return line.replace(/\{(\w+)\}/g, (_, k) => {
      const v = vars[k] ?? '';
      return k === 'zone' ? v.charAt(0).toUpperCase() + v.slice(1) : v;
    });
  }
}
