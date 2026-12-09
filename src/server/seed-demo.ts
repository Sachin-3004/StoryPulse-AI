import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  aiInsights,
  aiScriptAnalyses,
  analyticsImports,
  episodeAnalytics,
  episodes,
  experimentResults,
  experiments,
  notifications,
  reports,
  retentionPoints,
  scripts,
  series,
  subscriptions,
  users,
  workspaceMembers,
  workspaces,
} from '../db/schema.ts';
import { hashPassword } from './auth.ts';

export const DEMO_WORKSPACE_SLUG = 'northstar-entertainment-demo';
export const DEMO_USER_EMAIL = 'demo@northstarentertainment.studio';

interface DemoEpisodeSeed {
  num: number;
  title: string;
  description: string;
  duration: number;
  releaseDate: string;
  openingHook: string;
  mainConflict: string;
  emotionalTurningPoint: string;
  reveal: string;
  cliffhanger: string;
  endingType: string;
  views: number;
  uniqueViewers: number;
  avgWatch: number;
  completionRate: number;
  rewatchRate: number;
  continuationRate: number | null;
  paywallViews: number | null;
  paidConversions: number | null;
  revenue: number | null;
  ret: [number, number, number, number, number, number]; // 0s, 10s, 25%, 50%, 75%, 100%
  scriptText?: string;
}

