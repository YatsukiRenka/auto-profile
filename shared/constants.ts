export const LAST_SELECTED_PROFILE_ID = "__last__" as const;
export const NONE_PROFILE_ID = "__none__" as const;
export const METADATA_DRAFT_KEY = "auto-profile.draft" as const;
export const METADATA_PROFILE_ID_KEY = "auto-profile.profileId" as const;
export const METADATA_PROFILE_NAME_KEY = "auto-profile.profileName" as const;
export const METADATA_SOURCE_KEY = "auto-profile.source" as const;

export type ProfileSource = "default" | "manual" | "builtin" | "none";
