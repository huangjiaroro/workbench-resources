/** Desktop attention affects pending phone reminders, never task or read state. */
export type DesktopInteraction =
  | { kind: 'compose' }
  | { kind: 'read'; taskIds: string[] };
export type DesktopAttention = {
  clientId: string;
  revision: number;
  conversationId: string | null;
  cursor: string | null;
  interaction: DesktopInteraction | null;
};