const LAST_PROMISE_EPISODES: DemoEpisodeSeed[] = [
  {
    num: 1,
    title: 'Rain on Napier Bridge',
    description: 'Meera receives a voice note from Arjun three years after his disappearance, pulling her back to Chennai harbor at midnight.',
    duration: 120,
    releaseDate: '2026-10-01',
    openingHook: 'Unknown midnight voice note plays over rain-soaked harbor headlights within 4 seconds.',
    mainConflict: 'Meera must decide whether to abandon her engagement dinner to verify if Arjun is alive.',
    emotionalTurningPoint: 'Meera recognizes the brass train token left on the bridge railing.',
    reveal: 'The voice note was recorded forty minutes ago from inside her fiancé Vikram’s shipyard.',
    cliffhanger: 'A black sedan stops behind Meera; the passenger door opens revealing Arjun’s brother with a warning.',
    endingType: 'Shock Reveal Cliffhanger',
    views: 100000,
    uniqueViewers: 89400,
    avgWatch: 98,
    completionRate: 76.4,
    rewatchRate: 14.2,
    continuationRate: 84.5,
    paywallViews: null,
    paidConversions: null,
    revenue: null,
    ret: [100, 94.2, 88.5, 83.1, 79.4, 76.4],
    scriptText: `TITLE: THE LAST PROMISE — EPISODE 01: RAIN ON NAPIER BRIDGE
FORMAT: Vertical Microdrama (9:16) | Runtime: 2:00 | Language: Tamil (English Production Script)

[00:00] EXT. NAPIER BRIDGE, CHENNAI — NIGHT (HEAVY MONSOON RAIN)
Close-up on MEERA (27), silk saree drenched, phone trembling in her hand.
VOICE NOTE (ARJUN, static-laced): "Meera, if you still keep the brass token, do not sign Vikram's registry tomorrow. Meet me at Pillar Four."
Meera exhales sharply. Headlights sweep across her stunned face.

[00:18] INT. GRAND HOTEL BANQUET HALL — 20 MINUTES EARLIER (FLASHBACK)
Champagne glasses clink. VIKRAM (34), composed industrialist, adjusts Meera's bracelet.
VIKRAM: "Three years of waiting is over, Meera. Tomorrow our families merge."
Meera's phone buzzes. Unknown number. She steps onto the balcony and hits play.

[00:45] EXT. NAPIER BRIDGE — CONTINUOUS
Meera sprints past Pillar Three. On the wet iron railing sits a tarnished brass railway token — the exact charm she gave Arjun the night the ferry sank.
MEERA (whispering): "Arjun... you were never on that boat."

[01:15] CLOSE-UP ON PHONE SCREEN
Meera zooms in on the voice note waveform and audio metadata: "Recorded 23:12 — Ennore Dockyard Gate 2."
She freezes. Ennore Dockyard belongs to Vikram's shipping conglomerate.

[01:42] EXT. BRIDGE ROADWAY — NIGHT
Tires hiss on wet asphalt. A black sedan pulls alongside her. The rear window rolls down.
It is KARTHIK (Arjun's younger brother), bruised and breathless.
KARTHIK: "Get in now, Meera. Vikram knows you listened to the message."
SMASH CUT TO BLACK.`,
  },
  {
    num: 2,
    title: 'The Second Ledger',
    description: 'Karthik hides Meera inside an old press warehouse and reveals why Arjun faked his death.',
    duration: 125,
    releaseDate: '2026-10-02',
    openingHook: 'Karthik slams the car doors as two motorcycles weave through traffic behind them.',
    mainConflict: 'Meera refuses to believe Vikram framed Arjun until Karthik shows a forged manifest.',
    emotionalTurningPoint: 'Meera spots her father’s signature forged beside Vikram’s stamp.',
    reveal: 'The sinking was staged to bury an insurance audit.',
    cliffhanger: 'Vikram calls Meera calmly asking why her GPS shows her near the old printing press.',
    endingType: 'Suspense Call Cliffhanger',
    views: 82000,
    uniqueViewers: 74200,
    avgWatch: 91,
    completionRate: 71.2,
    rewatchRate: 11.4,
    continuationRate: 79.8,
    paywallViews: null,
    paidConversions: null,
    revenue: null,
    ret: [100, 92.8, 85.4, 79.2, 74.8, 71.2],
  },
  {
    num: 3,
    title: 'Paper Ashes',
    description: 'Meera returns home to retrieve her father’s lockbox key before Vikram arrives for the morning ritual.',
    duration: 118,
    releaseDate: '2026-10-03',
    openingHook: 'Meera slips through the courtyard gate at dawn while guards change shifts.',
    mainConflict: 'Strong opening suspense fades slightly during an extended family tea scene before the lockbox confrontation.',
    emotionalTurningPoint: 'Her mother pleads with Meera not to reopen old grief.',
    reveal: 'The lockbox is already empty except for a burned corner of a ferry ticket.',
    cliffhanger: 'Vikram walks down the stairs holding the missing key.',
    endingType: 'Direct Confrontation',
    views: 75000,
    uniqueViewers: 68100,
    avgWatch: 81,
    completionRate: 64.8,
    rewatchRate: 9.2,
    continuationRate: 74.1,
    paywallViews: null,
    paidConversions: null,
    revenue: null,
    ret: [100, 91.5, 82.0, 72.6, 68.1, 64.8],
  },
  {
    num: 4,
    title: 'Quiet Harbor',
    description: 'A slow-burn exposition episode introducing Detective Ramesh and the cold case files from 2023.',
    duration: 132,
    releaseDate: '2026-10-04',
    openingHook: 'Weak opening: 22 seconds of quiet office file-sorting and procedural radio chatter before Meera enters.',
    mainConflict: 'Detective Ramesh warns Meera that reopening the case will expose her own family.',
    emotionalTurningPoint: 'Ramesh reveals a witness photo taken six months ago in Kochi.',
    reveal: 'Arjun was photographed alive outside a maritime clinic.',
    cliffhanger: 'Ramesh locks the precinct door and slides a burner phone across the desk.',
    endingType: 'Mystery Escalation',
    views: 68500,
    uniqueViewers: 61800,
    avgWatch: 74,
    completionRate: 53.6,
    rewatchRate: 7.4,
    continuationRate: 71.2,
    paywallViews: null,
    paidConversions: null,
    revenue: null,
    // Pattern: Weak opening, strong middle hold!
    ret: [100, 78.4, 62.1, 59.8, 56.9, 53.6],
    scriptText: `TITLE: THE LAST PROMISE — EPISODE 04: QUIET HARBOR
FORMAT: Vertical Microdrama (9:16) | Runtime: 2:12 | Language: Tamil (English Production Script)

[00:00] INT. ARCHIVE ROOM, POLICE PRECINCT — MORNING
Fluorescent light flickers. A ceiling fan turns lazily.
DETECTIVE RAMESH (48) pours filter coffee into a steel tumbler, wipes his glasses, and flips through three dusty folders.
CLERK (O.S.): "Sir, the 2022 traffic logs are still unindexed."
RAMESH: "Leave them on the lower rack. Audit team won't check until Friday."
He takes two slow sips and straightens his collar.

[00:26] INT. PRECINCT CORRIDOR — CONTINUOUS
Meera pushes open the frosted glass door, holding the burned ferry ticket.
MEERA: "You closed the Ennore ferry inquiry in eleven days, Inspector. Why?"

[00:44] INT. ARCHIVE ROOM
Ramesh stops smiling. He shuts the blinds.
RAMESH: "Because the twelfth day would have sent your father to Puzhal prison, Meera."
Meera steps back, stunned.
RAMESH: "Your father wasn't a victim of Vikram's audit. He signed the transfer voluntarily to save your family mill."

[01:20] CLOSE-UP ON TABLE
Ramesh opens a sealed yellow envelope and slides out a grainy telephoto photograph dated six months ago — Kochi Shipyard Clinic.
Arjun stands in profile, scar across his collarbone, speaking to a harbor doctor.
MEERA (eyes filling): "He knew I was looking for him... and he never called."

[01:54] INT. ARCHIVE ROOM
Ramesh locks the wooden door and pushes a cheap black burner phone toward her.
RAMESH: "There is one number saved on speed-dial one. If you press call, neither of us can pretend Arjun died on that ferry."
CUT TO BLACK.`,
  },
  {
    num: 5,
    title: 'Speed-Dial One',
    description: 'Meera places the call from the burner phone as Vikram’s wedding planners arrive at her estate. First paywall gate episode.',
    duration: 120,
    releaseDate: '2026-10-05',
    openingHook: 'The burner phone rings on speaker just as Vikram knocks on Meera’s dressing room door.',
    mainConflict: 'Meera must keep Arjun on the line without alerting Vikram on the other side of the door.',
    emotionalTurningPoint: 'Arjun whispers the exact song he hummed before the ferry sailed.',
    reveal: 'Arjun is already in Chennai and has an inside mole at the wedding venue.',
    cliffhanger: 'Vikram opens the unlocked door and sees the glowing burner screen on the vanity.',
    endingType: 'High-Stakes Paywall Cliffhanger',
    views: 66000,
    uniqueViewers: 60200,
    avgWatch: 96,
    completionRate: 74.8,
    rewatchRate: 15.1,
    continuationRate: 82.4,
    paywallViews: 44800,
    paidConversions: 4390,
    revenue: 8736.1,
    // Pattern: Strong completion and continuation + high paywall conversion!
    ret: [100, 94.6, 89.2, 84.1, 78.9, 74.8],
  },
  {
    num: 6,
    title: 'Glass Veranda',
    description: 'Vikram tests Meera’s loyalty over a tense family dinner while secretly tracking the burner SIM.',
    duration: 124,
    releaseDate: '2026-10-06',
    openingHook: 'Vikram picks up the burner phone — only to find the screen wiped blank by remote reset.',
    mainConflict: 'Psychological cat-and-mouse across a candlelit dinner table with both families watching.',
    emotionalTurningPoint: 'Meera realizes her younger sister Ananya is wearing a locket from Vikram’s dockyard office.',
    reveal: 'Ananya accidentally passed Meera’s schedule to Vikram’s security head.',
    cliffhanger: 'A waiter slides a folded harbor map under Meera’s saucer with a time: 01:00 AM.',
    endingType: 'Covert Message Cliffhanger',
    views: 64200,
    uniqueViewers: 58900,
    avgWatch: 88,
    completionRate: 68.5,
    rewatchRate: 10.6,
    continuationRate: 76.9,
    paywallViews: 39200,
    paidConversions: 3214,
    revenue: 6395.86,
    ret: [100, 92.1, 84.5, 77.9, 72.4, 68.5],
  },
  {
    num: 7,
    title: 'Dockyard Gate Two',
    description: 'Meera sneaks into the rain-slicked container yard at 1 AM and finally comes face to face with Arjun.',
    duration: 128,
    releaseDate: '2026-10-07',
    openingHook: 'Floodlights sweep the container aisles as Meera ducks beneath a steel crane.',
    mainConflict: 'Reunion collides with betrayal: Meera demands to know why Arjun stayed silent for three years.',
    emotionalTurningPoint: 'Arjun shows the scar from the night Vikram’s men threw him overboard.',
    reveal: 'Arjun stayed hidden to gather witness affidavits from three surviving crewmen.',
    cliffhanger: 'Container doors slam shut around them — Vikram’s floodlights ignite from above.',
    endingType: 'Trap Cliffhanger',
    views: 62800,
    uniqueViewers: 57400,
    avgWatch: 97,
    completionRate: 73.1,
    rewatchRate: 13.8,
    continuationRate: 83.2,
    paywallViews: 36900,
    paidConversions: 3432,
    revenue: 6829.68,
    ret: [100, 94.0, 88.1, 82.4, 77.5, 73.1],
  },
  {
    num: 8,
    title: 'Crossfire in Steel',
    description: 'Arjun and Meera escape the locked container yard with help from an unexpected dock supervisor.',
    duration: 122,
    releaseDate: '2026-10-08',
    openingHook: 'Arjun pries open a rusted drainage grate as footsteps echo on top of the container roof.',
    mainConflict: 'Outrunning Vikram’s security without losing the waterproof drive containing the witness recordings.',
    emotionalTurningPoint: 'Meera risks capture to pull Arjun over the seawall.',
    reveal: 'The dock supervisor who cuts the floodlight breaker is Detective Ramesh’s brother-in-law.',
    cliffhanger: 'They reach the boat ramp just as Karthik texts that Vikram has taken Meera’s father to the registry early.',
    endingType: 'Ticking Clock Cliffhanger',
    views: 61000,
    uniqueViewers: 55800,
    avgWatch: 93,
    completionRate: 71.8,
    rewatchRate: 12.1,
    continuationRate: 80.5,
    paywallViews: 34500,
    paidConversions: 2967,
    revenue: 5904.33,
    ret: [100, 93.4, 87.2, 81.0, 76.2, 71.8],
  },
  {
    num: 9,
    title: 'Before the Registry',
    description: 'Meera and Arjun debate strategy in a safe house before heading to the registrar; a long mid-episode dialogue stalls momentum and the ending resolves quietly.',
    duration: 130,
    releaseDate: '2026-10-09',
    openingHook: 'Strong opening: Meera slams the wet hard drive onto the safe-house table, furious at Vikram’s threat.',
    mainConflict: 'Delayed escalation: 55 seconds of repetitive legal strategy dialogue slows the middle act before action resumes.',
    emotionalTurningPoint: 'Meera and Arjun argue over whether to protect her father’s reputation or expose everything.',
    reveal: 'The witness video needs a notary timestamp to hold in court.',
    cliffhanger: 'Weak ending: They quietly agree to drive to the registrar in the morning and walk toward the hallway.',
    endingType: 'Soft Transition',
    views: 57000,
    uniqueViewers: 51900,
    avgWatch: 66,
    completionRate: 41.2,
    rewatchRate: 4.8,
    continuationRate: 54.6,
    paywallViews: 31800,
    paidConversions: 1240,
    revenue: 2467.6,
    // Pattern: Strong opening, sharp middle drop & weak ending (low completion + paywall bottleneck!)
    ret: [100, 91.4, 79.2, 57.6, 47.8, 41.2],
    scriptText: `TITLE: THE LAST PROMISE — EPISODE 09: BEFORE THE REGISTRY
FORMAT: Vertical Microdrama (9:16) | Runtime: 2:10 | Language: Tamil (English Production Script)

[00:00] INT. SAFE HOUSE KITCHEN — PRE-DAWN
MEERA slams the waterproof drive onto the metal table, rainwater dripping from her coat.
MEERA: "He moved the registry to seven in the morning, Arjun. My father is already in his car!"
ARJUN grabs his jacket. For a beat, urgency crackles.

[00:18] INT. SAFE HOUSE LIVING ROOM — CONTINUOUS
Arjun pauses and sits down on the sofa. He opens a laptop slowly.
ARJUN: "Before we rush in, we should review section fourteen of the maritime indemnity clause."
MEERA sits opposite him.
MEERA: "I read the summary last night. Isn't the notary stamp enough?"
ARJUN: "Not if Vikram files a counter-injunction under commercial arbitration. First we would have to submit Annex B, then wait for the deputy registrar to verify the dockyard seal, and then explain why the 2023 manifest listed three separate brokers."
MEERA: "What about the second broker in Tuticorin? My uncle mentioned him once during Diwali."
ARJUN: "Right, that adds another compliance step. Let me read the dates from the spreadsheet."
He scrolls slowly through pages of text for twenty seconds while explaining shipping tariffs and port insurance deductibles.

[01:28] INT. SAFE HOUSE LIVING ROOM — LATER
Meera rubs her forehead, looking tired.
MEERA: "If we publish everything, my father loses his name. If we wait, I lose the mill."
ARJUN: "We have to be careful, Meera. Courts care about procedure."

[01:52] INT. SAFE HOUSE HALLWAY — DAWN
Soft daylight filters through the curtain. Arjun closes the laptop and places it neatly in his backpack.
ARJUN: "Get ten minutes of rest. We'll leave at six-thirty and see who is at the gate."
Meera nods slowly and walks down the hallway toward the window.
FADE OUT.`,
  },
  {
    num: 10,
    title: 'Seven O’Clock Seal',
    description: 'Meera walks into the marriage registry in bridal silk, secretly wired to broadcast Vikram’s confession.',
    duration: 120,
    releaseDate: '2026-10-10',
    openingHook: 'Close-up on Meera clipping a miniature lapel mic inside her jasmine garland as the registry doors swing open.',
    mainConflict: 'Vikram demands her signature before releasing her father’s promissory note.',
    emotionalTurningPoint: 'Vikram boasts openly that Arjun will never surface again.',
    reveal: 'Meera’s mic is patched directly into the press van parked outside the courthouse.',
    cliffhanger: 'Vikram’s bodyguard notices the tiny red LED reflecting in the marble pillar.',
    endingType: 'Caught-in-the-Act Cliffhanger',
    views: 52400,
    uniqueViewers: 48200,
    avgWatch: 94,
    completionRate: 72.6,
    rewatchRate: 13.4,
    continuationRate: 86.1,
    paywallViews: 29400,
    paidConversions: 2793,
    revenue: 5558.07,
    ret: [100, 94.8, 89.1, 83.2, 77.8, 72.6],
  },
  {
    num: 11,
    title: 'The Witness Chair',
    description: 'Arjun enters the packed registrar courtyard alongside the three surviving ferry crewmen as police seal the gates.',
    duration: 126,
    releaseDate: '2026-10-11',
    openingHook: 'The bodyguard lunges for Meera’s garland just as the courtyard doors slam open to Arjun’s voice.',
    mainConflict: 'Vikram attempts to frame Meera’s father in front of the press to force a retreat.',
    emotionalTurningPoint: 'Meera’s father steps forward and hands over the original unredacted audit ledger himself.',
    reveal: 'Detective Ramesh plays the live audio recording of Vikram’s threat over the courtyard speakers.',
    cliffhanger: 'Vikram grabs the brass token from the registrar desk and whispers one last secret about who really ordered the ferry fire.',
    endingType: 'Final Twist Cliffhanger',
    views: 50800,
    uniqueViewers: 47100,
    avgWatch: 101,
    completionRate: 77.9,
    rewatchRate: 16.5,
    continuationRate: 91.2,
    paywallViews: 28600,
    paidConversions: 3203,
    revenue: 6373.97,
    ret: [100, 96.1, 91.4, 86.8, 82.0, 77.9],
  },
  {
    num: 12,
    title: 'The Last Promise',
    description: 'Season finale: the harbor lights illuminate Napier Bridge as Meera and Arjun uncover the silent partner behind Vikram.',
    duration: 135,
    releaseDate: '2026-10-12',
    openingHook: 'Handcuffed Vikram laughs as police escort him out, looking straight at Meera’s sister Ananya.',
    mainConflict: 'Meera must confront the truth about who funded the ferry cover-up from inside her own circle.',
    emotionalTurningPoint: 'Meera and Arjun finally reunite at Pillar Four on Napier Bridge, returning the brass token.',
    reveal: 'A final encrypted transfer traces back to an offshore shell owned by Vikram’s estranged mother.',
    cliffhanger: 'Season 2 hook: Meera’s phone buzzes with a photo of the brass token’s twin stamped "2027".',
    endingType: 'Season Finale Hook',
    views: 49200,
    uniqueViewers: 45900,
    avgWatch: 112,
    completionRate: 81.4,
    rewatchRate: 19.2,
    continuationRate: null,
    paywallViews: 27900,
    paidConversions: 3543,
    revenue: 7050.57,
    ret: [100, 96.8, 92.6, 88.9, 84.7, 81.4],
  },
];

