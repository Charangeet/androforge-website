export function textField(form: FormData, name: string) {
  return String(form.get(name) ?? "").trim();
}
