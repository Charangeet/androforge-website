import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { database, HttpError } from "./backend";
import { currentTeam } from "./round-backend";

const sections = ["team", "round-one", "payment", "submission", "announcements", "results", "pass"] as const;
type DashboardSection = typeof sections[number];
export type DashboardDestination = "/dashboard" | `/dashboard/${DashboardSection}`;

export function dashboardSection(value: unknown) {
  return sections.find(section => section === value);
}

export async function requireTeamSession(section?: DashboardSection) {
  const cookie = (await headers()).get("cookie") ?? "";
  const login = section ? "/login?next=" + section : "/login";
  if (!cookie.includes("andropedia_team_session=")) redirect(login);
  try {
    await currentTeam(database(), new Request("http://localhost", { headers: { cookie } }));
  } catch (error) {
    if (error instanceof HttpError && error.status === 401) redirect(login);
    throw error;
  }
}
