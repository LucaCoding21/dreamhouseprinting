import { after } from "next/server";

// Tail of the one queue every background task runs through.
let tail: Promise<void> = Promise.resolve();

function enqueue(label: string, task: () => Promise<unknown>): Promise<void> {
  const run = tail.then(async () => {
    try {
      await task();
    } catch (e) {
      console.error(`[background] ${label} failed`, e);
    }
  });
  tail = run;
  return run;
}

/**
 * Run side work (emails, staff notices) after the response is sent, so the
 * customer or admin who clicked isn't kept waiting on a mail server. Every
 * call site has already saved what it changed, so the work only reads saved
 * state. Errors are logged, never thrown: a failed email must not fail the
 * action that triggered it.
 *
 * Tasks run one at a time, in the order they were scheduled, so a burst (a
 * multi-design checkout, confirm-payment-and-start-production) sends its
 * emails in order and notify.ts can space them under Resend's rate limit. The
 * after() callback returns this task's place in the queue, so the platform
 * keeps the function alive until it has run.
 *
 * Outside a request (a script), there is no response to wait for, so the task
 * just joins the queue.
 */
export function inBackground(label: string, task: () => Promise<unknown>): void {
  try {
    after(() => enqueue(label, task));
  } catch {
    void enqueue(label, task);
  }
}
