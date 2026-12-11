import { RequestError, type Api } from "./api";
import {
  CONSENT_VERSION,
  type ClientError,
  type ServiceResponse,
} from "./messages";
import { isExchangeCode, isOwner, isRepoName } from "./names";
import { type Stored } from "./persisted";

export type Store = {
  load(): Promise<Stored>;
  save(state: Stored): Promise<void>;
};

export type Service = {
  consentStatus(): Promise<ServiceResponse>;
  acceptConsent(): Promise<ServiceResponse>;
  sessionStatus(): Promise<ServiceResponse>;
  exchange(code: string): Promise<ServiceResponse>;
  logout(): Promise<ServiceResponse>;
  deleteAccount(): Promise<ServiceResponse>;
  readReaction(owner: string, name: string): Promise<ServiceResponse>;
  addReaction(owner: string, name: string): Promise<ServiceResponse>;
  removeReaction(owner: string, name: string): Promise<ServiceResponse>;
};

export function createService(store: Store, api: Api): Service {
  return {
    async consentStatus() {
      const state = await store.load();
      return { ok: true, type: "consent", accepted: accepted(state) };
    },

    async acceptConsent() {
      const state = await store.load();
      await store.save({ ...state, consentVersion: CONSENT_VERSION });
      return { ok: true, type: "consent", accepted: true };
    },

    async sessionStatus() {
      // Local read. No network call, so logout stays available before consent.
      const state = await store.load();
      return { ok: true, type: "session", user: state.session?.user ?? null };
    },

    async exchange(code) {
      if (!(await consented())) return consentRequired();
      if (!isExchangeCode(code)) return { ok: false, error: "bad_request" };
      try {
        const session = await api.exchange(code);
        const state = await store.load();
        await store.save({ ...state, session });
        return { ok: true, type: "user", user: session.user };
      } catch (error) {
        return failure(error);
      }
    },

    async logout() {
      const state = await store.load();
      if (!state.session) return { ok: true, type: "empty" };
      try {
        await api.logout(state.session.token);
      } catch (error) {
        if (!isCode(error, "unauthorized")) return failure(error);
      }
      const latest = await store.load();
      await store.save({ ...latest, session: null });
      return { ok: true, type: "empty" };
    },

    async deleteAccount() {
      const state = await store.load();
      if (!state.session) return { ok: false, error: "unauthorized" };
      try {
        await api.deleteAccount(state.session.token);
      } catch (error) {
        if (!isCode(error, "unauthorized")) return failure(error);
      }
      const latest = await store.load();
      await store.save({ ...latest, session: null });
      return { ok: true, type: "empty" };
    },

    readReaction(owner, name) {
      return withReaction(owner, name, async (token) => {
        try {
          return await api.readReaction(token, owner, name);
        } catch (error) {
          if (!token || !isCode(error, "unauthorized")) throw error;
          const latest = await store.load();
          await store.save({ ...latest, session: null });
          return api.readReaction(null, owner, name);
        }
      });
    },

    addReaction(owner, name) {
      return withReaction(owner, name, (token) => {
        if (!token) throw new RequestError("unauthorized");
        return api.addReaction(token, owner, name).then(() => undefined);
      });
    },

    removeReaction(owner, name) {
      return withReaction(owner, name, (token) => {
        if (!token) throw new RequestError("unauthorized");
        return api.removeReaction(token, owner, name).then(() => undefined);
      });
    },
  };

  async function consented(): Promise<boolean> {
    return accepted(await store.load());
  }

  async function withReaction(
    owner: string,
    name: string,
    run: (token: string | null) => Promise<unknown>,
  ): Promise<ServiceResponse> {
    if (!(await consented())) return consentRequired();
    if (!isOwner(owner) || !isRepoName(name))
      return { ok: false, error: "bad_request" };
    const state = await store.load();
    try {
      const result = await run(state.session?.token ?? null);
      if (result === undefined) return { ok: true, type: "empty" };
      return {
        ok: true,
        type: "reaction",
        reaction: result as { count: number; reacted: boolean },
      };
    } catch (error) {
      return failure(error);
    }
  }
}

function accepted(state: Stored): boolean {
  return state.consentVersion === CONSENT_VERSION;
}

function consentRequired(): ServiceResponse {
  return { ok: false, error: "consent_required" };
}

function failure(error: unknown): ServiceResponse {
  if (error instanceof RequestError) return { ok: false, error: error.code };
  return { ok: false, error: "unavailable" };
}

function isCode(error: unknown, code: ClientError): boolean {
  return error instanceof RequestError && error.code === code;
}
