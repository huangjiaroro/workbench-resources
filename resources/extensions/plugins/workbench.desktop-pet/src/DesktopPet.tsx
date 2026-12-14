import { onMessage } from "./bridge";
import { applyPetLayout } from "./layout";
import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
} from "react";
import {
  collaborationActivity,
  collaborationPausedMs,
  collaborationTiming,
  currentCollaborationWorkers,
  formatCollaborationElapsed,
} from "@workbench/conversation-ui/collaboration-model";
import { taskStatusLabels } from "@workbench/conversation-ui/conversation-model";
import { conversationView } from "@workbench/conversation-ui/conversation-view";
import { emptyConversation } from "@workbench/protocol/conversation";
import type { DesktopPetSnapshot, PetNotice } from "./types";
import { PetSprite } from "./PetSprite";
import {
  ambientAnimation,
  dragAnimation,
  dragLanding,
  hoverAnimation,
  noticeAnimation,
  progressAnimation,
  readingAnimation,
  type PetSequence,
} from "./pet-animations";
import { usePetDrag } from "./use-pet-drag";
import { usePetProgress } from "./use-pet-progress";
import { usePetSize } from "./use-pet-size";
import "./DesktopPet.css";

function showNotice(notice: PetNotice) {
  const status = taskStatusLabels[notice.status] ?? "需要处理";
  return notice.kind === "finished"
    ? `这轮做完啦！「${notice.title}」`
    : `「${notice.title}」${status}。${notice.reason ? notice.reason.replace(/\s+/g, " ").slice(0, 100) : ""}`;
}

function timingRows(snapshot?: DesktopPetSnapshot) {
  if (!snapshot?.selected || !snapshot.progress) return;
  const { selected, progress } = snapshot;
  const { tasks } = conversationView({
    ...emptyConversation(selected.conversationId),
    ...progress,
  });
  const root = tasks.find((task) => task.id === selected.id);
  if (!root) return;
  const eventsByTask = new Map<string, typeof progress.events>();
  for (const event of progress.events) {
    if (!event.taskId) continue;
    const events = eventsByTask.get(event.taskId) ?? [];
    events.push(event);
    eventsByTask.set(event.taskId, events);
  }
  const rootEvents = eventsByTask.get(root.id) ?? [];
  const workers = currentCollaborationWorkers(tasks, root.id, rootEvents);
  const rows = [root, ...workers].map((task) => ({
    task,
    activity: collaborationActivity(task, eventsByTask.get(task.id) ?? []),
  }));
  return { root, rootEvents, rows };
}

