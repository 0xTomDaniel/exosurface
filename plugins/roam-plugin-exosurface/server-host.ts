// The host Pi Roam gives a facet, for a helper that takes it. Read off defineFacet, not written FacetHost<PiRoamPrincipal>:
// under exactOptionalPropertyTypes Pi Roam's PiRoamPrincipal (`signIn?: SignInId | undefined`) fails its own Principal bound.
import type { defineFacet } from "@earendil-works/pi-roam/v1";

export type ServerHost = Parameters<Parameters<typeof defineFacet>[0]>[0];
