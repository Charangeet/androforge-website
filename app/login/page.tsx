import RoundPortal from "../status/round-portal";

export default async function Login({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const { next } = await searchParams;
  return <RoundPortal view="login" showResultsAfterLogin={next === "final-results"} />;
}