const SECONDARY_SERIES_SEEDS = [
  {
    title: 'Midnight Verdict',
    description: 'A junior defense attorney has 90 seconds per episode to expose tampered evidence in a high-profile corporate trial.',
    genre: 'Legal suspense',
    language: 'English',
    format: 'Vertical microdrama',
    plannedEpisodes: 8,
    releaseDate: '2026-11-01',
    targetAudience: '22-40 Urban Professionals',
    platform: 'Vertical OTT App',
    coverImage: '/src/assets/images/cover_neon_verdict_1796765978271.jpg',
    status: 'Active',
    episodes: [
      {
        num: 1,
        title: 'Exhibit Zero',
        views: 74000,
        uniqueViewers: 66200,
        avgWatch: 89,
        duration: 115,
        completionRate: 73.4,
        continuationRate: 81.0,
        paywallViews: null,
        paidConversions: null,
        revenue: null,
        ret: [100, 94.0, 87.5, 81.2, 76.9, 73.4] as [number, number, number, number, number, number],
      },
      {
        num: 2,
        title: 'Sealed Affidavit',
        views: 61500,
        uniqueViewers: 55100,
        avgWatch: 81,
        duration: 118,
        completionRate: 66.2,
        continuationRate: 74.8,
        paywallViews: null,
        paidConversions: null,
        revenue: null,
        ret: [100, 91.2, 83.4, 75.1, 70.3, 66.2] as [number, number, number, number, number, number],
      },
      {
        num: 3,
        title: 'Cross Examination',
        views: 53000,
        uniqueViewers: 48400,
        avgWatch: 70,
        duration: 120,
        completionRate: 54.5,
        continuationRate: 64.2,
        paywallViews: 26400,
        paidConversions: 2112,
        revenue: 4202.88,
        ret: [100, 86.0, 74.5, 63.8, 58.1, 54.5] as [number, number, number, number, number, number],
      },
      {
        num: 4,
        title: 'Chambers at Dusk',
        views: 47800,
        uniqueViewers: 43200,
        avgWatch: 88,
        duration: 116,
        completionRate: 71.0,
        continuationRate: 79.5,
        paywallViews: 24100,
        paidConversions: 2362,
        revenue: 4700.38,
        ret: [100, 93.1, 86.2, 79.8, 74.5, 71.0] as [number, number, number, number, number, number],
      },
    ],
  },
  {
    title: 'The Monsoon Heir',
    description: 'When a Chettinad spice patriarch vanishes before signing his will, four cousins compete over a single rainy weekend.',
    genre: 'Family mystery',
    language: 'Hindi',
    format: 'Vertical microdrama',
    plannedEpisodes: 10,
    releaseDate: '2026-11-18',
    targetAudience: '18-38 Regional Drama Viewers',
    platform: 'Short-Form Streaming Network',
    coverImage: '/src/assets/images/cover_monsoon_heir_1796765978747.jpg',
    status: 'In Production',
    episodes: [
      {
        num: 1,
        title: 'The Courtyard Will',
        views: 63200,
        uniqueViewers: 56900,
        avgWatch: 86,
        duration: 122,
        completionRate: 69.8,
        continuationRate: 78.4,
        paywallViews: null,
        paidConversions: null,
        revenue: null,
        ret: [100, 92.4, 85.1, 78.6, 73.2, 69.8] as [number, number, number, number, number, number],
      },
      {
        num: 2,
        title: 'Keys to the Vault',
        views: 54100,
        uniqueViewers: 49300,
        avgWatch: 79,
        duration: 120,
        completionRate: 63.4,
        continuationRate: 71.6,
        paywallViews: 22800,
        paidConversions: 1846,
        revenue: 3673.54,
        ret: [100, 90.2, 81.5, 72.4, 67.1, 63.4] as [number, number, number, number, number, number],
      },
    ],
  },
];

