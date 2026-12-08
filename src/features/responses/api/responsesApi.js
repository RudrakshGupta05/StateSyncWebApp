import { api } from "../../../../convex/_generated/api";

export const responsesApi = {
  listByFormQuery: api.responses.listResponsesByForm,
  getActiveDraftQuery: api.responses.getActiveDraftForForm,
  getSubmissionCountsQuery: api.responses.getSubmissionCountsByOwner,
  saveDraftMutation: api.responses.saveResponseDraft,
  submitMutation: api.responses.submitResponse,
  getPublicFormQuery: api.publicForms.getPublicForm,
  submitPublicMutation: api.publicForms.submitPublicResponse,
};