function TaskBoard({
  snapshot,
  timing,
  connected,
  connectionIssue,
  roundId,
  selectionPending,
  select,
  reportHeight,
  notice,
  openNotice,
  onPointerEnter,
  onPointerLeave,
}: {
  snapshot?: DesktopPetSnapshot;
  timing: ReturnType<typeof timingRows>;
  connected: boolean;
  connectionIssue: string;
  roundId: string;
  selectionPending: boolean;
  select: (id: string) => void;
  reportHeight: (height: number) => void;
  notice?: PetNotice;
  openNotice: () => void;
  onPointerEnter: () => void;
  onPointerLeave: (event: PointerEvent<HTMLElement>) => void;
}) {
  const board = useRef<HTMLElement>(null);
  const [now, setNow] = useState(Date.now);
  useLayoutEffect(() => {
    const node = board.current;
    if (!node) return;
    const measure = () =>
      reportHeight(Math.ceil(node.getBoundingClientRect().height));
    const observer = new ResizeObserver(measure);
    measure();
    observer.observe(node);
    return () => observer.disconnect();
  }, [reportHeight]);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, []);
  const selected = selectionPending ? undefined : snapshot?.selected;
  const paused = timing
    ? collaborationPausedMs(timing.root, timing.rootEvents, now)
    : 0;
  const options = snapshot?.rounds ?? [];
  return (
    <section
      ref={board}
      className="pet-board"
      id="pet-board"
      aria-label="任务进度"
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
    >
      <header className="pet-board-header">
        <strong>任务进度</strong>
        {!connected && (
          <small role="status">
            {connectionIssue || (snapshot ? "连接已断开" : "连接工作台中")}
          </small>
        )}
      </header>
      {notice && (
        <button type="button" className="pet-board-notice" onClick={openNotice}>
          {showNotice(notice)}
        </button>
      )}
      {options.length > 1 && (
        <select
          aria-label="选择执行轮次"
          value={
            roundId && options.some((round) => round.id === roundId)
              ? roundId
              : ""
          }
          onChange={(event) => select(event.target.value)}
        >
          <option value="">当前进度</option>
          {options.map((round) => (
            <option value={round.id} key={round.id}>
              {round.conversationTitle} · {round.title}
            </option>
          ))}
        </select>
      )}
      {selected ? (
        <div className="pet-board-content">
          <strong className="pet-round-title">{selected.title}</strong>
          <ul aria-label="任务耗时">
            {timing?.rows.map(({ task, activity }) => (
              <li key={task.id}>
                <div className="pet-task-name">
                  <b>{task.employeeName}</b>
                  {task.parentTaskId && <span>{task.title}</span>}
                </div>
                <div className="pet-task-state">{activity.label}</div>
                <div className="pet-times">
                  {collaborationTiming(task, activity, now).map((value) => (
                    <span key={value}>{value}</span>
                  ))}
                </div>
                {["failed", "blocked", "recovery_required"].includes(
                  task.status ?? "",
                ) &&
                  task.errorText && (
                    <div className="pet-task-error">{task.errorText}</div>
                  )}
              </li>
            ))}
          </ul>
          {paused > 0 && timing && (
            <p className="pet-paused">
              本轮{timing.root.status === "paused" ? "已暂停" : "曾暂停"}{" "}
              {formatCollaborationElapsed(paused)}
            </p>
          )}
        </div>
      ) : (
        <p className="pet-board-empty">
          {!connected || selectionPending
            ? "正在读取任务进度…"
            : roundId
              ? "该轮次已不可查看。"
              : "现在还没有任务记录。"}
        </p>
      )}
    </section>
  );
}

