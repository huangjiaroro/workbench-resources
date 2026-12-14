import type { ConversationData } from "@workbench/protocol/conversation";

export type PetRound = {
  id: string;
  conversationId: string;
  title: string;
  conversationTitle: string;
  status: string;
};

export type PetNotice = {
  id: string;
  roundId: string;
  kind: "finished" | "issue";
  title: string;
  status: string;
  reason?: string;
};

export type DesktopPetSnapshot = {
  cursor: number;
  more: boolean;
  working: boolean;
  rounds: PetRound[];
  selected: PetRound | null;
  progress: Omit<ConversationData, "messages"> | null;
  notices: PetNotice[];
};
