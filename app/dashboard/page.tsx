import { requireTeamSession } from "@/lib/team-dashboard";
import RoundPortal from "../status/round-portal";

export default async function DashboardPage() {
  await requireTeamSession();
  return <RoundPortal />;
}
