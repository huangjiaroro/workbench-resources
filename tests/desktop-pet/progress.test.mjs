import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { importWorkbenchModule } from "../../scripts/lib/workbench.mjs";
import { desktopPetSnapshot } from "../../resources/extensions/plugins/workbench.desktop-pet/host.ts";
const { openWorkbenchDatabase } = await importWorkbenchModule(
  "packages/persistence/src/database.ts",
);
const { createWorkbenchServices, closeWorkbenchServices } =
  await importWorkbenchModule("apps/daemon/src/bootstrap.ts");
const { workbenchActivity } = await importWorkbenchModule(
  "apps/daemon/src/application/workbench-activity.ts",
);
const { collaborationActivity } = await importWorkbenchModule(
  "packages/conversation-ui/src/collaboration-model.ts",
);
const { conversationView } = await importWorkbenchModule(
  "packages/conversation-ui/src/conversation-view.ts",
);
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "wb-pet-progress-")),
    db = openWorkbenchDatabase(dir),
    s = createWorkbenchServices(db, dir);
  const org = s.catalog.createOrganization("One").id,
    other = s.catalog.createOrganization("Two").id,
    employee = s.catalog.createEmployee("Employee").id;
  s.catalog.addMembership(org, employee, "leader");
  s.catalog.addMembership(other, employee, "leader");
  const conversation = s.work.createConversation(org, null, "One"),
    foreign = s.work.createConversation(other, null, "Two");
  return {
    s,
    db,
    other,
    conversation,
    foreign,
    task: (conversationId, key) =>
      s.work.createTask({
        conversationId,
        employeeId: employee,
        title: key,
        prompt: key,
        commandKey: key,
      }),
    async close() {
      await closeWorkbenchServices(s);
      db.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
test("desktop pet reports a completed round only after its workers settle and reads an active tool across conversations", async () => {
  const f = fixture();
  try {
    const { work } = f.s;
    const old = f.task(f.conversation, "先前已完成的工作");
    work.runs.finish(
      work.runs.start(old.id, "codex", "2099-01-01").id,
      "completed",
      "结果",
    );
    const read = (query = {}) =>
      desktopPetSnapshot(
        workbenchActivity(
          f.s.work,
          new URLSearchParams({ conversationId: f.conversation, ...query }),
        ),
      );
    const initial = read();
    assert.deepEqual(initial.notices, []);
    const root = f.task(f.foreign, "分镜制作");
    const rootRun = work.runs.start(root.id, "codex", "2099-01-01");
    const artist = f.s.catalog.createEmployee("分镜设计").id;
    f.s.catalog.addMembership(f.other, artist, "artist");
    const worker = work.createTask({
      conversationId: f.foreign,
      employeeId: artist,
      parentTaskId: root.id,
      title: "生成分镜素材",
      prompt: "生成分镜素材",
      commandKey: "pet-worker",
    });
    const workerRun = work.runs.start(worker.id, "codex", "2099-01-01");
    work.runs.bind(workerRun.id, "pet-test-session", "pet-test-turn");
    const activity = ({ progress }) =>
      collaborationActivity(
        conversationView({ ...progress, messages: [] }).tasks.find(
          (task) => task.id === worker.id,
        ),
        progress.events.filter((event) => event.taskId === worker.id),
      );
    work.runtimeEvents.record(worker.id, workerRun.id, {
      type: "progress",
      phase: "waiting_response",
    });
    assert.equal(activity(read({ roundId: root.id })).label, "等待模型响应");
    work.runtimeEvents.record(worker.id, workerRun.id, {
      type: "tool",
      itemId: "image",
      name: "imageGeneration",
      status: "running",
    });
    const startedAt = read({ roundId: root.id }).progress.events.find(
      (event) => event.kind === "tool.started",
    ).createdAt;
    for (let n = 0; n < 110; n++)
      work.runtimeEvents.record(worker.id, workerRun.id, {
        type: "progress",
        phase: n % 2 ? "waiting_response" : "generating",
      });
    work.runs.finish(rootRun.id, "completed", "主任务产物已交付");
    const pending = read({ after: initial.cursor });
    assert.equal(pending.working, true);
    assert.equal(pending.selected.id, root.id);
    assert.deepEqual(pending.notices, []);
    assert.ok(
      pending.progress.runs.some(
        (run) => run.id === workerRun.id && run.status === "running",
      ),
    );
    assert.equal(activity(pending).toolStartedAt, startedAt);
    work.runtimeEvents.record(worker.id, workerRun.id, {
      type: "tool",
      itemId: "image",
      name: "imageGeneration",
      status: "succeeded",
    });
    assert.equal(
      activity(read({ roundId: root.id })).label,
      "已生成 1 张图片 · 等待模型响应",
    );
    work.runs.finish(workerRun.id, "completed", "分镜素材已交付");
    work.wakeReadyParents();
    const ready = read({ after: pending.cursor });
    assert.equal(ready.working, true);
    assert.deepEqual(ready.notices, []);
    work.runs.finish(
      work.runs.start(root.id, "codex", "2099-01-01").id,
      "completed",
      "本轮协作收尾完成",
    );
    const completed = read({ after: ready.cursor });
    assert.equal(completed.working, false);
    assert.deepEqual(
      completed.notices.map(({ kind, roundId }) => ({ kind, roundId })),
      [{ kind: "finished", roundId: root.id }],
    );
    assert.equal(
      read({ after: ready.cursor }).notices[0].id,
      completed.notices[0].id,
    );
    assert.equal(
      read({ after: completed.cursor, roundId: root.id }).selected.id,
      root.id,
    );
    assert.deepEqual(read({ after: completed.cursor }).notices, []);
    const reopened = read();
    work.archiveTask(worker.id);
    assert.deepEqual(read({ after: reopened.cursor }).notices, []);
  } finally {
    await f.close();
  }
});

test("desktop pet opens the requested historical round beyond its recent list and reads only that round", async () => {
  const f = fixture();
  try {
    const { work } = f.s;
    const read = (query = {}) =>
      desktopPetSnapshot(
        workbenchActivity(
          f.s.work,
          new URLSearchParams({ conversationId: f.conversation, ...query }),
        ),
      );
    const old = f.task(f.conversation, "旧轮次");
    const oldRun = work.runs.start(old.id, "codex", "2099-01-01");
    work.runs.finish(oldRun.id, "completed", "原始结果");
    f.db
      .prepare("UPDATE work_tasks SET created_at=? WHERE id=?")
      .run("2020-01-01T00:00:00Z", old.id);
    for (let index = 0; index < 8; index++) {
      const newer = f.task(f.conversation, `近期轮次 ${index}`);
      work.runs.finish(
        work.runs.start(newer.id, "codex", "2099-01-01").id,
        "completed",
        "新结果",
      );
    }
    assert.ok(!read().rounds.some((round) => round.id === old.id));

    const selected = read({ roundId: old.id });
    assert.equal(selected.selected.id, old.id);
    assert.deepEqual(
      selected.progress.runs.map((run) => run.id),
      [oldRun.id],
    );
    assert.ok(
      selected.progress.events.some((event) => event.kind === "run.finished"),
    );
    assert.ok(
      selected.progress.events.every((event) => event.taskId === old.id),
    );
    work.archiveTask(old.id);
    const unavailable = read({ roundId: old.id });
    assert.equal(unavailable.selected, null);
    assert.equal(unavailable.progress, null);
  } finally {
    await f.close();
  }
});

test("desktop pet reports new execution issues for visible rounds", async () => {
  const f = fixture();
  try {
    const read = (after) =>
      desktopPetSnapshot(
        workbenchActivity(
          f.s.work,
          new URLSearchParams(after === undefined ? {} : { after }),
        ),
      );
    const { cursor } = read();
    const failed = f.task(f.foreign, "素材制作");
    f.s.work.runs.finish(
      f.s.work.runs.start(failed.id, "codex", "2099-01-01").id,
      "failed",
      null,
      "实际失败原因",
    );
    const result = read(cursor);
    assert.deepEqual(
      result.notices.map(({ kind, title, reason }) => ({
        kind,
        title,
        reason,
      })),
      [{ kind: "issue", title: "素材制作", reason: "实际失败原因" }],
    );
    assert.deepEqual(read(result.cursor).notices, []);
    f.s.work.updateConversation(f.foreign, { archived: true });
    assert.deepEqual(read(cursor).notices, []);
  } finally {
    await f.close();
  }
});
