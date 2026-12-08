/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as forms from "../forms.js";
import type * as lib_auth from "../lib/auth.js";
import type * as lib_fieldMerge from "../lib/fieldMerge.js";
import type * as presence from "../presence.js";
import type * as publicForms from "../publicForms.js";
import type * as responses from "../responses.js";
import type * as resumeState from "../resumeState.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  forms: typeof forms;
  "lib/auth": typeof lib_auth;
  "lib/fieldMerge": typeof lib_fieldMerge;
  presence: typeof presence;
  publicForms: typeof publicForms;
  responses: typeof responses;
  resumeState: typeof resumeState;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
