export type Rgb = number[];
export type Point = [number, number];

export type Path =
  | { rect: [number, number, number, number] }
  | { disc: [number, number, number] }
  | { points: Point[] }
  | { round: [number, number, number, number, number] };

/** A filled area. `amount` is what the area stands for, so a test can measure it. */
export interface Shape {
  path: Path;
  colour: Rgb;
  warm?: boolean;
  ink?: Rgb;
  amount?: number;
}

export type Face = 'display' | 'text';

export interface Arc { x: number; y: number; radius: number; angle: number }

export interface TextMark {
  text: string;
  x: number;
  y: number;
  size: number;
  weight: number;
  face: Face;
  alpha: number;
  align?: CanvasTextAlign;
  arc?: Arc;
  /** Marks with a role are carried over by the next chapter instead of fading out. */
  role?: 'hero' | 'label';
  fading?: boolean;
}

export interface DrawnMark {
  draw: (ctx: Ctx) => void;
  alpha: number;
}

export type Mark = TextMark | DrawnMark;

export type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export interface Safe { top: number; right: number; bottom: number; left: number }

export interface Layout {
  width: number;
  height: number;
  wide: boolean;
  short: boolean;
  unit: number;
  margin: number;
  top: number;
  foot: number;
  bottom: number;
  body: number;
  head: number;
  number: number;
  safe: Safe;
  /** A video or a picture: no buttons, no progress marks. */
  bare: boolean;
}

export interface Lines extends Array<TextMark> { end: number }

export interface WordOptions {
  face?: Face;
  right?: boolean;
  up?: boolean;
  weight?: number;
  role?: TextMark['role'];
}

export interface Type {
  width: (text: string, size: number, weight: number, face?: Face) => number;
  fit: (text: string, size: number, weight: number, room: number, face?: Face) => number;
  cut: (text: string, size: number, weight: number, room: number, face?: Face) => string;
  wrap: (text: string, size: number, weight: number, room: number, face?: Face) => string[];
  words: (text: string, x: number, y: number, size: number, room: number, t: number, options?: WordOptions) => Lines;
  body: (text: string, x: number, y: number, size: number, room: number, t: number, options?: WordOptions) => Lines;
}

export interface StoryMonth { yearMonth: string; name: string; income: number; expense: number }
export interface StoryCategory { name: string; amount: number; count: number | null }
export interface StoryProject { name: string; spent: number; count: number; budget: number | null }
export interface StoryGoal { name: string; saved: number; target: number; reached: boolean; part: number }

export interface Standout {
  index: number;
  name: string;
  amount: number;
  usual: number;
  times: number | null;
  cause: { name: string; amount: number } | null;
}

export interface StoryLabel { name: string[]; facts: string[]; short: string[] }

export interface Story {
  amounts: boolean;
  /** Throws in a story without amounts, so an amount cannot slip into one. */
  money: (value: number) => string;
  count: (value: number) => string;
  year: number;
  inProgress: boolean;
  covers: string | null;
  months: StoryMonth[];
  income: number;
  expense: number;
  kept: number;
  transactions: number;
  categories: StoryCategory[];
  rest: number;
  standout: Standout | null;
  options: number[];
  usual: number;
  highest: number;
  invested: { name: string; amount: number } | null;
  netWorth: { start: number | null; end: number } | null;
  projects: StoryProject[];
  goals: StoryGoal[];
  prior: {
    year: number; income: number; expense: number; months: number[];
    moved: { name: string; from: number; to: number } | null;
  } | null;
  label: StoryLabel | null;
  chapters: string[];
}

/** What the person did, and the state of the controls, for one frame. */
export interface Moment {
  chapter: number;
  t: number;
  /** Seconds since the story started, for the slow drift. */
  drift: number;
  /** The month picked. Null while the question is open, undefined when nobody answered. */
  pick?: number | null;
  near?: number;
  press?: number;
  paused?: boolean;
  muted?: boolean;
  focused?: boolean;
}

export interface Stage {
  story: Story;
  layout: Layout;
  type: Type;
  t: number;
  moment: Moment;
  previous: string | null;
}

export interface Scene {
  shapes: Shape[];
  marks: Mark[];
  inset?: { path: Path; scene: Scene };
  /** Where the buttons of the closing page start. */
  buttons?: Point;
}

export interface Chapter {
  id: string;
  /** The heading of the chapter where the story is read as text. */
  title: string;
  /** One string for each two second bar: which instruments play. */
  bars: string[];
  cut: number;
  effects?: Array<{ sound: string; at: number; length?: number }>;
  continues?: string[];
  cover?: 'pink' | 'rose' | 'teal' | 'deep';
  when: (story: Story) => boolean;
  say: (story: Story) => string[];
  from?: (layout: Layout, story: Story, previous: string) => Point;
  draw: (stage: Stage) => Scene;
}

export interface Layer { shapes: Shape[]; clip?: Path }

export interface Frame {
  layout: Layout;
  layers: Layer[];
  marks: Mark[];
  buttons?: Point;
}

export interface SoundEvent {
  t: number;
  voice: string;
  chord?: string;
  length?: number;
  cut?: number;
  pitch?: number;
  loud?: number;
  step?: number;
}
