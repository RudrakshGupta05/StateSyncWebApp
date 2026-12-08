import { api } from "../../../../convex/_generated/api";

export const resumeApi = {
  getCheckpointQuery: api.resumeState.getCheckpoint,
  saveCheckpointMutation: api.resumeState.saveCheckpoint,
};

