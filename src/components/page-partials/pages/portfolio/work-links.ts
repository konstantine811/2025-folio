// Public URLs stay stable even when a translated project title changes.
export const workLinks = [
  ["dream", "map_dream"],
  ["kernel", "kernel"],
  ["field-passport", "passport_field"],
  ["ixlayer", "ixlayer"],
  ["cubic-worlds", "cubic_worlds"],
  ["dashboard-fields", "dashboard_fields"],
  ["u-studio", "u_studio"],
  ["ixlayer-landing", "ixlayer_landing"],
  ["computools", "computools"],
] as const;

export function projectPath(id: string) {
  const item = workLinks.find(([, key]) => key === id);
  return item ? "/work/" + item[0] : "/?view=lite";
}
