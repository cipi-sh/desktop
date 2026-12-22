import { reactive } from "vue";

import type { IpcError } from "@/ipc/client";

import {
  sshAnswer,
  sshCancel,
  sshTrustHost,
  type HostKey,
  type HostKeyProblem,
  type KnownKey,
  type Question,
  type SshEvent,
} from "./api";
import { algorithmLabel, uid } from "./lib";

export type StepState = "waiting" | "active" | "done" | "failed";

export interface Step {
  label: string;
  /** What came of it: an algorithm, a method. */
  detail: string;
  state: StepState;
}

/** The way to one host: the last one, or one to go through. */
export interface Hop {
  host: string;
  port: number;
  steps: [reach: Step, recognise: Step, signIn: Step];
}

export interface HostKeyAsk {
  key: HostKey;
  known: KnownKey | null;
  problem: HostKeyProblem;
}

/** A connection being made, as the screens show it. */
export interface Attempt {
  state: "idle" | "running" | "done" | "failed";
  hops: Hop[];
  /** Waiting for the user's answer. */
  question: Question | null;
  /** Waiting for the user to look at a host's key. */
  hostKey: HostKeyAsk | null;
  /** What the server says before signing in. */
  banner: string;
  problem: IpcError | null;
}

export interface AttemptHandle<T> {
  attempt: Attempt;
  /** Null when it did not work out: {@link Attempt.problem} says why. */
  start: () => Promise<T | null>;
  answer: (answers: string[] | null) => void;
  cancel: () => void;
  /** Back to before {@link start}: what it was about has changed. */
  forget: () => void;
  /** Saves the key of the host in question, and starts again. */
  trust: () => Promise<T | null>;
}

const METHODS: Record<string, string> = {
  publickey: "with a key",
  password: "with a password",
  "keyboard-interactive": "by answering its questions",
};

function hop(host: string, port: number): Hop {
  return {
    host,
    port,
    steps: [
      { label: "Reach the server", detail: "", state: "active" },
      { label: "Check its identity", detail: "", state: "waiting" },
      { label: "Sign in", detail: "", state: "waiting" },
    ],
  };
}

function known(source: KnownKey["source"]): string {
  return source.kind === "cipi" ? "known" : "known from ~/.ssh";
}

function last(attempt: Attempt): Hop | undefined {
  return attempt.hops[attempt.hops.length - 1];
}

/** Follows one event. The hop it is about is always the last one. */
export function follow(attempt: Attempt, event: SshEvent): void {
  const [reach, recognise, signIn] = last(attempt)?.steps ?? [];
  if (event.event === "question") {
    attempt.question = event.question;
  } else if (event.event === "host_key") {
    attempt.hostKey = { key: event.key, known: event.known, problem: event.problem };
    if (reach) reach.state = "done";
    if (recognise) recognise.state = "active";
  } else if (event.event === "stage") {
    if (event.stage === "reaching") {
      attempt.hops.push(hop(event.host, event.port));
    } else if (event.stage === "recognised" && reach && recognise && signIn) {
      reach.state = "done";
      recognise.state = "done";
      recognise.detail = `${algorithmLabel(event.key.algorithm)}, ${known(event.known.source)}`;
      signIn.state = "active";
    } else if (event.stage === "signing_in" && signIn) {
      signIn.state = "active";
      signIn.detail = `as ${event.username} ${METHODS[event.method] ?? ""}`.trim();
    } else if (event.stage === "banner") {
      attempt.banner = event.text;
    } else if (event.stage === "signed_in" && signIn) {
      signIn.state = "done";
    }
  }
}

function emptied(): Attempt {
  return { state: "idle", hops: [], question: null, hostKey: null, banner: "", problem: null };
}

/**
 * One connection being made, from the first packet to being signed in, with
 * the questions on the way. `work` starts the command under the given id.
 */
export function useAttempt<T>(
  work: (id: string, onEvent: (event: SshEvent) => void) => Promise<T>,
): AttemptHandle<T> {
  const attempt = reactive<Attempt>(emptied());
  let current = "";

  async function start(): Promise<T | null> {
    cancel();
    const id = uid();
    current = id;
    Object.assign(attempt, emptied(), { state: "running" });
    try {
      const result = await work(id, (event) => {
        if (current === id) follow(attempt, event);
      });
      if (current !== id) return null;
      attempt.state = "done";
      return result;
    } catch (e) {
      if (current !== id) return null;
      attempt.state = "failed";
      attempt.question = null;
      attempt.problem = e as IpcError;
      const step = last(attempt)?.steps.find((s) => s.state === "active");
      if (step && !attempt.hostKey) step.state = "failed";
      return null;
    } finally {
      if (current === id) current = "";
    }
  }

  function answer(answers: string[] | null): void {
    attempt.question = null;
    void sshAnswer(current, answers).catch(() => {});
  }

  async function trust(): Promise<T | null> {
    const ask = attempt.hostKey;
    if (!ask) return null;
    try {
      await sshTrustHost(ask.key);
    } catch (e) {
      attempt.problem = e as IpcError;
      return null;
    }
    return start();
  }

  function cancel(): void {
    if (current) void sshCancel(current).catch(() => {});
  }

  return {
    attempt,
    start,
    answer,
    cancel,
    forget: () => {
      cancel();
      current = "";
      Object.assign(attempt, emptied());
    },
    trust,
  };
}
