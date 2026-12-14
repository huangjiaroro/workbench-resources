import type { SendMessageInput, SendMessageResult } from '../backend/packages/workbench-protocol/src/index.ts';

export type VoiceMode = 'dictation' | 'call';
export type VoiceInputState = 'starting' | 'negotiated' | 'listening' | 'completed' | 'cancelled' | 'failed';
export type VoiceReply = { id: string; text: string };
export type VoiceInputSnapshot = {
  id: string;
  conversationId: string;
  employeeId: string | null;
  mode: VoiceMode;
  state: VoiceInputState;
  answer: string | null;
  error: string | null;
  replies: VoiceReply[];
  accepted: SendMessageResult[];
};
export type VoiceCreate = {
  id: string;
  conversationId: string;
  mode: VoiceMode;
  offer: string;
  employeeId?: string;
  execution?: SendMessageInput['execution'];
};
export const voiceInputActive = (state: VoiceInputState) =>
  state === 'starting' || state === 'negotiated' || state === 'listening';
export const VOICE_DICTATION_SECONDS = 60;
export const VOICE_TRANSPORT_INSTRUCTIONS =
  'You are a voice interface for a Workbench employee, whose memory and reasoning are available only through client delegation. Delegate EVERY user utterance to the client, including questions, greetings, statements and requests about previous conversations. Never answer from your own knowledge or say that you lack context. Stay silent while waiting. When the client returns speakable text, read that employee reply in its original language without adding facts, promises, questions or commentary.';

/** A recording replaces only the selection captured before it started. */
export class VoiceDraft {
  readonly original: string;
  readonly start: number;
  readonly end: number;
  constructor(text: string, start: number, end: number) {
    this.original = text;
    this.start = Math.max(0, Math.min(text.length, start));
    this.end = Math.max(this.start, Math.min(text.length, end));
  }
  insert(text: string): string {
    return text ? this.original.slice(0, this.start) + text + this.original.slice(this.end) : this.original;
  }
}
