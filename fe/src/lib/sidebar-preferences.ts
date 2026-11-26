export const sidebarPreference = {
  desktop: "sidebar_state",
  mobile: "sidebar_mobile_state",
  sections: "sidebar_sections_state",
} as const;

export function writeSidebarPreference(name: (typeof sidebarPreference)[keyof typeof sidebarPreference], open: boolean) {
  document.cookie = `${name}=${open}; path=/; max-age=604800; SameSite=Lax`;
}
