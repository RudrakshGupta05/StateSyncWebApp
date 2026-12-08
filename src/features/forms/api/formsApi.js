import { api } from "../../../../convex/_generated/api";

export const formsApi = {
  listFormsQuery: api.forms.listForms,
  getFormQuery: api.forms.getForm,
  createFormMutation: api.forms.createForm,
  updateFormMutation: api.forms.updateForm,
  saveFormSettingsMutation: api.forms.saveFormSettings,
  deleteFormMutation: api.forms.deleteForm,
};

