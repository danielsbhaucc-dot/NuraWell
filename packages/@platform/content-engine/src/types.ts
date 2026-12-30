/** How a study was done. Decides how strongly we may word a claim that rests on it. */
export type StudyDesign = 'review' | 'trial' | 'official' | 'other';
export type Strength = 'strong' | 'moderate' | 'weak';

export type Source = {
  id: string;
  design: StudyDesign;
  title: string;
  /** Authors of a study, or the organisation behind an official page. */
  by: string;
  year: string;
  journal?: string;
  url: string;
  /** Verbatim text we read (abstract or page text). Quotes are checked against it. */
  text: string;
  /** ISO date on which the text was read. */
  readAt: string;
};

export type Claim = {
  id: string;
  /** The claim in our own words, in the product's language. */
  text: string;
  strength: Strength;
  /** Verbatim quotes that carry the claim. */
  evidence: Array<{ sourceId: string; quote: string }>;
  /** What the claim does for the reader: a reason, a way to do it, a limit, or who should be careful. */
  use?: 'why' | 'how' | 'limits' | 'care';
  /** Who was studied / what stays unknown. Required for anything that is not strong. */
  caveat?: string;
};

export type EvidenceCard = {
  topic: string;
  habitKey: string;
  sources: Source[];
  claims: Claim[];
  /** People who should ask a professional first. */
  askFirst: string[];
  /** Set for a simple lesson: the only sentences about health it may carry, each checked by two models before the lesson is written. */
  facts?: Fact[];
};

/** One approved sentence, and the claim it says. The first is the benefit, the second is about how to do it. */
export type Fact = { claim: string; text: string };

/** A piece of text and the claims it rests on. */
export type Cited = { text: string; claims: string[] };

export type TaskLevel = { label: string; description: string; role: 'minimum' | 'recommended' | 'step' };
export type LessonTask = { title: string; description: string; emoji: string; schedule: 'one_time' | 'daily' | 'weekly'; levels: TaskLevel[] };

export type LessonDraft = {
  title: string;
  description: string;
  minutes: number;
  body: Cited[];
  summary: Cited[];
  quiz: Array<{ question: string; options: string[]; correct: number; explanation: string; claims: string[] }>;
  trueFalse: Array<{ statement: string; isTrue: boolean; explanation: string; claims: string[] }>;
  tasks: LessonTask[];
  habit: { title: string; description: string; emoji: string };
  commitment: { text: string; description: string; emoji: string };
  /** Spoken script for the voice / video step. */
  script: Cited[];
};

export type IssueCode =
  | 'card' | 'structure' | 'uncited' | 'unknown_claim' | 'promise' | 'safety' | 'language' | 'review' | 'quality' | 'audit';
export type Issue = { code: IssueCode; where: string; message: string };

/** One model call. The product maps each role to a model and logs the cost. */
export type Role = 'researcher' | 'writer' | 'grounding' | 'second' | 'clarity' | 'editor' | 'judge' | 'auditor';
export type Ask = (role: Role, prompt: { system: string; user: string }) => Promise<string>;

/** Product rule that returns the name of a violation, or null (NuraWell: nutrition safety). */
export type SafetyRule = (text: string) => string | null;

/** A subject the product decided not to teach, whatever the sources say. It is left out from the search on, so nobody pays to write about it. */
export type Avoid = { /** In the language of the lesson, for the prompts. */ about: string; /** In English, for the library search. */ english: string; /** The reason a text is refused, or null. */ find: SafetyRule; /** Lessons never say why the habit is healthy. The research still has to find a reason, so only habits with evidence are taught, but a lesson says only how to do it. */ benefits?: true };
