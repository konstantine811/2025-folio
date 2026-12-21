import type { PikCue } from "../pik/pik-dialogue";
import type { PaLine } from "../ship/ship-announcements";
import type { Keepsake } from "../tour/keepsakes";

// The original Ukrainian scripts are also used for voice generation.
// Keep the translated text on the same cue IDs and load it with the tour.
export const subtitles: Record<PikCue, string> = {
  wake: "I’m Pik! I’ll follow you. Turn around and head for the airlock behind the chair.",
  door: "The airlock is locked. See the terminal to the right of the door?",
  reader: "There it is. Confirm access on the screen.",
  unlock: "Access granted. Opening the airlock.",
  passage: "Head straight down the corridor and up the stairs to the portal.",
  bay: "The portal is offline. The console is to the left of the ring.",
  power: "Power up the portal at this console.",
  choose: "We’re online! Choose a world.",
  back: "Go back to the console and choose a world.",
  cubes: "Cubic Worlds. Climb up to the center of the ring.",
  magic: "World of Magic. Climb up to the center of the ring.",
  code: "Codeworlds. Climb up to the center of the ring.",
  enter: "The portal is stable. Let’s go!",
  creator: "This is Konstantin Abramkin’s portfolio. He builds maps and 3D worlds for the web. You’re in one of them right now.",
  fields: "See the third hologram? Konstantin put eight thousand fields on one map. You can even watch the farm equipment move.",
  guide: "I’m Pik, Obrii’s onboard assistant. I know every door code on the ship. I just can’t reach the buttons.",
  radio: "They’re playing Distant Orbit in the radio room. I’m learning to dance to it. So far I can only march.",
  album: "Everyone in these photos is looking at the camera. I wonder who was behind it.",
  leaf: "That leaf turned toward the lamp. I do that sometimes too.",
  sprout: "I’m counting sprouts. With all these leaves I get a different number every time.",
  monitor: "If I watch these waves long enough, I start nodding in time.",
  tune: "The bass sounds best here. I can feel it through the deck.",
  cups: "Think I should get a mug of my own? For screws.",
  panel: "I can almost reach the keys from here. Just a few more centimeters…",
  mouse: "A mouse! Don’t scare her. She’s been aboard longer than I have.",
  rat: "A rat in the hall. Logging it with sanitation… for the third time this week.",
  caught: "Caught her? Let her go! She’s on the crew roster.",
  alarm: "Alert! Pressure is dropping. Follow me to the ship’s computer on the bridge.",
  alarmTerminal: "Here’s the terminal. Press E to open it.",
  alarmType: "Type pressure.reset() and press Enter. If you forget, try help.",
  restored: "Pressure is back to normal. Thanks, pilot!",
  dance: "Watch this! I’ve been practicing to Distant Orbit.",
  window: "Earth turns slowly. Wait a bit and you’ll see Kyiv pass beneath us.",
  station: "I don’t like this station. Bring back Distant Orbit.",
  arah: "Arah. Beyond the ring lie a desert and a robot factory. Take cover by the rocks.",
  launch: "Starting the portal…",
  retune: "Connecting channels…",
  drip: "Another drip. Just condensation from the pipes. Nothing to worry about.",
};

export const announcements: Record<PaLine, string> = {
  pressure: "Attention, crew. Pressure check complete on deck three. All readings normal.",
  hatch: "Reminder. The airlock between the observation deck and the corridor closes automatically.",
  mice: "Please don’t feed the mice in the radio room. They already eat very well.",
  orbit: "Obrii is in a stable orbit at an altitude of 412 kilometers.",
  portal: "Portal on standby. All personnel must stay clear of the ring.",
  lunch: "Lunch break. The starboard café is open.",
  alarm: "Warning! Pressure drop in line three.",
  restored: "Power restored. All systems normal.",
};

export const notes: Record<Keepsake["topic"], [string, string]> = {
  start: ["After my shift", "In 2015 I worked at a factory. After each shift I sat down at my computer and taught myself to code. A year and a half later, I got my first web development job at Computools."],
  blender: ["Blender", "I use Blender to model, rig and animate characters. My experiments include a robot, motion controlled by drivers and grass scattered across a surface."],
  three: ["Three.js", "As a kid, I made up stories in games. Now I build worlds in the browser. My experiments with particles, waves and physics grew into interactive Three.js scenes."],
  kernel: ["8,000 fields", "At Kernel, we needed to display 8,000 fields on a map without lag. I got so caught up in the boundary problem that I sketched solutions on the fogged-up window of a trolleybus."],
  ride: ["On two wheels", "Cycling is one of my hobbies. At work I deal with routes and maps. In my free time I love heading out on the road myself."],
  quiet: ["Meditation", "I practice meditation. On the ship, I set aside a spot among the plants where you can pause for a minute and listen to the air moving."],
  print: ["My family", "These two pictures are from our family album. I put them on the desk below my favorite books to keep a little piece of home with me in orbit."],
  draft: ["From sketch to code", "I learn by doing. On the left is a convex hull for points on a map. On the right is a model made of triangles. At DREAM I built an interactive map of Ukraine’s reconstruction."],
  dune: ["Books and worlds", "I love Frank Herbert’s Dune and the books of Carlos Castaneda. Physics has fascinated me since school. Books and games gave me ideas for my own stories."],
  atomic: ["Books and practice", "One book on my shelf is James Clear’s Atomic Habits. Next to my programming books I keep a notebook for exercises. In the radio room it’s open to a page of geometry."],
};
