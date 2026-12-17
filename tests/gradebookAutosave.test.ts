import test from "node:test";
import assert from "node:assert/strict";
import { GradebookSaveQueue } from "../src/domain/gradebookSaveQueue.ts";
import { emptyGradebook } from "../src/domain/gradebook.ts";
import type { GradebookData, GradebookDocument } from "../src/domain/gradebook.ts";
function deferred<T>() { let resolve!: (value: T) => void; let reject!: (error: unknown) => void; const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; }
const document = (data: GradebookData, revision: number, id = "book"): GradebookDocument => ({ id, data, revision, title: data.title, term: data.term, updatedAt: "2026-12-17" });
test("autosave serializes writes, coalesces rapid edits and advances revisions", async () => {
  const first = deferred<GradebookDocument>(), second = deferred<GradebookDocument>();
  const calls: { revision: number | null; title: string }[] = [], saved: number[] = [];
  const queue = new GradebookSaveQueue(async (_id, revision, data) => { calls.push({ revision, title: data.title }); return calls.length === 1 ? first.promise : second.promise; }, { saved: job => saved.push(job.version), error: () => assert.fail("Unexpected failure"), saving: () => {} });
  const data = emptyGradebook();
  queue.enqueue({ id: "book", revision: 1, data: { ...data, title: "Edit 1" }, version: 1 });
  queue.enqueue({ id: "book", revision: 1, data: { ...data, title: "Edit 2" }, version: 2 });
  queue.enqueue({ id: "book", revision: 1, data: { ...data, title: "Edit 3" }, version: 3 });
  const completion = queue.flush();
  assert.equal(calls.length, 1);
  first.resolve(document({ ...data, title: "Edit 1" }, 2));
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.deepEqual(calls[1], { revision: 2, title: "Edit 3" });
  second.resolve(document({ ...data, title: "Edit 3" }, 3));
  await completion; assert.deepEqual(saved, [1, 3]); assert.equal(queue.pending, false);
});
test("failed saves keep the latest edit for retry and never claim completion", async () => {
  let fail = true; const failures: unknown[] = [], titles: string[] = [];
  const queue = new GradebookSaveQueue(async (_id, _revision, data) => { if (fail) throw new Error("Network unavailable"); titles.push(data.title); return document(data, 2); }, { saved: () => {}, error: (_job, error) => failures.push(error), saving: () => {} });
  queue.enqueue({ id: "book", revision: 1, data: { ...emptyGradebook(), title: "Latest edit" }, version: 1 });
  await assert.rejects(queue.flush()); assert.equal(queue.pending, true); assert.equal(failures.length, 1);
  fail = false; await queue.retry(); assert.deepEqual(titles, ["Latest edit"]); assert.equal(queue.pending, false);
});
test("a confirmed reload discards a failed snapshot instead of retrying it later", async () => {
  let fail = true; const titles: string[] = [];
  const queue = new GradebookSaveQueue(async (id, _revision, data) => { if (fail) throw new Error("Conflict"); titles.push(data.title); return document(data, 10, id); }, { saved: () => {}, error: () => {}, saving: () => {} });
  queue.enqueue({ id: "book", revision: 1, data: { ...emptyGradebook(), title: "Discard this" }, version: 1 });
  await assert.rejects(queue.flush()); queue.discard("book"); assert.equal(queue.pending, false);
  fail = false;
  queue.enqueue({ id: "another-book", revision: 9, data: { ...emptyGradebook(), title: "Keep this" }, version: 2 });
  await queue.flush(); assert.deepEqual(titles, ["Keep this"]);
});
