import { invoke, desktopContext, onMessage } from "./bridge";
import { followPetActivity, activityTopic } from "./follow-pet-activity";
import { useEffect, useRef, useState } from "react";
import type { DesktopPetSnapshot, PetNotice } from "./types";

export function usePetProgress() {
  const [result, setResult] = useState<{
    snapshot: DesktopPetSnapshot;
    requested: string;
  }>();
  const [connected, setConnected] = useState(false);
  const [connectionIssue, setConnectionIssue] = useState("");
  const [notices, setNotices] = useState<PetNotice[]>([]);
  const [roundId, setRoundId] = useState("");
  const selection = useRef("");
  const refresh = useRef(() => {});
  useEffect(() => {
    const flow = followPetActivity({
      listen: onMessage,
      subscribe: () => invoke("events.subscribe", { topic: activityTopic }),
      read: (input) => invoke<DesktopPetSnapshot>("extension.call", { method: "snapshot", input }),
      query: () => ({
        roundId: selection.current || null,
        conversationId: typeof desktopContext().conversationId === "string" ? desktopContext().conversationId as string : null,
      }),
      render: (snapshot, requested, fresh) => {
        setConnected(true);
        setConnectionIssue("");
        setResult({ snapshot, requested });
        if (fresh.length) setNotices((current) => [...current, ...fresh]);
      },
      clear: (issue) => {
        setConnected(false);
        setConnectionIssue(issue);
        setResult(undefined);
        setNotices([]);
      },
    });
    refresh.current = flow.refresh;
    return () => { refresh.current = () => {}; flow.stop(); };
  }, []);
  const notice = notices[0];
  function acknowledge(id?: string) {
    setNotices((current) =>
      current[0]?.id === id ? current.slice(1) : current,
    );
  }
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => acknowledge(notice.id), 14_000);
    return () => clearTimeout(timer);
  }, [notice]);
  function select(id: string) {
    selection.current = id;
    setRoundId(id);
    refresh.current();
  }
  return {
    snapshot: result?.snapshot,
    selectionPending: result?.requested !== roundId,
    connected,
    connectionIssue,
    notice,
    roundId,
    select,
    acknowledge: () => acknowledge(notice?.id),
  };
}
