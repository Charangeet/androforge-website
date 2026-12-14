import { drivePresentationUrl } from "./round-workflow";

export function textField(form: FormData, name: string) {
  return String(form.get(name) ?? "").trim();
}

export function projectDriveLink(form: FormData) {
  const result = drivePresentationUrl.safeParse(textField(form, "drive"));
  if (!result.success) throw new Error(result.error.issues[0].message);
  return result.data;
}
