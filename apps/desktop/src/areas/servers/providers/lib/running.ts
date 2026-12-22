import { ref, type Ref } from "vue";

import { useToast } from "@/composables/useToast";

import { askPoll, type Account, type Outcome } from "../api";
import { forgetListings } from "./listings";
import { problemOf } from "./problem";

/** What an action answered, shown until it is closed. */
export interface Result {
  id: number;
  account: Account;
  title: string;
  message: string | null;
  data: Outcome["data"];
  /** Still going on at the provider. */
  waiting: boolean;
  /** The last question about it failed. */
  problem: string | null;
  token: string | null;
}

const FIRST_MS = 3_000;
const LATER_MS = 10_000;
/** After so many questions something else is wrong: the user asks again. */
const MOST = 120;

const shown = ref<Result | null>(null);
/** Goes up when work at an account is done, so its lists are read again. */
const finished = ref(0);
let lastId = 0;

const update = (id: number, change: Partial<Result>): void => {
  if (shown.value?.id === id) shown.value = { ...shown.value, ...change };
};

async function follow(result: Result, open: (account: Account) => void): Promise<void> {
  let token = result.token;
  for (let asked = 0; token && asked < MOST; asked += 1) {
    await new Promise((resolve) => setTimeout(resolve, asked < 20 ? FIRST_MS : LATER_MS));
    let answer: Outcome;
    try {
      answer = await askPoll(result.account.id, token);
    } catch (e) {
      update(result.id, { waiting: false, problem: problemOf(e).message });
      return;
    }
    token = answer.poll;
    if (token) {
      update(result.id, { token });
      continue;
    }
    forgetListings(result.account.id);
    finished.value += 1;
    settle(result, answer, open);
    return;
  }
  update(result.id, { waiting: false, problem: "It takes longer than expected. Ask again in a while." });
}

/** The work is over: into the window it was followed in, or as a notice when
 *  that was closed. */
function settle(result: Result, answer: Outcome, open: (account: Account) => void): void {
  const done: Result = {
    ...result,
    title: answer.title ?? result.title,
    message: answer.message,
    data: answer.data,
    waiting: false,
    token: null,
    problem: null,
  };
  const watched = shown.value?.id === result.id;
  if (watched && answer.data) {
    shown.value = done;
    return;
  }
  if (watched) shown.value = null;
  const action = answer.data
    ? {
        label: "Show",
        run: () => {
          open(result.account);
          shown.value = done;
        },
      }
    : undefined;
  useToast().success(answer.message ?? `${done.title}: done`, undefined, action ? 60_000 : undefined, action);
}

export interface Results {
  shown: Ref<Result | null>;
  finished: Ref<number>;
  /** Says what an action answered: a notice, or a window when there is
   *  something to read or to wait for. `open` goes back to the account. */
  present: (account: Account, title: string, outcome: Outcome, open: (account: Account) => void) => void;
  again: (open: (account: Account) => void) => void;
  close: () => void;
}

export function useResults(): Results {
  return {
    shown,
    finished,
    present(account, title, outcome, open) {
      if (!outcome.data && !outcome.poll) {
        useToast().success(outcome.message ?? `${title}: done`);
        return;
      }
      lastId += 1;
      const result: Result = {
        id: lastId,
        account,
        title: outcome.title ?? title,
        message: outcome.message,
        data: outcome.data,
        waiting: outcome.poll !== null,
        problem: null,
        token: outcome.poll,
      };
      shown.value = result;
      if (outcome.poll) void follow(result, open);
    },
    again(open) {
      const result = shown.value;
      if (!result?.token || result.waiting) return;
      update(result.id, { waiting: true, problem: null });
      void follow(result, open);
    },
    close() {
      shown.value = null;
    },
  };
}