export default function DesktopPet() {
  const {
    snapshot,
    connected,
    connectionIssue,
    notice,
    roundId,
    selectionPending,
    select,
    acknowledge,
  } = usePetProgress();
  const [open, setOpen] = useState(false);
  const [boardHeight, setBoardHeight] = useState<number>();
  const [quip, setQuip] = useState("");
  const [cue, setCue] = useState<PetSequence>();
  const [progress, setProgress] = useState(() => progressAnimation(0, false));
  const [rotation, setRotation] = useState({ idle: 0, work: 0, waiting: 0 });
  const [reducedMotion, setReducedMotion] = useState(
    () =>
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false,
  );
  const [windowError, setWindowError] = useState("");
  const trigger = useRef<HTMLButtonElement>(null);
  const hover = useRef<ReturnType<typeof setTimeout>>(undefined);
  const leaveTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const hoverTurn = useRef(0);
  const boardTurn = useRef(0);
  const drag = usePetDrag(
    () => setCue(dragLanding),
    () => setWindowError("无法移动桌宠"),
  );
  const size = usePetSize();
  const { requested, setApplied } = size;
  const timing = useMemo(() => timingRows(snapshot), [snapshot]);
  const latest = useRef(timing);
  useEffect(() => {
    latest.current = timing;
  }, [timing]);
  useEffect(() => {
    const preference = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (!preference) return;
    const change = (event: MediaQueryListEvent) =>
      setReducedMotion(event.matches);
    preference.addEventListener("change", change);
    return () => preference.removeEventListener("change", change);
  }, []);
  const layout = size.open
    ? "size_menu"
    : open
      ? "board"
      : notice || quip
        ? "bubble"
        : "sprite";
  const requestedHeight = open ? boardHeight : undefined;
  const layoutQueue = useRef<Promise<unknown>>(Promise.resolve());
  const layoutRevision = useRef(0);
  useEffect(() => {
    const revision = ++layoutRevision.current;
    if (drag.dragging) return;
    layoutQueue.current = layoutQueue.current
      .then(() => {
        if (revision !== layoutRevision.current) return;
        return applyPetLayout({
          layout,
          boardHeight: requestedHeight ?? null,
          percent: requested,
        });
      })
      .then((applied) => {
        if (applied) setApplied(applied);
        if (revision === layoutRevision.current) setWindowError("");
      })
      .catch(() => {
        if (revision === layoutRevision.current)
          setWindowError("桌宠窗口无法调整大小");
      });
  }, [layout, requestedHeight, requested, setApplied, drag.dragging]);
  useEffect(() => {
    if (!connected || !snapshot?.working || open || notice) {
      setQuip("");
      return;
    }
    let hide: ReturnType<typeof setTimeout>;
    const timer = setInterval(() => {
      const rows = latest.current?.rows ?? [];
      const row =
        rows.find((item) => item.activity.waitingForTool) ??
        rows.find((item) => item.task.status === "running") ??
        rows.find((item) => item.task.status === "queued");
      if (!row) return;
      const times = collaborationTiming(row.task, row.activity, Date.now());
      const duration = row.activity.waitingForTool
        ? times.find((value) => value.startsWith("已等工具"))
        : times[0];
      setQuip(
        `我看了一眼，${row.task.employeeName ?? "员工"}${row.activity.label}。${duration ? `${duration}。` : ""}`,
      );
      hide = setTimeout(() => setQuip(""), 7_000);
    }, 105_000);
    return () => {
      clearInterval(timer);
      clearTimeout(hide);
    };
  }, [connected, snapshot?.working, open, notice]);
  useEffect(
    () => () => {
      clearTimeout(hover.current);
      clearTimeout(leaveTimer.current);
    },
    [],
  );
  useEffect(() => {
    if (open || size.open || notice || snapshot?.working || drag.dragging)
      clearTimeout(hover.current);
  }, [open, size.open, notice, snapshot?.working, drag.dragging]);
  const onRequestedRound = useEffectEvent((id: string) => openRound(id));
  useEffect(() => {
    return onMessage((message) => {
      if (message?.type === "task.open" && typeof message.taskId === "string")
        onRequestedRound(message.taskId);
    });
  }, []);

  function closeBoard(returnFocus = true) {
    cancelDismissal();
    setOpen(false);
    if (roundId) select("");
    if (!notice && !reducedMotion) setCue(progress.leave);
    if (returnFocus) trigger.current?.focus();
  }
  function openBoard(fromClick: boolean) {
    size.close();
    clearTimeout(hover.current);
    cancelDismissal();
    setCue(undefined);
    setProgress(
      progressAnimation(boardTurn.current++, fromClick && !reducedMotion),
    );
    setBoardHeight(undefined);
    setOpen(true);
  }
  function openRound(id: string) {
    select(id);
    openBoard(false);
  }
  function openNotice() {
    if (!notice) return;
    acknowledge();
    openRound(notice.roundId);
  }
  function cancelDismissal() {
    clearTimeout(leaveTimer.current);
  }
  function scheduleDismissal(event: PointerEvent<HTMLElement>) {
    if (!open || drag.dragging || event.pointerType !== "mouse") return;
    cancelDismissal();
    leaveTimer.current = setTimeout(() => closeBoard(false), 3_000);
  }
  const waiting = timing?.rows.some((row) => row.activity.waitingForTool);
  const mode = snapshot?.working ? (waiting ? "waiting" : "work") : "idle";
  const ambient = useMemo(
    () => ambientAnimation(mode, rotation[mode]),
    [mode, rotation],
  );
  const noticeSteps = useMemo(
    () => notice && noticeAnimation(notice.kind, notice.id),
    [notice],
  );
  const steps = drag.dragging
    ? dragAnimation
    : (cue ??
      (open
        ? progress.enter
        : (noticeSteps ?? (quip ? readingAnimation : ambient))));
  const advance =
    steps === cue
      ? () => setCue(undefined)
      : steps === ambient
        ? () => setRotation((turns) => ({ ...turns, [mode]: turns[mode] + 1 }))
        : undefined;

  return (
    <main
      className="pet-shell"
      style={
        { "--pet-size": `${size.applied.percent * 1.4}px` } as CSSProperties
      }
      onPointerLeave={() => {
        if (size.open && !size.resizing) size.close();
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          if (size.open) {
            size.close();
            trigger.current?.focus();
          } else if (open) closeBoard();
          else if (notice) acknowledge();
          else setQuip("");
        }
      }}
    >
      <button
        ref={trigger}
        type="button"
        className="pet-character"
        aria-expanded={open}
        data-dragging={drag.dragging}
        aria-controls={open ? "pet-board" : undefined}
        aria-label={open ? "收起任务进度" : "举牌查看任务进度"}
        {...drag.handlers}
        onPointerDown={(event) => {
          clearTimeout(hover.current);
          cancelDismissal();
          if (!size.open) drag.handlers.onPointerDown(event);
        }}
        onClick={(event) => {
          if (drag.consumeClick() && event.detail !== 0) return;
          if (size.open) size.close();
          else if (open) closeBoard();
          else if (notice) openNotice();
          else openBoard(true);
        }}
        onContextMenu={(event) => {
          event.preventDefault();
          if (drag.dragging || size.resizing) return;
          if (size.open) {
            size.close();
            return;
          }
          if (open) closeBoard(false);
          size.show();
        }}
        onPointerEnter={() => {
          cancelDismissal();
          if (
            open ||
            size.open ||
            notice ||
            cue ||
            snapshot?.working ||
            drag.dragging ||
            reducedMotion
          )
            return;
          hover.current = setTimeout(
            () => setCue(hoverAnimation(hoverTurn.current++)),
            1_100,
          );
        }}
        onPointerLeave={(event) => {
          clearTimeout(hover.current);
          scheduleDismissal(event);
        }}
      >
        <PetSprite
          steps={steps}
          reduceMotion={reducedMotion}
          onComplete={advance}
        />
      </button>
      {size.open && (
        <>
          <section className="pet-size-menu" aria-label="桌宠大小">
            <header>
              <span>桌宠大小</span>
              <output>{size.applied.percent}%</output>
            </header>
            <div className="pet-size-options">
              {[75, 100, 150, 200].map((percent) => (
                <button
                  type="button"
                  key={percent}
                  disabled={percent > size.applied.maxPercent}
                  onClick={() => size.choose(percent)}
                >
                  {percent === 100 ? "恢复 100%" : `${percent}%`}
                </button>
              ))}
            </div>
          </section>
          <button
            type="button"
            className="pet-resize-handle"
            aria-label="拖动调整桌宠大小"
            title="拖动调整大小"
            {...size.handle}
          >
            <span aria-hidden="true">↗</span>
          </button>
        </>
      )}
      {!size.open && !open && notice && (
        <div className={`pet-bubble pet-bubble-${notice.kind}`}>
          <button
            type="button"
            className="pet-bubble-text"
            onClick={openNotice}
          >
            {showNotice(notice)}
          </button>
          <button
            type="button"
            className="pet-close"
            onClick={acknowledge}
            aria-label="收起提醒"
          >
            ×
          </button>
        </div>
      )}
      {!size.open && !open && !notice && quip && (
        <p className="pet-bubble pet-quip">{quip}</p>
      )}
      {!size.open && open && (
        <TaskBoard
          snapshot={snapshot}
          timing={timing}
          connectionIssue={connectionIssue}
          connected={connected}
          roundId={roundId}
          selectionPending={selectionPending}
          select={select}
          reportHeight={setBoardHeight}
          notice={notice}
          openNotice={openNotice}
          onPointerEnter={cancelDismissal}
          onPointerLeave={scheduleDismissal}
        />
      )}
      {windowError && (
        <small className="pet-window-error" role="status">
          {windowError}
        </small>
      )}
    </main>
  );
}
