import { notFound } from "next/navigation";
import { dashboardSection, requireTeamSession } from "@/lib/team-dashboard";
import RoundPortal from "../../status/round-portal";
export default async function DashboardSection({params}:{params:Promise<{section:string}>}) {
  const section = dashboardSection((await params).section);
  if (!section) notFound();
  await requireTeamSession(section);
  if(section==="pass") return <RoundPortal attendance />;
  return <RoundPortal view={section} />;
}
