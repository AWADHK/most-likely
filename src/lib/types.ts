export type Phase = 'lobby' | 'question' | 'voting' | 'results' | 'final';
export type Mode = 'casual' | 'competitive';
export type Category =
  | 'funny' | 'friendship' | 'personality' | 'daily' | 'school'
  | 'gaming' | 'food' | 'travel' | 'unexpected' | 'hypothetical';
export const CATEGORIES: Category[] = [
  'funny', 'friendship', 'personality', 'daily', 'school', 'gaming', 'food', 'travel', 'unexpected', 'hypothetical',
];
export const ROUND_OPTIONS = [5, 10, 15, 0] as const; // 0 = unlimited
export const VOTE_TIMES = [15, 30, 60] as const;
export const REACTIONS = ['😂', '🔥', '😱', '👏', '💀', '❤️', '🤣', '😏', '🙈', '👀'] as const;

export interface Settings {
  mode: Mode;
  rounds: number;
  vote_time: number;
  anonymous: boolean;
  adult: boolean;
  custom: boolean;
  max_players: number;
  categories: Category[];
}

export interface Player {
  user_id: string;
  name: string;
  avatar: string;
  score: number;
  in_round: boolean;
  voted: boolean;
  connected: boolean;
}

export interface RoomState {
  server_now: string;
  me: string;
  room: {
    id: string;
    code: string;
    owner_id: string;
    phase: Phase;
    round_no: number;
    phase_started_at: string | null;
    phase_ends_at: string | null;
    settings: Settings;
  };
  players: Player[];
}

export interface Bilingual { ar: string; en: string }

export interface RoundInfo {
  round_no: number;
  question: Bilingual;
  custom: boolean;
  author: string | null;
  category: Category | null;
  participating: boolean;
  candidates: string[];
  my_vote: string | null;
  my_predict_tie: boolean;
}

export interface TallyRow {
  user_id: string;
  votes: number;
  is_top: boolean;
  points: number;
  correct: boolean;
  predict_tie: boolean;
  voted: boolean;
  voters: string[] | null; // only with public voting
}

export interface Results {
  round_no: number;
  question: Bilingual;
  custom: boolean;
  author: string | null;
  tie: boolean;
  total_votes: number;
  voters: number;
  public: boolean;
  tally: TallyRow[];
  my_vote: string | null;
}

export interface ChatMessage {
  id: number;
  room_id: string;
  user_id: string;
  name: string;
  avatar: string;
  body: string;
  created_at: string;
}

export interface Reaction {
  id: number;
  room_id: string;
  user_id: string;
  emoji: string;
  created_at: string;
}

export interface Suggestion { id: number; body: string; author: string; mine: boolean; used: boolean }
export interface Suggestions { waiting: number; items: Suggestion[] }

export interface Stats {
  display_name?: string;
  avatar?: string;
  games_played?: number;
  wins?: number;
  rounds_played?: number;
  times_top?: number;
  votes_received?: number;
  votes_cast?: number;
  correct_guesses?: number;
  total_points?: number;
}

export interface HistoryRound {
  n: number;
  q: Bilingual;
  custom: boolean;
  votes: number;
  top: { name: string; avatar: string; votes: number }[];
}

export interface HistoryEntry {
  game_id: string;
  code: string;
  mode: Mode;
  started_at: string;
  ended_at: string;
  rounds_played: number;
  my_score: number;
  my_rank: number;
  my_times_top: number;
  won: boolean;
  players: number;
  scoreboard: { user_id: string; name: string; avatar: string; score: number; rank: number; won: boolean; times_top: number }[];
  rounds: HistoryRound[];
}