let seedPromise: Promise<{ workspaceId: number; demoUserId: number }> | null = null;

export async function ensureDemoWorkspaceSeeded(): Promise<{
  workspaceId: number;
  demoUserId: number;
}> {
  if (!seedPromise) {
    seedPromise = runDemoSeed().catch((err) => {
      seedPromise = null;
      throw err;
    });
  }
  return seedPromise;
}

async function runDemoSeed(): Promise<{ workspaceId: number; demoUserId: number }> {
  const existingWs = await db
    .select()
    .from(workspaces)
    .where(eq(workspaces.slug, DEMO_WORKSPACE_SLUG))
    .limit(1);

  const existingDemoUser = await db
    .select()
    .from(users)
    .where(eq(users.email, DEMO_USER_EMAIL))
    .limit(1);

  if (existingWs.length > 0 && existingDemoUser.length > 0) {
    return { workspaceId: existingWs[0].id, demoUserId: existingDemoUser[0].id };
  }

  // Create demo studio users
  let demoUser = existingDemoUser[0];
  if (!demoUser) {
    const [inserted] = await db
      .insert(users)
      .values({
        uid: 'demo-northstar-owner',
        email: DEMO_USER_EMAIL,
        name: 'Kavya Natarajan',
        passwordHash: hashPassword('StoryPulseDemo#2026'),
        avatarUrl: '/src/assets/images/avatar_studio_director_1796765979100.jpg',
        onboardingCompleted: true,
      })
      .onConflictDoNothing()
      .returning();
    demoUser =
      inserted ||
      (await db.select().from(users).where(eq(users.email, DEMO_USER_EMAIL)).limit(1))[0];
  }

  // Secondary team members for demo workspace
  const teamSeeds = [
    {
      uid: 'demo-northstar-analyst',
      email: 'rohan.mehta@northstarentertainment.studio',
      name: 'Rohan Mehta',
      role: 'Analyst',
    },
    {
      uid: 'demo-northstar-writer',
      email: 'divya.krishnan@northstarentertainment.studio',
      name: 'Divya Krishnan',
      role: 'Writer',
    },
    {
      uid: 'demo-northstar-admin',
      email: 'arvind.subramanian@northstarentertainment.studio',
      name: 'Arvind Subramanian',
      role: 'Admin',
    },
  ];

  // Create demo workspace
  let workspace = existingWs[0];
  if (!workspace) {
    const [ws] = await db
      .insert(workspaces)
      .values({
        name: 'NorthStar Entertainment (Demo)',
        slug: DEMO_WORKSPACE_SLUG,
        studioType: 'Microdrama Production Studio',
        country: 'India',
        primaryLanguage: 'Tamil',
        seriesCountEstimate: '6-15',
        teamSize: '21-50',
        mainObjective: 'Identify episode drop-offs and optimize cliffhanger conversion',
        isDemo: true,
        retentionStrongThreshold: 68,
        retentionWeakThreshold: 50,
      })
      .returning();
    workspace = ws;
  }

  // Subscription
  await db
    .insert(subscriptions)
    .values({
      workspaceId: workspace.id,
      planName: 'Studio Enterprise (Demo)',
      billingCycle: 'Annual',
      seatLimit: 25,
      aiAnalysesMonthlyLimit: 500,
      aiAnalysesUsed: 28,
      status: 'Active',
      renewalDate: '2027-10-01',
    })
    .onConflictDoNothing();

  // Add owner & team members
  await db
    .insert(workspaceMembers)
    .values({
      workspaceId: workspace.id,
      userId: demoUser.id,
      role: 'Owner',
      status: 'active',
    })
    .onConflictDoNothing();

  for (const member of teamSeeds) {
    const existingM = await db.select().from(users).where(eq(users.email, member.email)).limit(1);
    let mUser = existingM[0];
    if (!mUser) {
      const [createdM] = await db
        .insert(users)
        .values({
          uid: member.uid,
          email: member.email,
          name: member.name,
          onboardingCompleted: true,
        })
        .onConflictDoNothing()
        .returning();
      mUser =
        createdM || (await db.select().from(users).where(eq(users.email, member.email)).limit(1))[0];
    }
    if (mUser) {
      await db
        .insert(workspaceMembers)
        .values({
          workspaceId: workspace.id,
          userId: mUser.id,
          role: member.role,
          status: 'active',
          invitedByUserId: demoUser.id,
        })
        .onConflictDoNothing();
    }
  }

  // Flagship Demo Series: "The Last Promise"
  const [lastPromise] = await db
    .insert(series)
    .values({
      workspaceId: workspace.id,
      title: 'The Last Promise',
      description:
        'Three years after a fatal harbor ferry tragedy, an anonymous midnight voice note forces Meera to question her upcoming wedding and uncover a shipyard conspiracy.',
      genre: 'Romantic thriller',
      language: 'Tamil',
      format: 'Vertical microdrama',
      plannedEpisodes: 12,
      releaseDate: '2026-10-01',
      targetAudience: '18-34 Mobile Vertical Drama Viewers',
      platform: 'NorthStar Reels & Partner OTT',
      coverImage: '/src/assets/images/cover_last_promise_1796765976958.jpg',
      status: 'Active',
      isDemoData: true,
    })
    .returning();

  const [demoImport] = await db
    .insert(analyticsImports)
    .values({
      workspaceId: workspace.id,
      seriesId: lastPromise.id,
      fileName: 'northstar_the_last_promise_demo_metrics.csv',
      rowCount: 12,
      validRows: 12,
      errorRows: 0,
      status: 'completed',
      isDemoData: true,
      uploadedByUserId: demoUser.id,
    })
    .returning();

  const episodeMap = new Map<number, number>();
  const scriptMap = new Map<number, number>();

  for (const ep of LAST_PROMISE_EPISODES) {
    const [createdEp] = await db
      .insert(episodes)
      .values({
        workspaceId: workspace.id,
        seriesId: lastPromise.id,
        episodeNumber: ep.num,
        title: ep.title,
        description: ep.description,
        durationSeconds: ep.duration,
        releaseDate: ep.releaseDate,
        openingHook: ep.openingHook,
        mainConflict: ep.mainConflict,
        emotionalTurningPoint: ep.emotionalTurningPoint,
        reveal: ep.reveal,
        cliffhanger: ep.cliffhanger,
        endingType: ep.endingType,
      })
      .returning();

    episodeMap.set(ep.num, createdEp.id);

    const [createdAnalytics] = await db
      .insert(episodeAnalytics)
      .values({
        workspaceId: workspace.id,
        seriesId: lastPromise.id,
        episodeId: createdEp.id,
        importId: demoImport.id,
        date: ep.releaseDate,
        views: ep.views,
        uniqueViewers: ep.uniqueViewers,
        averageWatchDurationSeconds: ep.avgWatch,
        episodeDurationSeconds: ep.duration,
        completionRate: ep.completionRate,
        rewatchRate: ep.rewatchRate,
        nextEpisodeContinuationRate: ep.continuationRate,
        paywallViews: ep.paywallViews,
        paidConversions: ep.paidConversions,
        revenue: ep.revenue,
        isDemoData: true,
      })
      .returning();

    const pointDefs = [
      { label: '0s', pos: 0, ts: 0, val: ep.ret[0], order: 0 },
      { label: '10s', pos: 8, ts: 10, val: ep.ret[1], order: 1 },
      { label: '25%', pos: 25, ts: Math.round(ep.duration * 0.25), val: ep.ret[2], order: 2 },
      { label: '50%', pos: 50, ts: Math.round(ep.duration * 0.5), val: ep.ret[3], order: 3 },
      { label: '75%', pos: 75, ts: Math.round(ep.duration * 0.75), val: ep.ret[4], order: 4 },
      { label: '100%', pos: 100, ts: ep.duration, val: ep.ret[5], order: 5 },
    ];

    await db.insert(retentionPoints).values(
      pointDefs.map((p) => ({
        workspaceId: workspace.id,
        episodeAnalyticsId: createdAnalytics.id,
        episodeId: createdEp.id,
        label: p.label,
        positionPercent: p.pos,
        timestampSeconds: p.ts,
        retentionPercent: p.val,
        sortOrder: p.order,
      }))
    );

    if (ep.scriptText) {
      const [createdScript] = await db
        .insert(scripts)
        .values({
          workspaceId: workspace.id,
          episodeId: createdEp.id,
          scriptTitle: `${ep.title} — Production Draft`,
          versionNumber: 1,
          versionLabel: 'v1 — Original Draft',
          estimatedDurationSeconds: ep.duration,
          fileName: `the_last_promise_ep0${ep.num}.txt`,
          fileType: 'txt',
          fileSizeBytes: Buffer.byteLength(ep.scriptText, 'utf8'),
          extractedText: ep.scriptText,
          wordCount: ep.scriptText.split(/\s+/).filter(Boolean).length,
          validationStatus: 'valid',
          isActive: true,
          uploadedByUserId: demoUser.id,
        })
        .returning();
      scriptMap.set(ep.num, createdScript.id);
    }
  }

  // Pre-seed editorial AI Script Analyses for Ep 01, Ep 04, and Ep 09 so Story AI is immediately rich
  const ep1Id = episodeMap.get(1)!;
  const ep4Id = episodeMap.get(4)!;
  const ep9Id = episodeMap.get(9)!;

  await db.insert(aiScriptAnalyses).values([
    {
      workspaceId: workspace.id,
      episodeId: ep1Id,
      scriptId: scriptMap.get(1) ?? null,
      scriptVersionNumber: 1,
      modelName: 'gemini-4-hydrogen',
      rubricVersion: 'v2.0',
      overallScore: 88.6,
      isDemoData: true,
      episodeSummary:
        'Meera receives an impossible voice note from Arjun three years after his presumed death, discovers it originated at her fiancé Vikram’s shipyard, and is intercepted on Napier Bridge by Arjun’s brother.',
      openingHook: {
        score: 91,
        observation: 'Immediate mystery and stakes established within the opening four seconds through audio-visual contrast.',
        evidence: '[00:00] VOICE NOTE (ARJUN): "Meera, if you still keep the brass token, do not sign Vikram\'s registry tomorrow. Meet me at Pillar Four."',
      },
      conflict: {
        score: 86,
        observation: 'Clear dual conflict pitting Meera’s planned marriage against the sudden possibility that Vikram hid Arjun’s survival.',
        evidence: 'Flashback at [00:18] contrasts Vikram saying "Tomorrow our families merge" against metadata showing Ennore Dockyard Gate 2.',
      },
      emotionalEngagement: {
        score: 88,
        observation: 'Tangible physical token anchors grief and disbelief without over-explaining backstory.',
        evidence: '[00:45] Meera finds the tarnished brass railway token on the wet railing and whispers "Arjun... you were never on that boat."',
      },
      pacing: {
        score: 89,
        observation: 'Tight beat progression every 20–30 seconds suited to vertical mobile viewing.',
        evidence: 'Transitions cleanly from bridge opening (00:00) to banquet flashback (00:18), token discovery (00:45), metadata reveal (01:15), and sedan arrival (01:42).',
      },
      characterDevelopment: {
        score: 86,
        observation: 'Meera acts decisively under shock, moving from passive fiancé to active investigator within two minutes.',
        evidence: '[01:15] Instead of calling Vikram for reassurance, Meera checks the voice-note GPS metadata herself on the bridge.',
      },
      dialogueQuality: {
        score: 88,
        observation: 'Lean, subtext-heavy lines with zero wasted exposition; every sentence advances stakes.',
        evidence: '[01:42] KARTHIK: "Get in now, Meera. Vikram knows you listened to the message."',
      },
      cliffhanger: {
        score: 92,
        observation: 'High-urgency external threat forces an immediate decision at the cut to black.',
        evidence: '[01:42] KARTHIK: "Get in now, Meera. Vikram knows you listened to the message."',
      },
      episodeStructure: {
        opening: 'Rain-soaked bridge and voice note from presumed-dead Arjun.',
        setup: 'Brief flashback to Meera’s engagement banquet with Vikram.',
        conflict: 'Discovery of the brass railway token proves Arjun was at Pillar Four.',
        escalation: 'Phone metadata ties the voice recording to Vikram’s Ennore Dockyard.',
        reveal: 'Vikram’s empire is directly connected to Arjun’s disappearance.',
        cliffhanger: 'Bruised Karthik pulls up warning that Vikram already knows she listened.',
      },
      strengths: [
        'Hooks viewers in under 5 seconds with an unresolved auditory question.',
        'Uses visual props (brass token, audio metadata screen) legible on vertical mobile screens.',
        'Ends on immediate physical danger rather than passive reflection.',
      ],
      weaknesses: [
        'Brief transition from banquet flashback back to the bridge could use a sharper sound bridge.',
      ],
      suggestedExperiments: [
        'Test starting with a 1.5-second close-up of the audio metadata alert before the bridge wide shot.',
      ],
      createdByUserId: demoUser.id,
    },
    {
      workspaceId: workspace.id,
      episodeId: ep4Id,
      scriptId: scriptMap.get(4) ?? null,
      scriptVersionNumber: 1,
      modelName: 'gemini-4-hydrogen',
      rubricVersion: 'v2.0',
      overallScore: 73.1,
      isDemoData: true,
      episodeSummary:
        'After a slow archive-room opening, Meera confronts Detective Ramesh about the closed ferry inquiry and learns her father signed the transfer while Arjun was photographed alive in Kochi.',
      openingHook: {
        score: 42,
        observation: 'Opening spends 26 seconds on routine coffee pouring and clerical filing before the protagonist or central tension enters.',
        evidence: '[00:00] Ramesh pours filter coffee, wipes his glasses, and tells the clerk "Leave them on the lower rack. Audit team won\'t check until Friday."',
      },
      conflict: {
        score: 84,
        observation: 'Once Meera enters at [00:26], the confrontation escalates sharply with a personal reversal implicating her father.',
        evidence: '[00:44] RAMESH: "Because the twelfth day would have sent your father to Puzhal prison, Meera."',
      },
      emotionalEngagement: {
        score: 83,
        observation: 'The Kochi clinic photo delivers genuine heartbreak and betrayal.',
        evidence: '[01:20] MEERA (eyes filling): "He knew I was looking for him... and he never called."',
      },
      pacing: {
        score: 58,
        observation: 'Front-loaded exposition slows the first quarter; middle and final act tighten considerably.',
        evidence: 'Zero active dramatic question until [00:26], followed by strong sequential beats at [00:44], [01:20], and [01:54].',
      },
      characterDevelopment: {
        score: 81,
        observation: 'Ramesh shifts from weary bureaucrat to reluctant protector while Meera’s trust in her father fractures on screen.',
        evidence: '[01:54] Ramesh locks the archive door himself to give Meera the burner phone, reversing his earlier institutional defensiveness.',
      },
      dialogueQuality: {
        score: 79,
        observation: 'Opening clerk small talk feels filler-heavy, but the confrontation dialogue hits with crisp emotional economy.',
        evidence: '[00:44] RAMESH: "Because the twelfth day would have sent your father to Puzhal prison, Meera."',
      },
      cliffhanger: {
        score: 85,
        observation: 'Clean irreversible choice posed through the burner phone.',
        evidence: '[01:54] RAMESH: "If you press call, neither of us can pretend Arjun died on that ferry."',
      },
      episodeStructure: {
        opening: 'Slow procedural archive room coffee and filing routine.',
        setup: 'Meera bursts in holding the burned ferry ticket.',
        conflict: 'Ramesh reveals why he closed the inquiry in eleven days.',
        escalation: 'Meera learns her father signed Vikram’s transfer voluntarily.',
        reveal: 'Telephoto evidence shows Arjun alive at a Kochi clinic six months ago.',
        cliffhanger: 'Ramesh locks the door and slides a burner phone with speed-dial one.',
      },
      strengths: [
        'Mid-episode reversal about Meera’s father dramatically raises personal stakes.',
        'Burner phone ending creates strong curiosity leading directly into Episode 05.',
      ],
      weaknesses: [
        'First 25 seconds lack urgency, protagonist presence, or an active question.',
        'Clerk exchange about 2022 traffic logs adds no narrative tension.',
      ],
      suggestedExperiments: [
        'Cut the 00:00–00:25 filing intro and open cold on Meera slamming the burned ferry ticket onto Ramesh’s desk.',
        'Test opening with a 3-second flash-forward of the Kochi photograph before cutting to the precinct door.',
      ],
      createdByUserId: demoUser.id,
    },
    {
      workspaceId: workspace.id,
      episodeId: ep9Id,
      scriptId: scriptMap.get(9) ?? null,
      scriptVersionNumber: 1,
      modelName: 'gemini-4-hydrogen',
      rubricVersion: 'v2.0',
      overallScore: 50.6,
      isDemoData: true,
      episodeSummary:
        'After an urgent opening about Vikram moving the wedding registry forward, Meera and Arjun spend most of the episode discussing maritime compliance procedure before ending quietly in a hallway.',
      openingHook: {
        score: 82,
        observation: 'Opens with immediate physical urgency and a ticking-clock threat involving Meera’s father.',
        evidence: '[00:00] MEERA slams the waterproof drive onto the table: "He moved the registry to seven in the morning, Arjun. My father is already in his car!"',
      },
      conflict: {
        score: 48,
        observation: 'Initial ticking-clock tension dissipates into technical legal exposition rather than escalating emotional or physical stakes.',
        evidence: '[00:18] ARJUN: "Before we rush in, we should review section fourteen of the maritime indemnity clause... submit Annex B, then wait for the deputy registrar."',
      },
      emotionalEngagement: {
        score: 52,
        observation: 'Emotional dilemma regarding Meera’s father surfaces briefly at [01:28] but is muted by procedural talk.',
        evidence: '[01:28] MEERA: "If we publish everything, my father loses his name."',
      },
      pacing: {
        score: 39,
        observation: 'Severe mid-episode drag: nearly a full minute of static seated dialogue scrolling through spreadsheets.',
        evidence: '[00:18–01:28] Arjun scrolls through shipping tariffs and insurance deductibles on a sofa.',
      },
      characterDevelopment: {
        score: 56,
        observation: 'Meera’s moral conflict over protecting her father is authentic, but Arjun behaves passively despite the imminent 7 AM deadline.',
        evidence: '[01:28] MEERA: "If we publish everything, my father loses his name." vs. Arjun deferring action to morning.',
      },
      dialogueQuality: {
        score: 43,
        observation: 'Dense legal and shipping terminology reads like an administrative brief rather than high-stakes vertical drama dialogue.',
        evidence: '[00:18] ARJUN: "...review section fourteen of the maritime indemnity clause... submit Annex B, then wait for the deputy registrar."',
      },
      cliffhanger: {
        score: 34,
        observation: 'Passive fade-out resolves tension instead of creating an urgent reason to unlock Episode 10.',
        evidence: '[01:52] ARJUN: "Get ten minutes of rest. We\'ll leave at six-thirty and see who is at the gate." FADE OUT.',
      },
      episodeStructure: {
        opening: 'Meera slams the waterproof drive down with a 7 AM deadline.',
        setup: 'Arjun sits on the sofa and opens a laptop.',
        conflict: 'Extended discussion of maritime clauses, Annex B, and Tuticorin brokers.',
        escalation: 'Brief weary exchange over her father’s reputation.',
        reveal: 'Notary timestamp requirement mentioned abstractly.',
        cliffhanger: 'Quiet agreement to rest for ten minutes and leave at 6:30 AM.',
      },
      strengths: [
        'Opening 15 seconds establish clear time pressure and physical energy.',
        'Moral dilemma over exposing Meera’s father has high dramatic potential if moved forward.',
      ],
      weaknesses: [
        'Extended legal jargon monologue between 00:18 and 01:28 stalls visual momentum.',
        'Ending lacks an unresolved threat, reveal, or emotional rupture to drive continuation.',
      ],
      suggestedExperiments: [
        'Trim the 55-second maritime compliance dialogue to 12 seconds and stage it while preparing the hidden mic.',
        'Replace the quiet hallway fade-out with an incoming video call from Vikram showing Meera’s father entering the registry.',
      ],
      createdByUserId: demoUser.id,
    },
  ]);

  // Combined Script + Audience Intelligence insights (explicitly framed as correlations/hypotheses)
  await db.insert(aiInsights).values([
    {
      workspaceId: workspace.id,
      seriesId: lastPromise.id,
      episodeId: ep9Id,
      scriptId: scriptMap.get(9) ?? null,
      scriptVersionNumber: 1,
      dataSource: 'demo',
      datasetLabel: 'Simulated Demo Data',
      insightCategory: 'correlation',
      title: 'Mid-episode legal exposition coincides with steepest audience drop on Episode 09',
      measuredEvidence:
        'Episode 09 retained 91.4% at 10s, then dropped 21.6 percentage points between 25% and 50% (79.2% → 57.6%) and finished at 41.2% completion with 3.9% paywall conversion.',
      scriptEvidence:
        'Script lines [00:18–01:28] shift from urgent confrontation to static seated dialogue reviewing maritime indemnity clauses, Annex B, and shipping spreadsheets.',
      combinedInterpretation:
        'The abrupt slowdown from ticking-clock urgency into seated legal exposition coincides directly with the 25%–50% drop-off window and is worth investigating as a primary contributor to mid-episode viewer exit.',
      confidenceLevel: 'Strong observational support',
      alternativeExplanations: [
        'Mid-season viewer fatigue around Episode 09 or slower edit/camera rhythm during the apartment scene may independently increase drop-off.',
        'Mobile push notification timing or ad-acquired audience mismatch on Episode 09 release day could have lowered mid-episode patience.',
      ],
      dataLimitations: [
        'Observational correlation across a single episode release — requires an Experiment Lab comparison to verify whether trimming exposition improves retention.',
        'Derived from Simulated Demo Data for walkthrough purposes; upload your studio CSV to evaluate real audience behaviour.',
      ],
      suggestedExperiment:
        'Compress the legal exposition to under 15 seconds of active movement and test whether 50% retention and Episode 09 completion rise in a follow-up release.',
      isDemoData: true,
    },
    {
      workspaceId: workspace.id,
      seriesId: lastPromise.id,
      episodeId: ep9Id,
      scriptId: scriptMap.get(9) ?? null,
      scriptVersionNumber: 1,
      dataSource: 'demo',
      datasetLabel: 'Simulated Demo Data',
      insightCategory: 'hypothesis',
      title: 'Soft hallway ending may be associated with Episode 09 continuation and paywall dip',
      measuredEvidence:
        'Next-episode continuation fell from 80.5% (Ep 08) to 54.6% (Ep 09), and paywall conversion dropped to 3.9% compared to 8.6% on Ep 08 and 9.5% on Ep 10.',
      scriptEvidence:
        'Episode 09 ends at [01:52] with Arjun closing his laptop and saying "Get ten minutes of rest. We\'ll leave at six-thirty" before a fade-out.',
      combinedInterpretation:
        'Compared with surrounding episodes that end on active threats or discoveries, Episode 09’s low-tension transition may reduce viewers’ urgency to cross the paywall into Episode 10.',
      confidenceLevel: 'Moderate evidence',
      alternativeExplanations: [
        'Paywall pricing tier, coin bundle depletion after Episode 08, or checkout UI friction could depress Episode 09 conversion independently of the cliffhanger.',
        'Lower mid-episode retention left a smaller high-intent audience reaching the final 15 seconds.',
      ],
      dataLimitations: [
        'Paywall pricing and viewer coin-balance cohorts are not captured in episode-level CSV exports.',
        'Observational correlation only — test an alternate ending in Experiment Lab before attributing conversion changes to the cliffhanger.',
      ],
      suggestedExperiment:
        'Test an alternate final 15 seconds ending on Vikram texting a photo of Meera’s father arriving early at the registry.',
      isDemoData: true,
    },
    {
      workspaceId: workspace.id,
      seriesId: lastPromise.id,
      episodeId: ep4Id,
      scriptId: scriptMap.get(4) ?? null,
      scriptVersionNumber: 1,
      dataSource: 'demo',
      datasetLabel: 'Simulated Demo Data',
      insightCategory: 'correlation',
      title: 'Slow 26-second procedural opening aligns with early exit on Episode 04',
      measuredEvidence:
        'Episode 04 lost 21.6% of viewers in the first 10 seconds (100% → 78.4%) and another 16.3 pp by 25%, yet retained viewers tightly between 25% and 75% (62.1% → 56.9%).',
      scriptEvidence:
        'Script opening [00:00–00:25] focuses on Detective Ramesh pouring coffee and discussing unindexed 2022 traffic logs before Meera enters at [00:26].',
      combinedInterpretation:
        'Because viewers who stayed past the 25% mark remained highly engaged through the Kochi photo reveal, the delayed entry of Meera and the central conflict is a strong candidate hypothesis for the early drop-off.',
      confidenceLevel: 'Strong observational support',
      alternativeExplanations: [
        'Auto-play transition behavior from Episode 03 or thumbnail/title expectations may contribute to 0–10s swipe-aways.',
        'Audio mix, lighting contrast, or opening shot framing in the archive room could reduce initial visual hook independently of dialogue.',
      ],
      dataLimitations: [
        'Retention checkpoints are sampled at 10s and 25% rather than second-by-second playback telemetry.',
        'Observational correlation only — verify with a recut opening test in Experiment Lab.',
      ],
      suggestedExperiment:
        'Recut Episode 04 to start cold on Meera slamming the burned ferry ticket on Ramesh’s desk and measure 10-second and 25% retention delta.',
      isDemoData: true,
    },
  ]);

  // Seed secondary series for multi-series studio feel
  for (const sSeed of SECONDARY_SERIES_SEEDS) {
    const [createdSeries] = await db
      .insert(series)
      .values({
        workspaceId: workspace.id,
        title: sSeed.title,
        description: sSeed.description,
        genre: sSeed.genre,
        language: sSeed.language,
        format: sSeed.format,
        plannedEpisodes: sSeed.plannedEpisodes,
        releaseDate: sSeed.releaseDate,
        targetAudience: sSeed.targetAudience,
        platform: sSeed.platform,
        coverImage: sSeed.coverImage,
        status: sSeed.status,
        isDemoData: true,
      })
      .returning();

    for (const ep of sSeed.episodes) {
      const [createdEp] = await db
        .insert(episodes)
        .values({
          workspaceId: workspace.id,
          seriesId: createdSeries.id,
          episodeNumber: ep.num,
          title: ep.title,
          description: `Episode ${ep.num} of ${sSeed.title}.`,
          durationSeconds: ep.duration,
          releaseDate: sSeed.releaseDate,
          endingType: 'Cliffhanger',
        })
        .returning();

      const [ea] = await db
        .insert(episodeAnalytics)
        .values({
          workspaceId: workspace.id,
          seriesId: createdSeries.id,
          episodeId: createdEp.id,
          date: sSeed.releaseDate,
          views: ep.views,
          uniqueViewers: ep.uniqueViewers,
          averageWatchDurationSeconds: ep.avgWatch,
          episodeDurationSeconds: ep.duration,
          completionRate: ep.completionRate,
          rewatchRate: 9.8,
          nextEpisodeContinuationRate: ep.continuationRate,
          paywallViews: ep.paywallViews,
          paidConversions: ep.paidConversions,
          revenue: ep.revenue,
          isDemoData: true,
        })
        .returning();

      const pts = [
        { label: '0s', pos: 0, ts: 0, val: ep.ret[0], order: 0 },
        { label: '10s', pos: 8, ts: 10, val: ep.ret[1], order: 1 },
        { label: '25%', pos: 25, ts: Math.round(ep.duration * 0.25), val: ep.ret[2], order: 2 },
        { label: '50%', pos: 50, ts: Math.round(ep.duration * 0.5), val: ep.ret[3], order: 3 },
        { label: '75%', pos: 75, ts: Math.round(ep.duration * 0.75), val: ep.ret[4], order: 4 },
        { label: '100%', pos: 100, ts: ep.duration, val: ep.ret[5], order: 5 },
      ];
      await db.insert(retentionPoints).values(
        pts.map((p) => ({
          workspaceId: workspace.id,
          episodeAnalyticsId: ea.id,
          episodeId: createdEp.id,
          label: p.label,
          positionPercent: p.pos,
          timestampSeconds: p.ts,
          retentionPercent: p.val,
          sortOrder: p.order,
        }))
      );
    }
  }

  // Seed Experiments & Results
  const [exp1] = await db
    .insert(experiments)
    .values({
      workspaceId: workspace.id,
      seriesId: lastPromise.id,
      episodeId: ep4Id,
      baselineScriptId: scriptMap.get(4) ?? null,
      revisedScriptId: null,
      name: 'Ep 04 Cold-Open Conflict Recut',
      changeCategory: 'Opening Hook',
      hypothesis:
        'Removing the 25-second archive filing intro and opening immediately on Meera confronting Detective Ramesh may improve 10-second retention and overall completion.',
      expectedOutcome:
        'Lift 10-second retention above 86% and push overall completion past 62% without hurting Ep 05 continuation.',
      originalVersion: 'Archive room coffee + traffic log dialogue (00:00–00:25) before Meera enters.',
      testVersion: 'Cold open on Meera slamming the burned ferry ticket onto Ramesh’s desk at 00:02.',
      primarySuccessMetric: '10-Second Retention (%)',
      secondaryMetrics: ['Completion Rate (%)', 'Next-Episode Continuation Rate (%)'],
      comparisonDesign: 'Before-and-After Observational Comparison',
      isControlledAbTest: false,
      isDemoData: true,
      startDate: '2026-10-15',
      endDate: '2026-10-29',
      status: 'Completed',
      notes: 'Simulated before-and-after cohort comparison; not a randomized controlled trial.',
      createdByUserId: demoUser.id,
    })
    .returning();

  await db.insert(experimentResults).values([
    {
      workspaceId: workspace.id,
      experimentId: exp1.id,
      metricName: '10-Second Retention (%)',
      metricUnit: '%',
      baselineValue: 78.4,
      testValue: 89.6,
      deltaAbsolute: 11.2,
      deltaRelativePercent: 14.29,
      comparisonIntegrityLabel: 'Observational Comparison (Not Randomized A/B)',
      sampleSizeBaseline: 34200,
      sampleSizeTest: 31800,
      notes: 'Observed in post-recut release window (simulated demo data).',
    },
    {
      workspaceId: workspace.id,
      experimentId: exp1.id,
      metricName: 'Completion Rate (%)',
      metricUnit: '%',
      baselineValue: 53.6,
      testValue: 64.1,
      deltaAbsolute: 10.5,
      deltaRelativePercent: 19.59,
      comparisonIntegrityLabel: 'Observational Comparison (Not Randomized A/B)',
      sampleSizeBaseline: 34200,
      sampleSizeTest: 31800,
      notes: 'Observed in post-recut release window (simulated demo data).',
    },
  ]);

  await db.insert(experiments).values([
    {
      workspaceId: workspace.id,
      seriesId: lastPromise.id,
      episodeId: ep9Id,
      baselineScriptId: scriptMap.get(9) ?? null,
      revisedScriptId: null,
      name: 'Ep 09 Dialogue Compression & Registry Cliffhanger',
      changeCategory: 'Dialogue Compression',
      hypothesis:
        'Cutting the 55-second legal compliance monologue and ending on Vikram’s live threat may reduce the 25%–50% drop-off and lift Episode 10 continuation.',
      expectedOutcome:
        'Reduce 25%–50% midpoint drop-off by at least 8 percentage points and raise Episode 10 continuation above 66%.',
      originalVersion: 'Seated maritime indemnity conversation followed by quiet hallway fade-out.',
      testVersion: '12-second walk-and-talk briefing while wiring Meera’s lapel mic, ending on live photo from registry.',
      primarySuccessMetric: 'Next-Episode Continuation Rate (%)',
      secondaryMetrics: ['50% Midpoint Retention (%)', 'Paywall Conversion Rate (%)'],
      comparisonDesign: 'Before-and-After Observational Comparison',
      isControlledAbTest: false,
      isDemoData: true,
      startDate: '2026-11-05',
      endDate: '2026-11-25',
      status: 'Running',
      notes: 'Tracking continuation and paywall unlock conversion across mobile cohorts.',
      createdByUserId: demoUser.id,
    },
    {
      workspaceId: workspace.id,
      seriesId: lastPromise.id,
      episodeId: ep1Id,
      baselineScriptId: scriptMap.get(1) ?? null,
      revisedScriptId: null,
      name: 'Ep 01 Audio Waveform Teaser Hook',
      changeCategory: 'Opening Hook',
      hypothesis:
        'Overlaying the timestamped harbor audio waveform during the opening 3 seconds may increase rewatch and 10s retention.',
      expectedOutcome:
        'Push 10-second retention above 95% and improve rewatch rate on social-acquired viewers.',
      originalVersion: 'Wide rain shot of Napier Bridge before Meera lifts phone.',
      testVersion: 'Tight vertical close-up of incoming unknown voice note waveform at 00:00.',
      primarySuccessMetric: 'Completion Rate (%)',
      secondaryMetrics: ['10-Second Retention (%)', 'Rewatch Rate (%)'],
      comparisonDesign: 'Cohort / Release-Window Comparison',
      isControlledAbTest: false,
      isDemoData: true,
      startDate: '2026-12-01',
      endDate: '2026-12-20',
      status: 'Planned',
      notes: 'Scheduled for Season 1 re-promotion campaign.',
      createdByUserId: demoUser.id,
    },
  ]);

  // Seed Sample Report
  await db.insert(reports).values({
    workspaceId: workspace.id,
    seriesId: lastPromise.id,
    episodeId: null,
    reportType: 'Series Performance Report',
    title: 'The Last Promise — Season 1 Retention & Paywall Review',
    dateRangeLabel: 'Oct 01, 2026 – Oct 12, 2026',
    payload: {
      studioName: 'NorthStar Entertainment (Demo)',
      seriesTitle: 'The Last Promise',
      dataSource: 'Simulated Demo Dataset',
      totalViews: 789500,
      avgCompletionRate: 67.3,
      avgContinuationRate: 77.9,
      totalRevenue: 49309.76,
      keyObservations: [
        'Episode 09 recorded the steepest measured mid-episode drop (-21.6 pp from 25% to 50%) and lowest paywall conversion (3.9%).',
        'Episode 04 lost 21.6% of viewers in the opening 10 seconds before stabilizing tightly across the middle act.',
        'Episode 05, Episode 11, and Episode 12 delivered top completion (74.8%–81.4%) and strong paywall conversion (9.8%–12.7%).',
      ],
    },
    createdByUserId: demoUser.id,
  });

  // Seed Notifications
  await db.insert(notifications).values([
    {
      workspaceId: workspace.id,
      userId: demoUser.id,
      title: 'Sharp drop-off detected on Episode 09',
      message: 'Retention fell 21.6 percentage points between 25% and 50% on "Before the Registry" (Demo Data).',
      category: 'analytics',
      isRead: false,
    },
    {
      workspaceId: workspace.id,
      userId: demoUser.id,
      title: 'Story AI analysis ready for 3 episodes',
      message: 'Editorial script assessments and combined hypotheses are available for Episodes 01, 04, and 09.',
      category: 'ai',
      isRead: false,
    },
    {
      workspaceId: workspace.id,
      userId: demoUser.id,
      title: 'Experiment completed: Ep 04 Cold-Open Recut',
      message: 'Before-and-after observational results logged (+11.2 pp 10-second retention in demo cohort).',
      category: 'experiment',
      isRead: true,
    },
  ]);

  return { workspaceId: workspace.id, demoUserId: demoUser.id };
}
