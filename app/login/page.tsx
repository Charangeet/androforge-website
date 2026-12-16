import { dashboardSection } from "@/lib/team-dashboard";
import RoundPortal from "../status/round-portal";

export default async function Login({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const { next } = await searchParams;
  const section = dashboardSection(next);
  return <RoundPortal view="login" loginDestination={section ? `/dashboard/${section}` : "/dashboard"} />;
}
